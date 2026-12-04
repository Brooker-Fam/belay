import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";

/**
 * The whole database: every family's rows and the operator's (docs/design/hosted-belay.md). Only
 * the operator's code, migrations, and the lookups that find a request's family from the secret it
 * carries (tenancy.ts) hold one; no data function takes one.
 */
export type ServerDb = Database.Database;

/**
 * One family's part of the database: what every data function takes, made only by familyDb().
 * Every statement prepared through it must name `@family`, which the handle binds to its own
 * family's id, so a statement can only filter by this family, and one that doesn't filter throws as
 * it's prepared. A function given the whole database instead, or no family, doesn't compile.
 */
export interface DB {
  readonly familyId: string;
  readonly prepare: ServerDb["prepare"];
  readonly transaction: ServerDb["transaction"];
}

/** The `@family` parameter, outside a word: what every family statement filters by. */
const FAMILY_PARAMETER = /@family\b/;

/** A plain object of named parameters, as better-sqlite3 takes them (an array, a Buffer or a value is positional). */
function isNamed(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value) || Buffer.isBuffer(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

/** The parameters with `family` added: to the named ones the statement was given, or as named ones of their own. */
function withFamily(params: unknown[], familyId: string): unknown[] {
  const last = params.at(-1);
  return isNamed(last) ? [...params.slice(0, -1), { ...last, family: familyId }] : [...params, { family: familyId }];
}

const RUNS = new Set<PropertyKey>(["run", "get", "all", "iterate"]);
const TOGGLES = new Set<PropertyKey>(["pluck", "expand", "raw", "safeIntegers"]);

/** A statement whose every run binds `@family` to this family. Its `database` (the whole one) isn't reachable from it. */
function familyStatement<S extends object>(statement: S, familyId: string): S {
  const scoped: S = new Proxy(statement, {
    get(target, property) {
      if (property === "bind" || property === "database") throw new Error(`A family's statement has no ${property}`);
      const member = Reflect.get(target, property, target) as unknown;
      if (typeof member !== "function") return member;
      const fn = member as (...p: unknown[]) => unknown;
      if (RUNS.has(property)) return (...params: unknown[]) => fn.apply(target, withFamily(params, familyId));
      if (TOGGLES.has(property)) {
        return (...params: unknown[]) => {
          fn.apply(target, params);
          return scoped;
        };
      }
      return fn.bind(target);
    },
  });
  return scoped;
}

/** Why a statement can't be a family's, or null: it must filter by `@family`. */
export function familyStatementProblem(source: string): string | null {
  return FAMILY_PARAMETER.test(source) ? null : `A family's statement must filter by @family: ${source.replace(/\s+/g, " ").trim().slice(0, 120)}`;
}

/** One family's handle on the database (DB, above). */
export function familyDb(server: ServerDb, familyId: string): DB {
  if (!familyId) throw new Error("No family");
  const prepare = ((source: string) => {
    const problem = familyStatementProblem(source);
    if (problem) throw new Error(problem);
    return familyStatement(server.prepare(source), familyId);
  }) as ServerDb["prepare"];
  const transaction: ServerDb["transaction"] = server.transaction.bind(server);
  return Object.freeze({ familyId, prepare, transaction });
}

const MIGRATIONS_DIR = new URL("./migrations/", import.meta.url);

interface Migration {
  version: number;
  name: string;
  sql: string;
}

/** `NNN_name.sql` files in src/migrations, in order. */
export function loadMigrations(): Migration[] {
  return inOrder(
    readdirSync(MIGRATIONS_DIR)
      .filter((file) => file.endsWith(".sql"))
      .map((file) => {
        const match = /^(\d+)_([\w-]+)\.sql$/.exec(file);
        if (!match?.[1] || !match[2]) throw new Error(`Migration file name must be NNN_name.sql: ${file}`);
        return { version: Number(match[1]), name: match[2], sql: readFileSync(new URL(file, MIGRATIONS_DIR), "utf8") };
      }),
  );
}

/**
 * Migrations by number, each number once. Two with one number (work done side by side, then
 * merged) would apply both to a new database but only one to a database that already has the
 * other, so they're refused: the newer one takes the next free number.
 */
export function inOrder(migrations: Migration[]): Migration[] {
  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  for (const [i, m] of sorted.entries()) {
    const before = sorted[i - 1];
    if (before?.version === m.version) {
      throw new Error(`Two migrations are number ${String(m.version)} (${before.name} and ${m.name}): give the newer one the next free number.`);
    }
  }
  return sorted;
}

/** A migration failed. Its transaction rolled back: the database is still at the version before it. */
export class MigrationError extends Error {
  override name = "MigrationError";
  constructor(
    readonly version: number,
    readonly migration: string,
    cause: unknown,
  ) {
    super(`Migration ${version} (${migration}) failed: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
  }
}

/**
 * A migration that rebuilds tables other tables refer to says so on a line of its own: SQLite's
 * own way to change such a table (its "12-step" ALTER TABLE) runs with foreign keys off, so
 * dropping the old table doesn't cascade, and checks every foreign key before it commits.
 */
const FOREIGN_KEYS_OFF = /^-- belay:foreign_keys=off$/m;

/** Applies every migration newer than the database's `user_version`, each in its own transaction. */
export function migrate(db: ServerDb, migrations: Migration[] = loadMigrations()): number[] {
  const current = db.pragma("user_version", { simple: true }) as number;
  const latest = migrations.at(-1)?.version ?? 0;
  if (current > latest) {
    throw new Error(`The database is from a newer Belay (schema ${current}; this one knows ${latest}). Upgrade the server instead.`);
  }
  const applied: number[] = [];
  for (const migration of migrations) {
    if (migration.version <= current) continue;
    const keysOff = FOREIGN_KEYS_OFF.test(migration.sql);
    const keysWere = db.pragma("foreign_keys", { simple: true }) as number;
    // SQLite changes it only outside a transaction.
    if (keysOff) db.pragma("foreign_keys = OFF");
    try {
      db.transaction(() => {
        db.exec(migration.sql);
        if (keysOff) {
          const broken = db.pragma("foreign_key_check") as { table: string }[];
          if (broken.length) throw new Error(`${broken.length} rows would break a foreign key (${[...new Set(broken.map((b) => b.table))].join(", ")})`);
        }
        db.pragma(`user_version = ${migration.version}`);
      }).immediate();
    } catch (error) {
      throw new MigrationError(migration.version, migration.name, error);
    } finally {
      if (keysOff) db.pragma(`foreign_keys = ${keysWere ? "ON" : "OFF"}`);
    }
    applied.push(migration.version);
  }
  return applied;
}

/** Opens (creating if needed) the database in `dataDir`, or an in-memory one for ":memory:". */
export function openDatabase(dataDir: string): ServerDb {
  let file = ":memory:";
  if (dataDir !== ":memory:") {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    file = join(dataDir, "belay.db");
  }
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("foreign_keys = ON");
  // The CLI is a second process on the same file. Every write transaction is BEGIN IMMEDIATE
  // (see test/transactions.test.ts): it takes the write lock first and waits up to this
  // long for it, where a deferred one that read first fails at once (SQLITE_BUSY_SNAPSHOT) when the
  // server commits in between.
  db.pragma("busy_timeout = 5000");
  migrate(db);
  return db;
}
