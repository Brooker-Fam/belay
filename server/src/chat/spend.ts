/**
 * The operator's part of the chat: what every family's chat cost in a calendar month (UTC), for
 * the whole server's budget (BELAY_CHAT_SERVER_MONTHLY_BUDGET_MICRO). One number a month, no
 * family's: a family deleted, or a parent's history, takes nothing off it.
 */
import type { ServerDb } from "../db.js";

/** "2026-12" for a time, in UTC. */
export function utcMonth(ms: number): string {
  return new Date(ms).toISOString().slice(0, 7);
}

export function serverSpend(server: ServerDb, month: string): bigint {
  const row = server.prepare<[string], { cost_micro: number | bigint }>("SELECT cost_micro FROM chat_spend WHERE month = ?").get(month);
  return BigInt(row?.cost_micro ?? 0);
}

export function addServerSpend(server: ServerDb, month: string, costMicro: bigint): void {
  server.prepare("INSERT INTO chat_spend (month, cost_micro) VALUES (?, ?) ON CONFLICT (month) DO UPDATE SET cost_micro = cost_micro + excluded.cost_micro").run(month, costMicro);
}
