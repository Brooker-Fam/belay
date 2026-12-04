/**
 * The chat's tools are the MCP server's own (mcp/server.ts), reached in memory: the same tools,
 * the same AI categories a parent allows in Settings, the same limits, refusals and activity log,
 * and the same rule that only tightening runs directly while anything that loosens is a
 * proposal. The chat is one more AI app, named "Belay chat", acting for the signed-in parent.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { DB } from "../db.js";
import type { Deps } from "../deps.js";
import { buildMcpServer } from "../mcp/server.js";
import type { ToolDefinition } from "./gateway.js";
import { CHAT_CLIENT_NAME } from "./store.js";

/** What one tool's result may put before the model; the rest is cut, and the model is told. */
export const TOOL_RESULT_MAX = 12_000;

/** How long the chat lets a phone take to say where it is (locate_now): it must fit in one message's time. */
export const CHAT_LOCATE_WAIT_MS = 10_000;

export interface ToolOutcome {
  text: string;
  isError: boolean;
}

export interface ChatTools {
  definitions: ToolDefinition[];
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
  /** Hears of each proposal a tool makes, or finds already waiting: its Approve card goes with the answer. */
  proposed: (proposalId: string) => void;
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
      proposed: (proposal) => {
        caller.proposed(proposal.id);
      },
    },
  );
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: CHAT_CLIENT_NAME, version: "1.0.0" });
  await client.connect(clientSide);
  const { tools } = await client.listTools();
  const reads = new Set(tools.filter((t) => t.annotations?.readOnlyHint === true).map((t) => t.name));
  const definitions: ToolDefinition[] = tools.map((t) => {
    const { $schema: _schema, ...schema } = t.inputSchema as Record<string, unknown>;
    return { name: t.name, description: t.description ?? t.title ?? t.name, input_schema: schema };
  });
  return {
    definitions,
    readOnly: (name) => reads.has(name),
    async call(name, input, opts) {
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
