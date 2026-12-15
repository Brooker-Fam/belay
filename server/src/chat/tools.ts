/**
 * The chat's tools are the MCP server's own (mcp/server.ts), reached in memory: the same tools,
 * the same AI categories a parent allows in Settings, the same limits, refusals and activity log,
 * and the same rule that only tightening runs directly while anything else that changes the kid's
 * phone or the family's settings is a proposal. The chat is one more AI app, named "Belay chat",
 * acting for the signed-in parent. What only a parent does on the parent page, the chat shows as a
 * button to the right section there (open_parent_page).
 *
 * The tools that change screen time, calls and the rest of the parent page (docs/mcp.md, "Every
 * action on the parent page, from the chat") wait behind more_tools, by area: the model loads an
 * area's tool when the parent asks for a change there, for the rest of that message. Every byte of
 * a request counts against budget.ts's STEP_PROMPT_LIMIT, and sent with every message they'd take
 * the room the conversation and a tool's result need. Reading, blocking an app, pausing, locking,
 * Wi-Fi only, propose_change and open_parent_page are always there. An MCP client lists them all.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";
import type { DB } from "../db.js";
import type { Deps } from "../deps.js";
import type { ActionReceipt } from "../mcp/actions.js";
import { buildMcpServer } from "../mcp/server.js";
import type { ParentPageKey } from "../parent-pages.js";
import type { ToolDefinition } from "./gateway.js";
import { CHAT_CLIENT_NAME } from "./store.js";

/** What one tool's result may put before the model; the rest is cut, and the model is told. */
export const TOOL_RESULT_MAX = 12_000;

/** How long the chat lets a phone take to say where it is (locate_now): it must fit in one message's time. */
export const CHAT_LOCATE_WAIT_MS = 10_000;

/** The chat's own tool, not the MCP server's: it loads one area's tool. */
export const MORE_TOOLS = "more_tools";

/** The areas more_tools loads, each its tool, and what it changes in a few words for the model. */
export const TOOL_AREAS = {
  screen_time: { tools: ["change_screen_time"], does: "limits, schedules, apps that don't count, self-serve, warnings, a stage's rules, a move to a stage" },
  calls: { tools: ["change_calls"], does: "who may call, contacts, blocked numbers, quiet times, calls on or off, recording, private numbers" },
  web: { tools: ["change_web_filter"], does: "the web filter, Chrome, hiding browsers, network logging, private websites" },
  phone: { tools: ["change_phone"], does: "a phone's name, new apps, setting locks, the blocked-app message, the agreement, measuring, extra time, stopping a kind of data" },
  texts: { tools: ["change_texts"], does: "texts on or off, what Belay sends, an alert that was a mistake" },
  location: { tools: ["change_location"], does: "how the phone shares where it is, places, lost mode" },
  answer: { tools: ["answer_request"], does: "answering the kid's requests" },
  caregivers: { tools: ["change_caregivers"], does: "adding, changing, renewing or ending a caregiver" },
  family: { tools: ["change_family"], does: "the timezone, when a phone counts as silent, how long data is kept, the map, the family's emergency card" },
  stages: { tools: ["change_stages"], does: "adding, renaming, renumbering or deleting a stage" },
} as const satisfies Record<string, { tools: readonly string[]; does: string }>;
export type ToolArea = keyof typeof TOOL_AREAS;
const AREA_KEYS = Object.keys(TOOL_AREAS) as [ToolArea, ...ToolArea[]];
const ON_REQUEST: ReadonlySet<string> = new Set(Object.values(TOOL_AREAS).flatMap((a) => a.tools));
const MoreToolsInput = z.strictObject({ area: z.enum(AREA_KEYS) });

/** more_tools: the same in every request, so what comes before it stays cached at the Gateway (gateway.ts). */
const MORE_TOOLS_DEFINITION: ToolDefinition = {
  name: MORE_TOOLS,
  description: `Loads an area's tool, for the rest of this message: when the parent asks to change something there, load it, then use it. ${AREA_KEYS.map((a) => `${a}: ${TOOL_AREAS[a].does}`).join("; ")}.`,
  input_schema: { type: "object", properties: { area: { type: "string", enum: AREA_KEYS } }, required: ["area"], additionalProperties: false },
};

export interface ToolOutcome {
  text: string;
  isError: boolean;
}

export interface ChatTools {
  /** What goes with the next model call: the tools, with the areas more_tools loaded so far. */
  readonly definitions: ToolDefinition[];
  /** Whether a tool only reads: a message that stopped after only reads changed nothing. */
  readOnly(name: string): boolean;
  call(name: string, input: unknown, opts: { signal: AbortSignal; timeoutMs: number }): Promise<ToolOutcome>;
  close(): Promise<void>;
}

export interface ChatCaller {
  parentId: string;
  parentName: string;
  db: DB;
  operatorFamily: boolean;
  receipt?: (receipt: ActionReceipt) => void;
  /** Hears of each proposal a tool makes, or finds already waiting: its Approve card goes with the answer. */
  proposed: (proposalId: string) => void;
  /** Hears of each part of the parent page open_parent_page sends the parent to: its button goes with the answer. */
  page: (page: ParentPageKey, deviceId: string | null) => void;
}

/** A tool result's text for the model, cut to TOOL_RESULT_MAX. */
export function forModel(text: string): string {
  return text.length <= TOOL_RESULT_MAX ? text : `${text.slice(0, TOOL_RESULT_MAX)}\n[Cut here: the rest was too long. Ask for less, like one phone or a shorter time.]`;
}

export async function chatTools(deps: Deps, caller: ChatCaller): Promise<ChatTools> {
  const server = buildMcpServer(
    { ...deps, locateWaitMs: Math.min(deps.locateWaitMs, CHAT_LOCATE_WAIT_MS) },
    {
      // Each parent's chat is a connection of its own, for the limits on checks and locks (mcp/limits.ts).
      grantId: `chat ${caller.parentId}`,
      parentId: caller.parentId,
      parentName: caller.parentName,
      clientName: CHAT_CLIENT_NAME,
      db: caller.db,
      operatorFamily: caller.operatorFamily,
      receipt: caller.receipt,
      proposed: (proposal) => {
        caller.proposed(proposal.id);
      },
      page: (page, deviceId) => {
        caller.page(page, deviceId);
      },
    },
  );
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: CHAT_CLIENT_NAME, version: "1.0.0" });
  await client.connect(clientSide);
  const { tools } = await client.listTools();
  const reads = new Set(tools.filter((t) => t.annotations?.readOnlyHint === true).map((t) => t.name));
  const all: ToolDefinition[] = tools.map((t) => {
    const { $schema: _schema, ...schema } = t.inputSchema as Record<string, unknown>;
    return { name: t.name, description: t.description ?? t.title ?? t.name, input_schema: schema };
  });
  // The areas' tools loaded so far, in the order they were: each goes after more_tools.
  const loaded: ToolDefinition[] = [];
  const always = [...all.filter((d) => !ON_REQUEST.has(d.name)), MORE_TOOLS_DEFINITION];
  return {
    get definitions() {
      return [...always, ...loaded];
    },
    // Loading a tool changes nothing in the family.
    readOnly: (name) => name === MORE_TOOLS || reads.has(name),
    async call(name, input, opts) {
      if (name === MORE_TOOLS) {
        const asked = MoreToolsInput.safeParse(input);
        if (!asked.success) return { text: `Name one area: ${AREA_KEYS.join(", ")}.`, isError: true };
        const names = TOOL_AREAS[asked.data.area].tools;
        for (const d of all) if ((names as readonly string[]).includes(d.name) && !loaded.includes(d)) loaded.push(d);
        return { text: JSON.stringify({ loaded: names, note: "In your tools now, for the rest of this message: use it." }), isError: false };
      }
      try {
        const result = await client.callTool({ name, arguments: (input ?? {}) as Record<string, unknown> }, undefined, { signal: opts.signal, timeout: opts.timeoutMs });
        const content = Array.isArray(result.content) ? (result.content as { type?: unknown; text?: unknown }[]) : [];
        const text = content
          .filter((c) => c.type === "text" && typeof c.text === "string")
          .map((c) => c.text as string)
          .join("\n");
        return { text: forModel(text || "(no result)"), isError: result.isError === true };
      } catch (error) {
        // The SDK's own words (a bad input, a timeout): never the family's data.
        const words = error instanceof Error ? error.message.slice(0, 300) : "the tool failed";
        return { text: opts.signal.aborted ? "That took too long and stopped." : `That didn't work: ${words}`, isError: true };
      }
    },
    async close() {
      await client.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    },
  };
}
