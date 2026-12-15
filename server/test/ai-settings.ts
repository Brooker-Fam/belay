import { get, postForm, type TestServer } from "./helpers.js";
import { closest, elements, parseHtml } from "./html.js";

export async function saveAi(t: TestServer, who: { cookie: string }, ai_scope: string[], page?: string) {
  const html = page ?? (await (await get(t, "/settings", who.cookie)).text());
  const field = elements(parseHtml(html)).find((e) => e.attrs.get("name") === "ai_scope")!;
  const form = closest(field, "form")!;
  const values = Object.fromEntries(
    elements(form)
      .filter((e) => e.tag === "input" && e.attrs.has("name") && e.attrs.get("type") !== "checkbox")
      .map((e) => [e.attrs.get("name")!, e.attrs.get("value") ?? ""]),
  );
  return postForm(t, form.attrs.get("action")!, { ...values, ai_scope }, { cookie: who.cookie });
}
