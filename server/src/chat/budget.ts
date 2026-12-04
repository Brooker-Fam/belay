/**
 * The chat's limits. Every one fails closed: a budget set to anything but a whole number is 0
 * (config.ts), a count that can't be read stops the chat, and a model call runs only when the
 * most it could cost still fits every budget. At a limit the chat says so in one line, and the
 * rest of Belay works as usual.
 */
import type { ChatConfig } from "../config.js";
import type { DB, ServerDb } from "../db.js";
import { dayKey, localToEpoch, startOfDay, zoned } from "../time.js";
import { costMicro, type ModelPrice } from "./prices.js";
import { serverSpend, utcMonth } from "./spend.js";
import { familySpendSince, parentTurnsSince } from "./store.js";

/** A parent's messages a day (the family's day). */
export const CHAT_DAILY_MESSAGES = 50;
/** Model calls for one message: each tool round is one. */
export const CHAT_MAX_STEPS = 6;
/** What one model call may write. */
export const CHAT_MAX_OUTPUT_TOKENS = 1500;
/** A model call whose prompt would pass this isn't made: the message ends there. */
export const STEP_PROMPT_LIMIT = 60_000;
/** One message's model calls together, prompts and answers. */
export const TURN_TOKEN_LIMIT = 200_000;
/** One message's time, one model call's, one tool's. */
export const CHAT_TIMEOUT = { totalMs: 55_000, stepMs: 25_000, toolMs: 15_000 };
/** A model call that failed before it showed or ran anything is asked once more, if this much time is left. */
export const CHAT_RETRY_MIN_MS = 15_000;

export const LIMIT_MESSAGE = "That's the chat's limit for today. Everything else works as usual.";
export const MONTH_MESSAGE = "That's the chat's limit for this month. Everything else works as usual.";
export const CHAT_OFF = "The chat isn't available right now. Everything else works as usual.";
export const CHAT_FAILED = "Something went wrong, so the answer stopped. Check the phone's page before you ask again: a change may already have been made.";
export const CHAT_NO_ANSWER = "That answer didn't finish, and nothing changed, so it's safe to send it again.";
export const CHAT_CUT = "That answer got too long to finish. Try asking about one thing at a time.";
export const CHAT_REFUSED = "The AI model wouldn't answer that. Try asking another way.";
export const CHAT_BUSY = "Belay is still answering your last message. Wait for it to finish, then send this again.";

export interface Usage {
  /** The parent's messages today. */
  mine: number;
  familyDay: bigint;
  familyMonth: bigint;
  serverMonth: bigint;
}

/** Midnight today and on the 1st of this month, in the family's timezone. */
export function familyWindows(now: number, tz: string): { day: number; month: number } {
  const p = zoned(now, tz);
  return { day: startOfDay(dayKey(now, tz), tz), month: localToEpoch(tz, p.year, p.month, 1) };
}

export function readUsage(server: ServerDb, db: DB, parentId: string, now: number, tz: string): Usage {
  const w = familyWindows(now, tz);
  return {
    mine: parentTurnsSince(db, parentId, w.day),
    familyDay: familySpendSince(db, w.day),
    familyMonth: familySpendSince(db, w.month),
    serverMonth: serverSpend(server, utcMonth(now)),
  };
}

/** The most a model call with this prompt could cost: all of it written to the cache, and the most output. */
export function worstStep(price: ModelPrice, promptTokens: number): bigint {
  return costMicro(price, { prompt: promptTokens, fresh: 0, cacheRead: 0, cacheWrite: promptTokens, output: CHAT_MAX_OUTPUT_TOKENS });
}

/**
 * Why the next model call can't run, or null. `newMessage`: the parent's own message, which their
 * day's count limits; `reserve`: the most that call could cost (worstStep).
 */
export function capsVerdict(u: Usage, budgets: ChatConfig["budgets"], opts: { newMessage: boolean; reserve: bigint }): string | null {
  if (u.serverMonth + opts.reserve > budgets.serverMonthly) return MONTH_MESSAGE;
  if (u.familyMonth + opts.reserve > budgets.familyMonthly) return MONTH_MESSAGE;
  if (u.familyDay + opts.reserve > budgets.familyDaily) return LIMIT_MESSAGE;
  if (opts.newMessage && u.mine >= CHAT_DAILY_MESSAGES) return LIMIT_MESSAGE;
  return null;
}

/** A generous count of tokens in what's sent, before the model counts them: one for every 2.5 characters of English and JSON. */
export const roughTokens = (chars: number): number => Math.ceil((chars * 2) / 5);
