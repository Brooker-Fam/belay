/**
 * The chat's rows (migration 021), each family's and each parent's own: consent, conversations,
 * and what each message cost. A parent sees only their own conversations; every statement holds
 * them to the family (`@family`) and to the parent.
 */
import { randomUUID } from "node:crypto";
import type { DB } from "../db.js";
import { actionReceipt, type ActionReceipt } from "../mcp/actions.js";
import { isParentPage, type ParentPageKey } from "../parent-pages.js";

/**
 * The consent card's version (web/pages/chat.tsx). Change it whenever the card's words change
 * what a parent agrees to: every parent is asked again before their next message.
 */
export const CHAT_CONSENT_VERSION = 2;

/** What the chat is called in the activity log, on proposals and in the notices a phone shows; no AI app may take it (oauth/clients.ts). */
export const CHAT_CLIENT_NAME = "Belay chat";

/** How long a conversation's messages, and what each message cost, are kept. */
export const CHAT_KEEP_DAYS = 90;

/** What a parent may type in one message. */
export const CHAT_TEXT_MAX = 2000;

const DAY = 86_400_000;

export type ChatCard =
  | { kind: "help"; reason: "crisis" | "refusal" }
  | { kind: "action"; receipt: ActionReceipt }
  | { kind: "proposal"; id: string }
  /** A button to a part of the parent page (parent-pages.ts), for what only a parent does there; `device`: the phone's id, for a phone's page. */
  | { kind: "page"; page: ParentPageKey; device: string | null };

const isCard = (c: unknown): c is ChatCard => {
  if (typeof c !== "object" || c === null) return false;
  const card = c as Record<string, unknown>;
  if (card.kind === "help") return true;
  if (card.kind === "action") return actionReceipt.safeParse(card.receipt).success;
  if (card.kind === "proposal") return typeof card.id === "string";
  return card.kind === "page" && isParentPage(card.page) && (card.device === null || typeof card.device === "string");
};

export interface ChatMessage {
  id: string;
  role: "parent" | "belay";
  text: string;
  cards: ChatCard[];
  at: number;
  inContext: boolean;
}

export interface ChatThread {
  id: string;
  createdAt: number;
  updatedAt: number;
  /** The first words the parent wrote in it, for the list of earlier conversations. */
  title: string;
}

// ── Consent ─────────────────────────────────────────────────────────────

/** The consent card's version the parent accepted, or null. */
export function consentOf(db: DB, parentId: string): number | null {
  return (
    db
      .prepare<[string], { version: number }>("SELECT version FROM chat_consents WHERE chat_consents.family_id = @family AND parent_id = ?")
      .get(parentId)?.version ?? null
  );
}

export function hasConsent(db: DB, parentId: string): boolean {
  return consentOf(db, parentId) === CHAT_CONSENT_VERSION;
}

export function giveConsent(db: DB, now: number, parentId: string): void {
  db.prepare(
    `INSERT INTO chat_consents (family_id, parent_id, version, accepted_at) VALUES (@family, ?, ?, ?)
     ON CONFLICT (family_id, parent_id) DO UPDATE SET version = excluded.version, accepted_at = excluded.accepted_at`,
  ).run(parentId, CHAT_CONSENT_VERSION, now);
}

// ── Conversations ───────────────────────────────────────────────────────

interface ThreadRow {
  id: string;
  created_at: number;
  updated_at: number;
  title: string | null;
}

const THREAD_SELECT = `SELECT t.id, t.created_at, t.updated_at,
    (SELECT m.text FROM chat_messages m WHERE m.family_id = t.family_id AND m.thread_id = t.id AND m.role = 'parent' ORDER BY m.at, m.rowid LIMIT 1) AS title
  FROM chat_threads t`;

const toThread = (r: ThreadRow): ChatThread => ({ id: r.id, createdAt: r.created_at, updatedAt: r.updated_at, title: (r.title ?? "").replace(/\s+/g, " ").trim().slice(0, 80) });

/** The parent's conversations, newest first. */
export function listThreads(db: DB, parentId: string, limit = 30): ChatThread[] {
  return db
    .prepare<[string, number], ThreadRow>(`${THREAD_SELECT} WHERE t.family_id = @family AND t.parent_id = ? ORDER BY t.updated_at DESC, t.rowid DESC LIMIT ?`)
    .all(parentId, limit)
    .map(toThread);
}

/** One of the parent's own conversations, or null: another parent's, or another family's, is null too. */
export function getThread(db: DB, parentId: string, id: string): ChatThread | null {
  const row = db.prepare<[string, string], ThreadRow>(`${THREAD_SELECT} WHERE t.family_id = @family AND t.parent_id = ? AND t.id = ?`).get(parentId, id);
  return row ? toThread(row) : null;
}

export function newThread(db: DB, now: number, parentId: string): string {
  const id = randomUUID();
  db.prepare("INSERT INTO chat_threads (family_id, id, parent_id, created_at, updated_at) VALUES (@family, ?, ?, ?, ?)").run(id, parentId, now, now);
  return id;
}

interface MessageRow {
  id: string;
  role: "parent" | "belay";
  text: string;
  cards: string | null;
  at: number;
  in_context: number;
}

function cardsOf(raw: string | null): ChatCard[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter(isCard) : [];
  } catch {
    return [];
  }
}

/** A conversation's messages, oldest first: its newest `limit`. */
export function threadMessages(db: DB, threadId: string, limit = 200): ChatMessage[] {
  return db
    .prepare<[string, number], MessageRow>(
      "SELECT id, role, text, cards, at, in_context FROM chat_messages WHERE chat_messages.family_id = @family AND thread_id = ? ORDER BY at DESC, rowid DESC LIMIT ?",
    )
    .all(threadId, limit)
    .reverse()
    .map((r) => ({ id: r.id, role: r.role, text: r.text, cards: cardsOf(r.cards), at: r.at, inContext: r.in_context === 1 }));
}

export function questionInContext(db: DB, threadId: string, id: string): boolean {
  return !!db.prepare("SELECT 1 FROM chat_messages WHERE family_id = @family AND thread_id = ? AND id = ? AND role = 'parent' AND in_context = 1").get(threadId, id);
}

export function addMessage(db: DB, now: number, threadId: string, message: { role: "parent" | "belay"; text: string; cards?: ChatCard[]; replyTo?: string }): string {
  const id = randomUUID();
  db.transaction(() => {
    const inContext = message.replyTo === undefined || questionInContext(db, threadId, message.replyTo);
    db.prepare("INSERT INTO chat_messages (family_id, id, thread_id, role, text, cards, at, in_context) VALUES (@family, ?, ?, ?, ?, ?, ?, ?)").run(
      id,
      threadId,
      message.role,
      message.text,
      message.cards?.length ? JSON.stringify(message.cards) : null,
      now,
      inContext ? 1 : 0,
    );
    db.prepare("UPDATE chat_threads SET updated_at = ? WHERE chat_threads.family_id = @family AND id = ?").run(now, threadId);
  }).immediate();
  return id;
}

/** How many messages the parent's conversations hold. */
export function messageCount(db: DB, parentId: string): number {
  return (
    db
      .prepare<[string], { n: number }>(
        "SELECT COUNT(*) AS n FROM chat_messages m JOIN chat_threads t ON t.family_id = m.family_id AND t.id = m.thread_id WHERE m.family_id = @family AND t.parent_id = ?",
      )
      .get(parentId)?.n ?? 0
  );
}

/** Deletes every conversation of the parent's, and its messages; the number of messages deleted. What each cost stays, without its words. */
export function deleteHistory(db: DB, parentId: string): number {
  return db
    .transaction(() => {
      const n = messageCount(db, parentId);
      db.prepare("DELETE FROM chat_threads WHERE chat_threads.family_id = @family AND parent_id = ?").run(parentId);
      return n;
    })
    .immediate();
}

// ── What each message cost ──────────────────────────────────────────────

export interface TurnTokens {
  fresh: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
}

/** A message the parent sent, counted before the model runs, so a message that fails still counts toward the day's. */
export function startTurn(db: DB, now: number, parentId: string, model: string): string {
  const id = randomUUID();
  db.prepare("INSERT INTO chat_turns (family_id, id, parent_id, at, model) VALUES (@family, ?, ?, ?, ?)").run(id, parentId, now, model);
  return id;
}

/** Book the maximum cost before the network call, or return it when the Gateway declines the call. */
export function adjustTurnCost(db: DB, turnId: string, delta: bigint): boolean {
  return db.prepare("UPDATE chat_turns SET cost_micro = cost_micro + ? WHERE chat_turns.family_id = @family AND id = ?").run(delta, turnId).changes === 1;
}

/** Records one model call's measured tokens and adjusts the cost already booked for it. */
export function addToTurn(db: DB, turnId: string, tokens: TurnTokens, costMicro: bigint): void {
  db.prepare(
    `UPDATE chat_turns SET steps = steps + 1, fresh_tokens = fresh_tokens + ?, cache_read_tokens = cache_read_tokens + ?,
       cache_write_tokens = cache_write_tokens + ?, output_tokens = output_tokens + ?, cost_micro = cost_micro + ?
     WHERE chat_turns.family_id = @family AND id = ?`,
  ).run(tokens.fresh, tokens.cacheRead, tokens.cacheWrite, tokens.output, costMicro, turnId);
}

/** The parent's messages since `since`. */
export function parentTurnsSince(db: DB, parentId: string, since: number): number {
  return db.prepare<[string, number], { n: number }>("SELECT COUNT(*) AS n FROM chat_turns WHERE chat_turns.family_id = @family AND parent_id = ? AND at >= ?").get(parentId, since)?.n ?? 0;
}

/** What the family's chat cost since `since`, in micro-dollars. */
export function familySpendSince(db: DB, since: number): bigint {
  const row = db.prepare<[number], { total: number | bigint | null }>("SELECT SUM(cost_micro) AS total FROM chat_turns WHERE chat_turns.family_id = @family AND at >= ?").get(since);
  return BigInt(row?.total ?? 0);
}

/** The hourly clean-up's part (maintenance.ts): messages and what each cost, after CHAT_KEEP_DAYS; conversations left empty. */
export function pruneChat(db: DB, now: number): void {
  const before = now - CHAT_KEEP_DAYS * DAY;
  db.prepare("DELETE FROM chat_messages WHERE chat_messages.family_id = @family AND at <= ?").run(before);
  db.prepare(
    "DELETE FROM chat_threads WHERE chat_threads.family_id = @family AND updated_at <= ? AND NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.family_id = chat_threads.family_id AND m.thread_id = chat_threads.id)",
  ).run(before);
  db.prepare("DELETE FROM chat_turns WHERE chat_turns.family_id = @family AND at <= ?").run(before);
}
