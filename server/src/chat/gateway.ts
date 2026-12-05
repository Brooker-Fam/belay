/**
 * The chat's one outbound request: a model call through Vercel's AI Gateway, on its
 * Anthropic-compatible Messages endpoint, streamed. Every call asks the Gateway to route only to
 * providers that keep nothing (zero data retention) and train on nothing, and only to the
 * providers on the model's price row (prices.ts), so what the budgets count is what's billed.
 *
 * Plain fetch, no SDK. Safe by construction: one fixed address, never a redirect, no cookies or
 * cache, a time limit from the caller's signal, a cap on what's sent and on what's read back.
 * An error carries only the HTTP status and the Gateway's error code: never the request, the
 * reply's words or the key, so a log line made from one holds nothing a family said.
 */
import { stepTokens, type StepTokens } from "./prices.js";

export const GATEWAY_HOST = "ai-gateway.vercel.sh";
export const GATEWAY_MESSAGES_URL = `https://${GATEWAY_HOST}/v1/messages`;

/** What one request may be: the window, the tools and the step's results fit well within it (window.ts, turn.ts). */
export const MAX_REQUEST_BYTES = 1_000_000;
/** What one step's stream may be: a step writes at most a few thousand tokens. */
export const MAX_STREAM_BYTES = 2_000_000;
/** An error's body, read for its code alone. */
const MAX_ERROR_BYTES = 8_192;

/** On every request: no provider that keeps prompts or trains on them, and only these. */
export function gatewayOptions(providers: readonly string[]) {
  return { gateway: { zeroDataRetention: true, disallowPromptTraining: true, only: [...providers] } };
}

/** A failed call: its status (null: no response, or the stream broke) and a code, like "timeout" or "rate_limit_error". */
export class GatewayError extends Error {
  override name = "GatewayError";
  constructor(
    readonly status: number | null,
    readonly code: string,
  ) {
    super(`AI Gateway ${status ?? "-"} ${code}`);
  }
}

/** A code from the Gateway, as a short word: anything else in its place reads "error". */
const codeOf = (value: unknown): string | null => (typeof value === "string" && /^[A-Za-z0-9_.-]{1,60}$/.test(value) ? value : null);

export type ContentBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: "thinking"; thinking: string; signature: string }
  | { type: "redacted_thinking"; data: string };

export interface ToolResultBlock {
  type: "tool_result";
  tool_use_id: string;
  content: string;
  is_error?: boolean;
}

export type RequestBlock = ContentBlock | ToolResultBlock | { type: "text"; text: string; cache_control?: { type: "ephemeral" } };

export interface ModelMessage {
  role: "user" | "assistant";
  content: RequestBlock[];
}

export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
  cache_control?: { type: "ephemeral" };
}

export interface StepRequest {
  model: string;
  maxTokens: number;
  system: string;
  tools: ToolDefinition[];
  messages: ModelMessage[];
  providers: readonly string[];
}

export interface StepResult {
  content: ContentBlock[];
  /** "end_turn", "tool_use", "max_tokens", "refusal", or another the API adds. */
  stopReason: string | null;
  tokens: StepTokens;
  /** Tool calls whose input didn't come back as a JSON object: they don't run. */
  badInput: Set<string>;
}

/** The request's JSON: the system text and the tools cached together, and the conversation up to its newest message. */
export function requestBody(r: StepRequest): string {
  const tools = r.tools.map((t, i) => (i === r.tools.length - 1 ? { ...t, cache_control: { type: "ephemeral" as const } } : t));
  const last = r.messages.length - 1;
  const messages = r.messages.map((m, i) => {
    if (i !== last || m.content.length === 0) return m;
    const blocks = [...m.content];
    const end = blocks.length - 1;
    const tail = blocks[end];
    if (tail && (tail.type === "text" || tail.type === "tool_result")) blocks[end] = { ...tail, cache_control: { type: "ephemeral" } } as RequestBlock;
    return { ...m, content: blocks };
  });
  return JSON.stringify({
    model: r.model,
    max_tokens: r.maxTokens,
    stream: true,
    // Off: the answer streams as it's written, and the step caps hold.
    thinking: { type: "disabled" },
    system: [{ type: "text", text: r.system, cache_control: { type: "ephemeral" } }],
    tools,
    messages,
    providerOptions: gatewayOptions(r.providers),
  });
}

async function readCapped(body: ReadableStream<Uint8Array> | null, max: number): Promise<string> {
  if (!body) return "";
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) break;
      chunks.push(value);
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/**
 * A refused request's code: Anthropic's `{error: {type}}`, the Gateway's own `{error: {code}}`, or
 * the Gateway's `{error: "words", type}`, as when zero data retention needs a paid account (403
 * permission_denied) or no provider of the model keeps nothing (400 no_zdr_providers_available).
 */
async function errorCode(res: Response): Promise<string> {
  try {
    const parsed = JSON.parse(await readCapped(res.body, MAX_ERROR_BYTES)) as { error?: unknown; code?: unknown; type?: unknown };
    const error = typeof parsed.error === "object" && parsed.error !== null ? (parsed.error as { code?: unknown; type?: unknown }) : null;
    return codeOf(error?.code) ?? codeOf(error?.type) ?? codeOf(parsed.code) ?? codeOf(parsed.type) ?? "error";
  } catch {
    return "error";
  }
}

type Usage = Parameters<typeof stepTokens>[0];

/**
 * One model call. `onText` hears each piece of the answer's words as it streams. Throws a
 * GatewayError for anything but a whole answer.
 */
export async function streamStep(opts: { fetch: typeof fetch; apiKey: string; request: StepRequest; signal: AbortSignal; onText: (delta: string) => void }): Promise<StepResult> {
  const body = requestBody(opts.request);
  if (Buffer.byteLength(body) > MAX_REQUEST_BYTES) throw new GatewayError(null, "request_too_large");
  let res: Response;
  try {
    res = await opts.fetch(GATEWAY_MESSAGES_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${opts.apiKey}`,
        "content-type": "application/json",
        accept: "text/event-stream",
        "anthropic-version": "2023-06-01",
      },
      body,
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal: opts.signal,
    });
  } catch {
    throw new GatewayError(null, opts.signal.aborted ? "timeout" : "network");
  }
  if (!res.ok) throw new GatewayError(res.status, await errorCode(res));
  if (!(res.headers.get("content-type") ?? "").includes("text/event-stream")) {
    await res.body?.cancel().catch(() => undefined);
    throw new GatewayError(res.status, "not_a_stream");
  }
  if (!res.body) throw new GatewayError(res.status, "empty");

  const content: (ContentBlock | undefined)[] = [];
  const json = new Map<number, string>();
  const badInput = new Set<string>();
  let usage: Usage = {};
  // Set from inside handle(), so kept in an object the checks below read afresh.
  const state: { stopReason: string | null; stopped: boolean; outputCounted: boolean } = { stopReason: null, stopped: false, outputCounted: false };
  const more = (u: unknown) => {
    if (typeof u !== "object" || u === null) return;
    const next = u as Record<string, unknown>;
    const merged: Record<string, unknown> = { ...usage };
    for (const key of ["input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens", "output_tokens"] as const) {
      const v = next[key];
      if (typeof v === "number" && Number.isFinite(v) && v >= ((merged[key] as number | undefined) ?? 0)) merged[key] = v;
    }
    usage = merged;
  };

  const handle = (data: string) => {
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(data) as Record<string, unknown>;
    } catch {
      throw new GatewayError(res.status, "bad_stream");
    }
    const index = typeof event.index === "number" ? event.index : -1;
    switch (event.type) {
      case "message_start":
        more((event.message as { usage?: unknown } | undefined)?.usage);
        return;
      case "content_block_start": {
        const block = event.content_block as Record<string, unknown> | undefined;
        if (index < 0 || !block) return;
        if (block.type === "text") content[index] = { type: "text", text: typeof block.text === "string" ? block.text : "" };
        else if (block.type === "tool_use" && typeof block.id === "string" && typeof block.name === "string") {
          content[index] = { type: "tool_use", id: block.id, name: block.name, input: {} };
          json.set(index, "");
        } else if (block.type === "thinking") content[index] = { type: "thinking", thinking: "", signature: "" };
        else if (block.type === "redacted_thinking" && typeof block.data === "string") content[index] = { type: "redacted_thinking", data: block.data };
        if (block.type === "text" && typeof block.text === "string" && block.text) opts.onText(block.text);
        return;
      }
      case "content_block_delta": {
        const delta = event.delta as Record<string, unknown> | undefined;
        const block = content[index];
        if (!delta || !block) return;
        if (delta.type === "text_delta" && block.type === "text" && typeof delta.text === "string") {
          block.text += delta.text;
          opts.onText(delta.text);
        } else if (delta.type === "input_json_delta" && block.type === "tool_use" && typeof delta.partial_json === "string") {
          json.set(index, (json.get(index) ?? "") + delta.partial_json);
        } else if (delta.type === "thinking_delta" && block.type === "thinking" && typeof delta.thinking === "string") {
          block.thinking += delta.thinking;
        } else if (delta.type === "signature_delta" && block.type === "thinking" && typeof delta.signature === "string") {
          block.signature += delta.signature;
        }
        return;
      }
      case "content_block_stop": {
        const block = content[index];
        if (block?.type !== "tool_use") return;
        const raw = json.get(index) ?? "";
        try {
          const input = raw.trim() === "" ? {} : (JSON.parse(raw) as unknown);
          if (typeof input !== "object" || input === null || Array.isArray(input)) badInput.add(block.id);
          else block.input = input;
        } catch {
          badInput.add(block.id);
        }
        return;
      }
      case "message_delta": {
        const delta = event.delta as { stop_reason?: unknown } | undefined;
        if (typeof delta?.stop_reason === "string") state.stopReason = delta.stop_reason;
        const finalUsage = event.usage as Usage | undefined;
        if (typeof finalUsage?.output_tokens === "number" && Number.isSafeInteger(finalUsage.output_tokens) && finalUsage.output_tokens >= 0) state.outputCounted = true;
        more(finalUsage);
        return;
      }
      case "message_stop":
        state.stopped = true;
        return;
      case "error": {
        const error = event.error as { type?: unknown; code?: unknown } | undefined;
        throw new GatewayError(res.status, codeOf(error?.code) ?? codeOf(error?.type) ?? "error");
      }
      default:
        // "ping", and whatever the API adds.
        return;
    }
  };

  const reader = (res.body as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  let data: string[] = [];
  let size = 0;
  const line = (text: string) => {
    if (text === "") {
      if (data.length) handle(data.join("\n"));
      data = [];
    } else if (text.startsWith("data:")) data.push(text.slice(text.startsWith("data: ") ? 6 : 5));
    // "event:" names the same type the data does; ":" lines are the Gateway's heartbeat.
  };
  try {
    for (;;) {
      let chunk: Awaited<ReturnType<typeof reader.read>>;
      try {
        chunk = await reader.read();
      } catch {
        throw new GatewayError(null, opts.signal.aborted ? "timeout" : "stream_broke");
      }
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > MAX_STREAM_BYTES) throw new GatewayError(res.status, "stream_too_large");
      buffered += decoder.decode(chunk.value, { stream: true });
      let at: number;
      while ((at = buffered.indexOf("\n")) >= 0) {
        line(buffered.slice(0, at).replace(/\r$/, ""));
        buffered = buffered.slice(at + 1);
      }
      if (state.stopped) break;
    }
    if (!state.stopped) {
      line(buffered.replace(/\r$/, ""));
      line("");
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
  if (!state.stopped) throw new GatewayError(null, opts.signal.aborted ? "timeout" : "stream_ended");
  const tokens = stepTokens(usage);
  if (!tokens.prompt || !state.outputCounted) throw new GatewayError(res.status, "missing_usage");
  return { content: content.filter((b): b is ContentBlock => b !== undefined), stopReason: state.stopReason, tokens, badInput };
}
