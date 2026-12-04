/**
 * What the chat's model costs, in whole micro-dollars per million tokens (BigInt, never a float),
 * so the budgets (chat/budget.ts) count what the AI Gateway bills. `long` applies once one
 * request's prompt passes `long.above` tokens. Cache writes are the 5-minute kind. Requests ask
 * for no particular region, so no regional surcharge applies.
 *
 * `providers` is the Gateway's `only` for the model: each one is on the Gateway's zero data
 * retention list, trains on nothing, and charges this row. A model with no row can't be priced,
 * and the chat stays off on it (config.ts). Add a row only for a model that takes the request
 * exactly as gateway.ts writes it (thinking turned off, no sampling settings, no prefill): some
 * refuse thinking turned off that way, and every message would fail.
 */

export interface Price {
  input: bigint;
  cacheRead: bigint;
  cacheWrite: bigint;
  output: bigint;
}

export interface ModelPrice {
  base: Price;
  long?: { above: number; price: Price };
  providers: readonly string[];
}

/** The chat's model unless BELAY_CHAT_MODEL names another priced one. */
export const DEFAULT_CHAT_MODEL = "anthropic/claude-haiku-5.5";

// The Gateway's /v1/models and /v1/models/{model}/endpoints listings, checked 2026-12-04.
const ANTHROPIC_PROVIDERS = ["anthropic", "bedrock", "claudeaws", "vertexAnthropic"] as const;

export const PRICES: Readonly<Record<string, ModelPrice>> = {
  "anthropic/claude-haiku-5.5": {
    base: { input: 100_000n, cacheRead: 10_000n, cacheWrite: 125_000n, output: 500_000n },
    long: { above: 100_000, price: { input: 500_000n, cacheRead: 50_000n, cacheWrite: 625_000n, output: 2_500_000n } },
    providers: ANTHROPIC_PROVIDERS,
  },
};

export function priceFor(model: string): ModelPrice | null {
  return Object.hasOwn(PRICES, model) ? (PRICES[model] ?? null) : null;
}

/** One model call's tokens. `fresh`: the prompt neither read from the cache nor written to it. */
export interface StepTokens {
  prompt: number;
  fresh: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
}

const whole = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);

/** The Gateway's usage numbers (Anthropic's names) as whole token counts. */
export function stepTokens(usage: { input_tokens?: unknown; cache_read_input_tokens?: unknown; cache_creation_input_tokens?: unknown; output_tokens?: unknown }): StepTokens {
  const fresh = whole(usage.input_tokens);
  const cacheRead = whole(usage.cache_read_input_tokens);
  const cacheWrite = whole(usage.cache_creation_input_tokens);
  return { prompt: fresh + cacheRead + cacheWrite, fresh, cacheRead, cacheWrite, output: whole(usage.output_tokens) };
}

const MILLION = 1_000_000n;

/** A call's cost, rounded to the nearest micro-dollar. */
export function costMicro(price: ModelPrice, t: StepTokens): bigint {
  const p = price.long && t.prompt > price.long.above ? price.long.price : price.base;
  const sum = BigInt(t.fresh) * p.input + BigInt(t.cacheRead) * p.cacheRead + BigInt(t.cacheWrite) * p.cacheWrite + BigInt(t.output) * p.output;
  return (sum + MILLION / 2n) / MILLION;
}

/** "$0.0042" for micro-dollars, for Settings and the CLI. */
export function dollars(micro: bigint): string {
  const a = micro < 0n ? -micro : micro;
  const fraction = (a % MILLION).toString().padStart(6, "0").replace(/0{1,4}$/, "");
  return `${micro < 0n ? "-" : ""}$${a / MILLION}.${fraction}`;
}
