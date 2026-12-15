/**
 * What the model reads of a conversation: its recent end, whole exchanges (a parent's message and
 * the answer after it), newest first, while they fit both limits; the newest exchange always goes,
 * however long. Only the words: what the parent typed and what Belay answered. Tools' results
 * aren't kept, so the model reads the family's data again, as it is now, when it needs it.
 */
import type { ModelMessage } from "./gateway.js";
import { sentLine } from "./prompt.js";
import type { ChatMessage } from "./store.js";

export const WINDOW_MESSAGES = 24;
export const WINDOW_TOKENS = 12_000;
/** Messages read from the database for a message's answer: more than the window ever holds. */
export const HISTORY_LOAD = 60;

const tokensOf = (m: ChatMessage) => Math.ceil(m.text.length / 3);

export function modelWindow(history: readonly ChatMessage[], tz: string): ModelMessage[] {
  const messages = history.filter((m) => m.inContext);
  if (messages.length === 0) return [];
  let start = messages.length - 1;
  while (start > 0 && messages[start]?.role !== "parent") start--;
  let tokens = 0;
  for (let i = messages.length - 1; i >= start; i--) tokens += tokensOf(messages[i] as ChatMessage);
  for (let i = start - 1; i >= 0; i--) {
    const m = messages[i] as ChatMessage;
    tokens += tokensOf(m);
    if (messages.length - i > WINDOW_MESSAGES || tokens > WINDOW_TOKENS) break;
    if (m.role === "parent") start = i;
  }
  const out: { role: "user" | "assistant"; text: string }[] = [];
  for (const m of messages.slice(start)) {
    const role = m.role === "parent" ? "user" : "assistant";
    const text = m.role === "parent" ? `${sentLine(m.at, tz)}\n${m.text}` : m.text.trim();
    if (!text) continue;
    const last = out.at(-1);
    // An answer that never came leaves two of the parent's messages together: the model reads them as one.
    if (last?.role === role) last.text += `\n\n${text}`;
    else out.push({ role, text });
  }
  while (out[0] && out[0].role !== "user") out.shift();
  return out.map((m) => ({ role: m.role, content: [{ type: "text", text: m.text }] }));
}
