/**
 * Belay's chat for the rest of the parent page (docs/mcp.md, "Every action on the parent page,
 * from the chat"). The tools that change screen time, calls and the rest wait behind more_tools,
 * by area, and a message loads only the area the parent asked about, so each request keeps room
 * for the conversation and a tool's result under budget.ts's STEP_PROMPT_LIMIT. What only a
 * parent does is a button to its section of the parent page (open_parent_page), at one of the
 * server's own paths. Each new kind of proposal shows its Approve card in the chat. Against a
 * stand-in for the AI Gateway, as in chat.test.ts. Made-up families, names, sites and key only.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { listAudit } from "../src/audit.js";
import { STEP_PROMPT_LIMIT } from "../src/chat/budget.js";
import { GATEWAY_MESSAGES_URL } from "../src/chat/gateway.js";
import { DEFAULT_CHAT_MODEL } from "../src/chat/prices.js";
import { CHAT_CLIENT_NAME, CHAT_CONSENT_VERSION, type ChatCard, addMessage, giveConsent, newThread, threadMessages } from "../src/chat/store.js";
import { MORE_TOOLS, TOOL_AREAS, TOOL_RESULT_MAX, type ToolArea, chatTools } from "../src/chat/tools.js";
import { CHAT_BUDGET_DEFAULTS, type ChatConfig } from "../src/config.js";
import { getRules } from "../src/family/policy.js";
import { listProposals } from "../src/family/proposals.js";
import { buildMcpServer } from "../src/mcp/server.js";
import { PARENT_PAGES } from "../src/parent-pages.js";
import { getSettings, updateSettings } from "../src/settings.js";
import { T0, deviceCall, enrollPhone, get, pkg, postForm, signIn, snapshot, testServer, type TestServer } from "./helpers.js";
import { structureProblems } from "./html.js";

/** A made-up key, shaped like one. */
const KEY = "vck_madeup_7Qx2Lm9Pz4Rt6Wy8Bv3Nc5Df";
const CHAT: ChatConfig = { apiKey: KEY, model: DEFAULT_CHAT_MODEL, budgets: { ...CHAT_BUDGET_DEFAULTS } };
const PHONE = "Juniper's phone";
const AREAS = Object.keys(TOOL_AREAS) as ToolArea[];
const AREA_TOOLS = AREAS.flatMap((a) => [...TOOL_AREAS[a].tools]);

// ── A stand-in Gateway, as chat.test.ts's: each model call takes the next step ──

interface Reply {
  text?: string;
  tools?: { name: string; input: unknown }[];
}
interface Body {
  tools: { name: string; description: string; input_schema: unknown; cache_control?: unknown }[];
  messages: { role: string; content: { type: string; text?: string; content?: string; is_error?: boolean }[] }[];
}

const sse = (events: Record<string, unknown>[]) => events.map((e) => `event: ${String(e.type)}\ndata: ${JSON.stringify(e)}\n\n`).join("");

let toolIds = 0;
function replyEvents(r: Reply): Record<string, unknown>[] {
  const events: Record<string, unknown>[] = [
    {
      type: "message_start",
      message: {
        id: "msg_madeup",
        type: "message",
        role: "assistant",
        model: DEFAULT_CHAT_MODEL,
        content: [],
        stop_reason: null,
        usage: { input_tokens: 900, cache_read_input_tokens: 0, cache_creation_input_tokens: 9000, output_tokens: 1 },
      },
    },
  ];
  let index = 0;
  if (r.text !== undefined) {
    events.push({ type: "content_block_start", index, content_block: { type: "text", text: "" } });
    events.push({ type: "content_block_delta", index, delta: { type: "text_delta", text: r.text } });
    events.push({ type: "content_block_stop", index });
    index++;
  }
  for (const call of r.tools ?? []) {
    events.push({ type: "content_block_start", index, content_block: { type: "tool_use", id: `toolu_madeup_${++toolIds}`, name: call.name, input: {} } });
    events.push({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(call.input) } });
    events.push({ type: "content_block_stop", index });
    index++;
  }
  events.push({ type: "message_delta", delta: { stop_reason: r.tools?.length ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 60 } });
  events.push({ type: "message_stop" });
  return events;
}

function standIn(steps: Reply[]) {
  const sent: { raw: string; body: Body }[] = [];
  const spy = vi.fn((url: string | URL | Request, init?: RequestInit) => {
    const href = typeof url === "string" ? url : url instanceof URL ? url.href : url.url;
    if (href !== GATEWAY_MESSAGES_URL) return Promise.reject(new Error(`no network in tests: ${href}`));
    const raw = init?.body as string;
    sent.push({ raw, body: JSON.parse(raw) as Body });
    const step = steps.shift();
    if (!step) return Promise.resolve(new Response(JSON.stringify({ type: "error", error: { type: "api_error", message: "No more answers." } }), { status: 500 }));
    return Promise.resolve(new Response(sse(replyEvents(step)), { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8" } }));
  });
  return { fetch: spy as unknown as typeof fetch, sent };
}

// ── A family with the chat ──────────────────────────────────────────────

async function family(steps: Reply[] = [], apps = [pkg("com.example.maps", { label: "Trail Maps" })]) {
  const gateway = standIn(steps);
  const t = testServer({ config: { chat: CHAT }, fetch: gateway.fetch });
  updateSettings(t.db, { timezone: "America/New_York" });
  const me = await signIn(t, "robin", "Robin Alder");
  const phone = await enrollPhone(t, PHONE);
  expect((await deviceCall(t, phone.token, "inventory", snapshot(apps, T0))).status).toBe(200);
  giveConsent(t.db, t.now(), me.parent.id);
  return { t, gateway, me, phone };
}

type Me = Awaited<ReturnType<typeof signIn>>;
interface Line {
  t: string;
  [key: string]: unknown;
}

/** Sends as static/chat.js does, and reads the answer's lines to the end. */
async function streamed(t: TestServer, me: Me, text: string, thread?: string) {
  const res = await postForm(t, "/chat/send", { _csrf: me.csrf, text, stream: "1", ...(thread ? { thread } : {}) }, { cookie: me.cookie });
  const lines = (await res.text())
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Line);
  return {
    lines,
    answer: lines
      .filter((l) => l.t === "text")
      .map((l) => String(l.d))
      .join(""),
    thread: lines.find((l) => l.t === "thread")?.id as string | undefined,
  };
}

const names = (defs: { name: string }[]) => defs.map((d) => d.name);
const signal = new AbortController().signal;
const opts = { signal, timeoutMs: 5_000 };
/** A request's size as turn.ts counts it against STEP_PROMPT_LIMIT: the whole body in bytes, and room for the provider's framing. */
const counted = (raw: string) => Buffer.byteLength(raw) + 1024;

// ── more_tools ──────────────────────────────────────────────────────────

describe("the chat's tools", () => {
  it("are every MCP tool: reading, tightening, proposals and the page's buttons always, each area's tool once the model loads it", async () => {
    const { t, me } = await family();
    const tools = await chatTools(t.deps, { parentId: me.parent.id, parentName: "Robin Alder", db: t.db, operatorFamily: false, proposed: () => undefined, page: () => undefined });
    const always = names(tools.definitions);
    for (const name of ["list_devices", "get_installed_apps", "block_app", "pause_phone", "lock_phone", "change_wifi_only", "propose_change", "open_parent_page"]) expect(always).toContain(name);
    for (const name of AREA_TOOLS) expect(always).not.toContain(name);
    // The same last tool in every message, so the tools before it stay cached at the Gateway.
    expect(always.at(-1)).toBe(MORE_TOOLS);
    const more = tools.definitions.at(-1);
    for (const area of AREAS) expect(more?.description).toContain(`${area}: ${TOOL_AREAS[area].does}`);
    expect(more?.input_schema).toMatchObject({ properties: { area: { enum: AREAS } }, required: ["area"], additionalProperties: false });
    expect(tools.readOnly(MORE_TOOLS)).toBe(true);

    // Every area loaded: exactly the MCP server's tools, each once, and more_tools.
    for (const area of AREAS) expect((await tools.call(MORE_TOOLS, { area }, opts)).isError).toBe(false);
    const mcp = buildMcpServer(t.deps, { grantId: "listing", parentId: me.parent.id, parentName: "Robin Alder", clientName: "Claude", db: t.db, operatorFamily: false });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await mcp.connect(serverSide);
    const client = new Client({ name: "listing", version: "1.0.0" });
    await client.connect(clientSide);
    const listed = (await client.listTools()).tools.map((x) => x.name);
    await client.close();
    const every = names(tools.definitions);
    expect(new Set(every).size).toBe(every.length);
    expect(every.filter((n) => n !== MORE_TOOLS).sort()).toEqual([...listed].sort());
    expect(always.length + AREA_TOOLS.length).toBe(every.length);
    await tools.close();
  });

  it("load only the area asked for, after more_tools, for the rest of the message; asked again, nothing more; a wrong area is refused", async () => {
    const { t, me } = await family();
    const tools = await chatTools(t.deps, { parentId: me.parent.id, parentName: "Robin Alder", db: t.db, operatorFamily: false, proposed: () => undefined, page: () => undefined });
    const before = structuredClone(tools.definitions);
    const web = await tools.call(MORE_TOOLS, { area: "web" }, opts);
    expect(web.isError).toBe(false);
    expect(JSON.parse(web.text)).toMatchObject({ loaded: ["change_web_filter"] });
    // What came before is the same, byte for byte: only the area's tool is added, at the end.
    expect(tools.definitions.slice(0, before.length)).toEqual(before);
    expect(names(tools.definitions.slice(before.length))).toEqual(["change_web_filter"]);
    await tools.call(MORE_TOOLS, { area: "web" }, opts);
    await tools.call(MORE_TOOLS, { area: "calls" }, opts);
    expect(names(tools.definitions.slice(before.length))).toEqual(["change_web_filter", "change_calls"]);
    for (const bad of [{ area: "hardening" }, {}, { area: "web", also: "calls" }, "web", null]) {
      const refused = await tools.call(MORE_TOOLS, bad, opts);
      expect(refused).toEqual({ text: `Name one area: ${AREAS.join(", ")}.`, isError: true });
    }
    expect(tools.definitions).toHaveLength(before.length + 2);
    await tools.close();
  });

  it("let a message load an area, then tighten with its tool at once, in the chat's name; the next message starts without it", async () => {
    const { t, gateway, me, phone } = await family([
      { tools: [{ name: MORE_TOOLS, input: { area: "web" } }] },
      { tools: [{ name: "change_web_filter", input: { device: PHONE, change: { block_sites: ["games.example"] }, reason: "Robin asked to block it." } }] },
      { text: "games.example is blocked in Chrome now." },
      { text: "Yes, still blocked." },
    ]);
    const { lines, answer, thread } = await streamed(t, me, "Block games.example on Juniper's phone.");
    expect(answer).toBe("games.example is blocked in Chrome now.");
    expect(lines).toContainEqual({ t: "work", d: "Getting the right tool" });
    expect(getRules(t.db, phone.deviceId).chrome?.url_blocklist).toEqual(["games.example"]);
    expect(listAudit(t.db, { limit: 20, includeReads: false }).find((e) => e.action === "policy.web")).toMatchObject({ actor: "ai", clientName: CHAT_CLIENT_NAME, parentId: me.parent.id });

    const [first, second] = gateway.sent.map((s) => s.body.tools);
    expect(names(first ?? [])).not.toContain("change_web_filter");
    expect(names(second ?? []).slice(-2)).toEqual([MORE_TOOLS, "change_web_filter"]);
    // Only the cache's mark moves to the new last tool.
    const unmarked = (tools: Body["tools"]) => tools.map(({ cache_control: _mark, ...rest }) => rest);
    expect(unmarked(second ?? []).slice(0, first?.length)).toEqual(unmarked(first ?? []));

    await streamed(t, me, "Is it still blocked?", thread);
    expect(names(gateway.sent[3]?.body.tools ?? [])).not.toContain("change_web_filter");
  });

  it("fit the worst case: the biggest area loaded, then a result cut at TOOL_RESULT_MAX, under STEP_PROMPT_LIMIT with room left", async () => {
    // The area whose tool is biggest, as sent.
    const sizes = await (async () => {
      const { t, me } = await family();
      const out: { area: ToolArea; bytes: number }[] = [];
      for (const area of AREAS) {
        const tools = await chatTools(t.deps, { parentId: me.parent.id, parentName: "Robin Alder", db: t.db, operatorFamily: false, proposed: () => undefined, page: () => undefined });
        await tools.call(MORE_TOOLS, { area }, opts);
        out.push({ area, bytes: Buffer.byteLength(JSON.stringify(tools.definitions)) });
        await tools.close();
      }
      return out.sort((a, b) => b.bytes - a.bytes);
    })();
    const biggest = sizes[0]?.area ?? "screen_time";
    // A phone with more apps than one result holds, each with a name and permissions.
    const apps = Array.from({ length: 150 }, (_, i) => pkg(`com.example.app${String(i).padStart(3, "0")}`, { label: `Made-up "App" ${i}`, permissions: ["camera", "location"] }));
    const { t, gateway, me } = await family(
      [{ tools: [{ name: MORE_TOOLS, input: { area: biggest } }] }, { tools: [{ name: "get_installed_apps", input: { device: PHONE } }] }, { text: "Here are Juniper's apps." }],
      apps,
    );
    const { answer } = await streamed(t, me, "Show me every app on Juniper's phone, then I may change screen time.");
    expect(answer).toBe("Here are Juniper's apps.");
    const last = gateway.sent[2];
    const result = last?.body.messages.at(-1)?.content[0];
    expect(result).toMatchObject({ type: "tool_result" });
    expect(result?.is_error).toBeUndefined();
    expect(result?.content).toContain("[Cut here");
    expect(result?.content?.length).toBeGreaterThan(TOOL_RESULT_MAX);
    expect(names(last?.body.tools ?? []).at(-1)).toBe(TOOL_AREAS[biggest].tools.at(-1));
    // Room left for the conversation so far: a few exchanges of a parent's words and answers.
    const bytes = counted(last?.raw ?? "");
    expect(bytes).toBeLessThan(STEP_PROMPT_LIMIT - 3_000);
  });
});

// ── open_parent_page ────────────────────────────────────────────────────

describe("a button to the parent page", () => {
  it("goes under the answer, to the server's own path for the section, a phone's with the phone's id; it's kept with the answer", async () => {
    const { t, me, phone } = await family([
      { tools: [{ name: "open_parent_page", input: { page: "hardening", device: PHONE } }, { name: "open_parent_page", input: { page: "ai_categories" } }] },
      { text: "Only you can do that, on the parent page: the buttons below go there." },
    ]);
    const { lines, answer, thread } = await streamed(t, me, "Turn off factory reset, and let the chat read texts.");
    expect(answer).toContain("the buttons below go there");
    expect(lines).toContainEqual({ t: "work", d: "Finding the right page" });
    const cards = lines.filter((l) => l.t === "card").map((l) => String(l.html));
    expect(cards).toHaveLength(2);
    expect(cards[0]).toContain(`href="/devices/${phone.deviceId}#hardening"`);
    expect(cards[0]).toContain(PARENT_PAGES.hardening.title);
    expect(cards[1]).toContain('href="/settings#ai-reads"');
    const saved = threadMessages(t.db, thread ?? "").at(-1)?.cards;
    expect(saved).toEqual([
      { kind: "page", page: "hardening", device: phone.deviceId },
      { kind: "page", page: "ai_categories", device: null },
    ]);
    const page = await (await get(t, `/chat?thread=${thread ?? ""}`, me.cookie)).text();
    expect(structureProblems(page)).toEqual([]);
    expect(page).toContain(`href="/devices/${phone.deviceId}#hardening"`);
    expect(page).toContain('href="/settings#ai-reads"');
    // Nothing changed: the hardening stays as it was, and no proposal waits.
    expect(listProposals(t.db, { status: "pending" })).toEqual([]);
  });

  it("is never a link from the model or the family's data: an unknown section is refused, a stored one that isn't a section or a phone that's gone shows none", async () => {
    const { t, gateway, me } = await family([
      { tools: [{ name: "open_parent_page", input: { page: "https://elsewhere.example/settings" } }] },
      { text: "I couldn't find that page." },
    ]);
    const { lines } = await streamed(t, me, "Where do I change my password?");
    expect(lines.filter((l) => l.t === "card")).toEqual([]);
    expect(gateway.sent[1]?.body.messages.at(-1)?.content[0]).toMatchObject({ type: "tool_result", is_error: true });

    const thread = newThread(t.db, t.now(), me.parent.id);
    addMessage(t.db, t.now(), thread, { role: "parent", text: "Where's the hardening?" });
    const cards = [
      { kind: "page", page: "https://elsewhere.example/", device: null },
      { kind: "page", page: "hardening", device: "a-phone-the-family-never-had" },
      { kind: "page", page: "hardening", device: null },
      { kind: "page", page: "account", device: null },
    ] as unknown as ChatCard[];
    addMessage(t.db, t.now(), thread, { role: "belay", text: "Here.", cards });
    expect(threadMessages(t.db, thread).at(-1)?.cards).toEqual(cards.slice(1));
    const page = await (await get(t, `/chat?thread=${thread}`, me.cookie)).text();
    expect(structureProblems(page)).toEqual([]);
    expect(page).not.toContain("elsewhere.example");
    expect(page).not.toContain("#hardening");
    expect(page).toContain('href="/settings#account"');
  });
});

// ── New proposals in the chat ───────────────────────────────────────────

describe("a proposal from the rest of the parent page", () => {
  it("shows its Approve card under the answer, the family's own too, and applies only when a parent taps it", async () => {
    const { t, me } = await family([
      { tools: [{ name: MORE_TOOLS, input: { area: "family" } }] },
      { tools: [{ name: "change_family", input: { change: { silent_hours: 36 }, reason: "Juniper's phone is off on weekend trips." } }] },
      { text: "I proposed it. It waits for your Approve." },
    ]);
    const { lines, thread } = await streamed(t, me, "Don't warn me about silence until a day and a half.");
    expect(getSettings(t.db).silentHours).toBe(12);
    const [proposal] = listProposals(t.db, { status: "pending" });
    expect(proposal).toMatchObject({ deviceId: null, clientName: CHAT_CLIENT_NAME, parentName: "Robin Alder" });
    const id = proposal?.id ?? "";
    const card = String(lines.find((l) => l.t === "card")?.html);
    expect(card).toContain(`action="/proposals/${id}/approve"`);
    expect(card).toContain(`action="/proposals/${id}/reject"`);
    expect(card).toContain("36 hours");
    const page = await (await get(t, `/chat?thread=${thread ?? ""}`, me.cookie)).text();
    expect(structureProblems(page)).toEqual([]);
    expect(page).toContain(`action="/proposals/${id}/approve"`);

    const approved = await postForm(t, `/proposals/${id}/approve`, { _csrf: me.csrf, back: `/chat?thread=${thread ?? ""}` }, { cookie: me.cookie });
    expect(approved.status).toBe(302);
    expect(getSettings(t.db).silentHours).toBe(36);
  });
});

// ── Consent ─────────────────────────────────────────────────────────────

describe("the consent card", () => {
  it("says what the chat may change, what waits for Approve, and what's only on the parent page", async () => {
    expect(CHAT_CONSENT_VERSION).toBe(2);
    const { t, me } = await family();
    t.deps.server.prepare("UPDATE chat_consents SET version = ? WHERE parent_id = ?").run(CHAT_CONSENT_VERSION - 1, me.parent.id);
    const html = (await (await get(t, "/chat", me.cookie)).text()).replace(/&#39;/g, "'");
    for (const words of [
      "make a phone stricter",
      "Anything else you ask it to change waits for a parent to tap Approve",
      "giving someone access, an answer to your kid, or a setting",
      "it shows you a button to the right place",
    ]) {
      expect(html).toContain(words);
    }
  });
});
