/**
 * One answer to a parent's message: the model with the MCP server's tools, step by step, its words
 * streamed as they come (dashes rewritten), and the answer saved when it's done, even when the
 * browser stopped listening halfway.
 *
 * An answer never ends in silence. A model call that fails before it showed or ran anything is
 * asked once more, if there's time; when that can't help, the answer's last line says it stopped,
 * and whether anything may have changed. Before each model call, the budgets must hold the most it
 * could cost (budget.ts), and that much is held for it until its real cost is recorded, so other
 * answers running at once count it; a call that fails mid-way is counted as the most it could have cost,
 * unless the Gateway turned it away before the model ran. Logs hold a status and a code,
 * never what anyone said.
 */
import type { ChatConfig } from "../config.js";
import type { DB } from "../db.js";
import type { Deps } from "../deps.js";
import { directTool, type ActionReceipt } from "../mcp/actions.js";
import type { ParentPageKey } from "../parent-pages.js";
import {
  CHAT_CUT,
  CHAT_FAILED,
  CHAT_MAX_OUTPUT_TOKENS,
  CHAT_MAX_STEPS,
  CHAT_MAYBE_CHANGED,
  CHAT_NO_ANSWER,
  CHAT_NO_CREDIT,
  CHAT_NO_CREDIT_OPERATOR,
  CHAT_OFF,
  CHAT_REFUSED,
  CHAT_RETRY_MIN_MS,
  CHAT_TIMEOUT,
  CHAT_TRY_LATER,
  STEP_PROMPT_LIMIT,
  TURN_TOKEN_LIMIT,
  capsVerdict,
  readUsage,
  worstStep,
} from "./budget.js";
import { dashFilter } from "./dashes.js";
import { GatewayError, type ModelMessage, type StepResult, type ToolResultBlock, requestBody, streamStep } from "./gateway.js";
import { costMicro, priceFor, type StepTokens } from "./prices.js";
import { chatSystem } from "./prompt.js";
import { addServerSpend, utcMonth } from "./spend.js";
import { type ChatCard, addMessage, addToTurn, adjustTurnCost, questionInContext, startTurn, threadMessages } from "./store.js";
import { type ChatTools, chatTools } from "./tools.js";
import { HISTORY_LOAD, modelWindow } from "./window.js";

/** What the browser hears as an answer is made (web/chat.tsx sends each as a line of JSON). */
export type TurnEvent =
  | { t: "help"; reason: "crisis" | "refusal" }
  | { t: "text"; d: string }
  | { t: "work"; d: string }
  | { t: "action"; receipt: ActionReceipt }
  | { t: "proposal"; id: string }
  /** A button to a part of the parent page (open_parent_page): `device` is the phone's id, for a phone's page. */
  | { t: "page"; page: ParentPageKey; device: string | null }
  | { t: "done"; id: string };

/** What the browser shows while a tool runs. */
const WORK: Record<string, string> = {
  list_devices: "Looking at the phones",
  get_device_status: "Checking the phone",
  get_installed_apps: "Looking at the apps",
  get_app_changes: "Looking at what changed",
  list_unreviewed_apps: "Looking at apps to review",
  get_rules: "Reading the rules",
  get_policy: "Reading the rules",
  list_requests: "Reading the requests",
  get_screen_time: "Looking at screen time",
  get_calls: "Looking at calls",
  get_contacts: "Looking at contacts",
  get_location: "Looking at where the phone is",
  get_place_events: "Looking at places",
  get_network_activity: "Looking at network activity",
  get_mobile_data: "Looking at mobile data",
  get_server_health: "Checking the server",
  block_app: "Blocking the app",
  pause_phone: "Pausing the phone",
  lock_phone: "Locking the phone",
  change_screen_time: "Changing screen time",
  change_stages: "Writing a proposal",
  change_calls: "Changing calls",
  change_wifi_only: "Changing Wi-Fi only apps",
  change_web_filter: "Changing the web filter",
  change_phone: "Changing the phone's settings",
  change_texts: "Writing a proposal",
  change_location: "Writing a proposal",
  change_caregivers: "Changing caregivers",
  change_family: "Writing a proposal",
  answer_request: "Writing a proposal",
  mark_apps_reviewed: "Marking apps reviewed",
  locate_now: "Asking the phone where it is",
  propose_change: "Writing a proposal",
  open_parent_page: "Finding the right page",
  more_tools: "Getting the right tool",
};
export const workWords = (tool: string): string => WORK[tool] ?? "Checking Belay";

/** Worth asking again: no answer, a broken stream, a timeout, the provider's own failure. Never a refusal, a limit or a bad request. */
function retryable(e: GatewayError): boolean {
  if (e.code === "request_too_large") return false;
  return e.status === null || e.status === 408 || e.status >= 500 || (e.status === 200 && e.code !== "stream_too_large");
}

/**
 * The answer's last line when a model call failed: out of credit at the Gateway (who can add to
 * it: the operator's own parents are told where), the Gateway busy, or the chat off (a key
 * refused, zero data retention refused to the account, or no provider of the model keeping
 * nothing); otherwise whether anything may have changed. After a tool that changes things ran,
 * each says to check the phone's page.
 */
export function stoppedLine(e: GatewayError, wrote: boolean, operator = false): string {
  let why: string | null = null;
  if (e.status === 402) why = operator ? CHAT_NO_CREDIT_OPERATOR : CHAT_NO_CREDIT;
  else if (e.status === 429) why = CHAT_TRY_LATER;
  else if (e.status === 401 || e.status === 403 || e.code === "no_zdr_providers_available") why = CHAT_OFF;
  if (why === null) return wrote ? CHAT_FAILED : CHAT_NO_ANSWER;
  return wrote ? `${why} ${CHAT_MAYBE_CHANGED}` : why;
}

/** A call that never reported what it used can still be billed: all of its prompt written to the cache, and the most output. */
const unfinished = (prompt: number): StepTokens => ({ prompt, fresh: 0, cacheRead: 0, cacheWrite: prompt, output: CHAT_MAX_OUTPUT_TOKENS });

export interface TurnOptions {
  deps: Deps;
  chat: ChatConfig;
  db: DB;
  parent: { id: string; name: string };
  operatorFamily: boolean;
  threadId: string;
  tz: string;
  /** The parent's message mentions someone being harmed (crisis.ts): the help card goes first. */
  crisis: boolean;
  /** Best effort: the browser may be gone. */
  emit: (event: TurnEvent) => void;
  /** Tests make these short. */
  limits?: { timeout: { totalMs: number; stepMs: number; toolMs: number }; retryMinMs: number };
}

export interface TurnAnswer {
  id: string | null;
  text: string;
  cards: ChatCard[];
}

/** Answers the newest message in the thread (the parent's, saved already), and saves the answer. Never throws. */
export async function runTurn(o: TurnOptions): Promise<TurnAnswer> {
  const { deps, chat, db } = o;
  const limits = o.limits ?? { timeout: CHAT_TIMEOUT, retryMinMs: CHAT_RETRY_MIN_MS };
  const deadline = Date.now() + limits.timeout.totalMs;
  const emit = (event: TurnEvent) => {
    try {
      o.emit(event);
    } catch {
      // The browser left; the answer is still saved.
    }
  };
  const cards: ChatCard[] = [];
  const record = (receipt: ActionReceipt) => {
    cards.push({ kind: "action", receipt });
    emit({ t: "action", receipt });
  };
  const proposals: string[] = [];
  const pages: { page: ParentPageKey; device: string | null }[] = [];
  let shown = "";
  let line: string | null = null;
  // A tool that changes things began: sending the message again may not be safe.
  let wrote = false;
  const say = (delta: string) => {
    shown += delta;
    emit({ t: "text", d: delta });
  };
  if (o.crisis) {
    cards.push({ kind: "help", reason: "crisis" });
    emit({ t: "help", reason: "crisis" });
  }

  let tools: ChatTools | null = null;
  let turnId: string | null = null;
  let questionId = "";
  try {
    const price = priceFor(chat.model);
    if (!price) throw new Error("unpriced model");
    const history = threadMessages(db, o.threadId, HISTORY_LOAD);
    questionId = history.at(-1)?.id ?? "";
    const current = () => questionInContext(db, o.threadId, questionId);
    const accessChanged = "AI access changed. I stopped this answer. Ask again to start fresh.";
    const system = chatSystem(o.parent.name);
    tools = await chatTools(deps, {
      parentId: o.parent.id,
      parentName: o.parent.name,
      db,
      operatorFamily: o.operatorFamily,
      receipt: record,
      proposed: (id) => {
        if (proposals.includes(id)) return;
        proposals.push(id);
        emit({ t: "proposal", id });
      },
      page: (page, device) => {
        if (pages.some((p) => p.page === page && p.device === device)) return;
        pages.push({ page, device });
        emit({ t: "page", page, device });
      },
    });
    const messages: ModelMessage[] = modelWindow(history, o.tz);
    const turnAt = deps.now();
    let used = 0;
    let steps = 0;
    let tries = 0;
    for (;;) {
      if (!current()) {
        line = accessChanged;
        break;
      }
      if (steps >= CHAT_MAX_STEPS) {
        line = CHAT_CUT;
        break;
      }
      // The tools as they are now: more_tools may have loaded an area's since the last call.
      const request = { model: chat.model, maxTokens: CHAT_MAX_OUTPUT_TOKENS, system, tools: tools.definitions, messages, providers: price.providers };
      // Byte-level tokenizers can use a token per UTF-8 byte. Count the complete serialized
      // request and leave room for the provider's tool and message framing.
      const prompt = Buffer.byteLength(requestBody(request)) + 1024;
      if (prompt > STEP_PROMPT_LIMIT || used + prompt + CHAT_MAX_OUTPUT_TOKENS > TURN_TOKEN_LIMIT) {
        line = CHAT_CUT;
        break;
      }
      const left = deadline - Date.now();
      if (left <= 0) {
        line = wrote ? CHAT_FAILED : CHAT_NO_ANSWER;
        break;
      }
      const reserve = worstStep(price, prompt);
      const now = deps.now();
      const month = utcMonth(now);
      // Both budgets see the reservation before the call can be billed. If the process stops
      // before settlement, the reservation stays charged.
      try {
        const verdict = db.transaction(() => {
          const usage = readUsage(deps.server, db, o.parent.id, now, o.tz, turnAt);
          const refusal = capsVerdict(usage, chat.budgets, { newMessage: turnId === null, reserve });
          if (refusal) return refusal;
          turnId ??= startTurn(db, turnAt, o.parent.id, chat.model);
          if (!adjustTurnCost(db, turnId, reserve)) return CHAT_OFF;
          addServerSpend(deps.server, month, reserve);
          return null;
        }).immediate();
        if (verdict) {
          line = verdict;
          break;
        }
      } catch {
        line = CHAT_OFF;
        break;
      }
      const settle = (tokens: StepTokens | null) => {
        const id = turnId;
        if (!id) throw new Error("missing chat turn");
        const delta = (tokens ? costMicro(price, tokens) : 0n) - reserve;
        db.transaction(() => {
          if (tokens) addToTurn(db, id, tokens, delta);
          else adjustTurnCost(db, id, delta);
          addServerSpend(deps.server, month, delta);
        }).immediate();
      };
      steps++;
      const dashes = dashFilter();
      // Whether this step showed any words yet (set from inside the stream's callback).
      const step = { showed: false };
      const show = (piece: string) => {
        if (!piece) return;
        // Each step's words are a paragraph of their own.
        if (!step.showed && shown.trim() !== "" && piece.trim() !== "") say("\n\n");
        if (piece.trim() !== "") step.showed = true;
        if (step.showed) say(piece);
      };
      let result: StepResult;
      try {
        result = await streamStep({
          fetch: deps.fetch,
          apiKey: chat.apiKey,
          request,
          signal: AbortSignal.timeout(Math.min(limits.timeout.stepMs, left)),
          onText: (delta) => {
            show(dashes.push(delta));
          },
        });
      } catch (error) {
        const e = error instanceof GatewayError ? error : new GatewayError(null, "error");
        deps.log(`chat: AI Gateway ${e.status ?? "-"} ${e.code}`);
        show(dashes.end());
        // A client error before inference costs nothing. A timeout or a dropped connection can
        // still be billed, so keep the conservative charge for those.
        const notRun = (e.status !== null && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 499) || e.code === "request_too_large";
        settle(notRun ? null : unfinished(prompt));
        used += prompt + CHAT_MAX_OUTPUT_TOKENS;
        if (!step.showed && tries < 1 && retryable(e) && deadline - Date.now() >= limits.retryMinMs) {
          tries++;
          continue;
        }
        line = stoppedLine(e, wrote, o.operatorFamily);
        break;
      }
      show(dashes.end());
      settle(result.tokens);
      used += result.tokens.prompt + result.tokens.output;
      tries = 0;
      if (result.stopReason === "refusal") {
        if (!o.crisis) {
          cards.push({ kind: "help", reason: "refusal" });
          emit({ t: "help", reason: "refusal" });
        }
        line = CHAT_REFUSED;
        break;
      }
      if (result.stopReason === "max_tokens") {
        line = CHAT_CUT;
        break;
      }
      const calls = result.content.filter((b) => b.type === "tool_use");
      if (result.stopReason !== "tool_use" || calls.length === 0) break;
      messages.push({ role: "assistant", content: result.content });
      const results: ToolResultBlock[] = [];
      for (const call of calls) {
        if (!current()) break;
        const toolLeft = Math.min(limits.timeout.toolMs, deadline - Date.now());
        if (result.badInput.has(call.id)) {
          results.push({ type: "tool_result", tool_use_id: call.id, content: "Its input wasn't a JSON object, so it didn't run.", is_error: true });
          continue;
        }
        if (toolLeft < 1000) {
          results.push({ type: "tool_result", tool_use_id: call.id, content: "There was no time left to run it.", is_error: true });
          continue;
        }
        emit({ t: "work", d: workWords(call.name) });
        if (!tools.readOnly(call.name)) wrote = true;
        const before = cards.length;
        const out = await tools.call(call.name, call.input, { signal: AbortSignal.timeout(toolLeft), timeoutMs: toolLeft });
        if (out.isError && cards.length === before) {
          const tool = directTool.safeParse(call.name);
          if (tool.success) record({ tool: tool.data, outcome: "unconfirmed" });
        }
        results.push({ type: "tool_result", tool_use_id: call.id, content: out.text, ...(out.isError ? { is_error: true } : {}) });
      }
      messages.push({ role: "user", content: results });
    }
  } catch (error) {
    deps.log(`chat: the answer stopped (${error instanceof Error ? error.name : "error"})`);
    line ??= wrote ? CHAT_FAILED : CHAT_NO_ANSWER;
  } finally {
    await tools?.close();
  }

  for (const id of proposals) cards.push({ kind: "proposal", id });
  for (const p of pages) cards.push({ kind: "page", ...p });
  if (!line && shown.trim() === "" && !cards.some((c) => c.kind !== "help")) line = wrote ? CHAT_FAILED : CHAT_NO_ANSWER;
  if (line) say(`${shown.trim() ? "\n\n" : ""}${line}`);
  const text = shown.trim();
  let id: string | null = null;
  try {
    id = addMessage(db, deps.now(), o.threadId, { role: "belay", text, cards, replyTo: questionId });
  } catch (error) {
    deps.log(`chat: couldn't save an answer (${error instanceof Error ? error.name : "error"})`);
  }
  emit({ t: "done", id: id ?? "" });
  return { id, text, cards };
}
