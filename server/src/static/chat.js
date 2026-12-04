// Belay's chat page: sends a message and shows the answer as it's written. Without this file the
// form posts and the page comes back with the answer (web/chat.tsx). The answer's words go in as
// text, never as HTML; the only HTML put in is a card the server rendered (help, or Approve).
"use strict";
(() => {
  const form = document.getElementById("composer");
  const log = document.getElementById("chat-log");
  const field = document.getElementById("chat-text");
  const status = document.getElementById("chat-status");
  if (!(form instanceof HTMLFormElement) || !log || !(field instanceof HTMLTextAreaElement)) return;
  if (!window.fetch || !window.TextDecoder || !window.ReadableStream) return;
  const button = form.querySelector('button[type="submit"]');
  const root = document.documentElement;

  // On a phone, keep the composer above the keyboard: how much of the window the keyboard covers.
  const viewport = window.visualViewport;
  if (viewport) {
    const place = () => {
      const covered = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));
      root.style.setProperty("--keyboard", `${covered}px`);
    };
    viewport.addEventListener("resize", place);
    viewport.addEventListener("scroll", place);
    place();
  }

  // The field grows with what's typed, up to a third of the window.
  const grow = () => {
    field.style.height = "auto";
    field.style.height = `${Math.min(field.scrollHeight + 2, Math.max(120, Math.round(window.innerHeight / 3)))}px`;
  };
  field.addEventListener("input", grow);
  grow();

  const nearBottom = () => window.innerHeight + window.scrollY >= root.scrollHeight - 160;
  const toBottom = () => window.scrollTo(0, root.scrollHeight);
  // After an Approve or Reject the page returns to that card; otherwise to the newest message.
  if (log.children.length > 0 && !location.hash.startsWith("#proposal-")) toBottom();

  // With a mouse and keyboard, Enter sends and Shift+Enter starts a new line. On a phone, Enter is a new line.
  const finePointer = window.matchMedia && window.matchMedia("(pointer: fine)").matches;
  field.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || !finePointer) return;
    event.preventDefault();
    if (form.requestSubmit) form.requestSubmit();
  });

  const say = (text) => {
    if (status) status.textContent = text;
  };
  const problem = (text) => {
    let box = document.getElementById("chat-problem");
    if (!box) {
      box = document.createElement("div");
      box.id = "chat-problem";
      box.className = "notice error";
      box.setAttribute("role", "alert");
      form.before(box);
    }
    box.textContent = text;
  };
  const entry = (role) => {
    const li = document.createElement("li");
    li.className = `msg ${role}`;
    const who = document.createElement("span");
    who.className = "sr-only";
    who.textContent = role === "parent" ? "You:" : "Belay:";
    li.append(who);
    return li;
  };
  const bubble = (text) => {
    const div = document.createElement("div");
    div.className = "bubble";
    div.textContent = text;
    return div;
  };
  const stamp = (li, when) => {
    if (typeof when !== "string" || !when) return;
    const time = document.createElement("time");
    const words = document.createElement("span");
    words.className = "small muted";
    words.textContent = when;
    time.append(words);
    li.append(time);
  };
  const working = () => {
    const row = document.createElement("p");
    row.className = "working";
    const words = document.createElement("span");
    words.textContent = "Thinking";
    const dots = document.createElement("span");
    dots.className = "dots";
    dots.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 3; i++) dots.append(document.createElement("i"));
    row.append(words, dots);
    return { row, words };
  };
  // A card the server rendered: parsed in a template, so nothing in it runs.
  const card = (html) => {
    const template = document.createElement("template");
    template.innerHTML = typeof html === "string" ? html : "";
    return template.content;
  };
  const useThread = (id) => {
    if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id)) return;
    let input = form.elements.namedItem("thread");
    if (!(input instanceof HTMLInputElement)) {
      input = document.createElement("input");
      input.type = "hidden";
      input.name = "thread";
      form.append(input);
    }
    input.value = id;
    history.replaceState(null, "", `/chat?thread=${id}`);
  };

  let busy = false;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = field.value.trim();
    if (busy || !text) return;
    send(text);
  });

  async function send(text) {
    busy = true;
    if (button) button.disabled = true;
    document.getElementById("chat-problem")?.remove();
    document.getElementById("chat-empty")?.remove();
    const body = new URLSearchParams();
    for (const [name, value] of new FormData(form)) if (typeof value === "string") body.append(name, value);
    body.set("text", text);
    body.set("stream", "1");

    const mine = entry("parent");
    mine.append(bubble(text));
    const theirs = entry("belay");
    const words = bubble("");
    words.hidden = true;
    const work = working();
    theirs.append(words, work.row);
    log.append(mine, theirs);
    field.value = "";
    grow();
    toBottom();
    say("Sent. Belay's chat is answering.");

    let answer = "";
    let heard = false;
    let finished = false;
    const follow = (change) => {
      const stick = nearBottom();
      change();
      if (stick) toBottom();
    };
    const handle = (event) => {
      if (!event || typeof event !== "object") return;
      if (event.t === "thread") {
        heard = true;
        useThread(event.id);
        stamp(mine, event.when);
      } else if (event.t === "text" && typeof event.d === "string") {
        follow(() => {
          answer += event.d;
          words.hidden = false;
          words.textContent = answer;
          work.row.hidden = true;
        });
      } else if (event.t === "work" && typeof event.d === "string") {
        follow(() => {
          work.words.textContent = event.d;
          work.row.hidden = false;
          theirs.append(work.row);
        });
      } else if (event.t === "card") {
        follow(() => {
          if (event.place === "above") theirs.insertBefore(card(event.html), words);
          else theirs.append(card(event.html));
        });
      } else if (event.t === "done") {
        finished = true;
        follow(() => {
          work.row.remove();
          stamp(theirs, event.when);
          document.getElementById("latest")?.removeAttribute("id");
          theirs.id = "latest";
        });
        say(answer ? `Belay: ${answer}` : "Belay's chat answered.");
      }
    };

    try {
      let response;
      try {
        response = await fetch(form.action, { method: "POST", body, headers: { accept: "application/x-ndjson" }, credentials: "same-origin" });
      } catch {
        // Never reached the server, most likely: put the words back to send again.
        mine.remove();
        theirs.remove();
        if (!field.value) field.value = text;
        grow();
        problem("Belay couldn't be reached. Check the connection, then send it again.");
        say("");
        return;
      }
      const type = response.headers.get("content-type") || "";
      if (!response.ok || !response.body || !type.startsWith("application/x-ndjson")) {
        let reason = response.status === 401 || response.redirected ? "You're signed out. Reload the page and sign in again." : "That message couldn't be sent. Reload the page, then try again.";
        if (type.startsWith("application/json")) {
          try {
            const json = await response.json();
            if (json && typeof json.error === "string") reason = json.error;
          } catch {
            // The general words.
          }
        }
        mine.remove();
        theirs.remove();
        if (!field.value) field.value = text;
        grow();
        problem(reason);
        say("");
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffered = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffered += decoder.decode(value, { stream: true });
        let at;
        while ((at = buffered.indexOf("\n")) >= 0) {
          const line = buffered.slice(0, at);
          buffered = buffered.slice(at + 1);
          if (line.trim()) handle(JSON.parse(line));
        }
      }
    } catch {
      // The connection broke mid-answer: below.
    } finally {
      busy = false;
      if (button) button.disabled = false;
    }
    if (!finished && theirs.isConnected) {
      work.row.remove();
      const note = document.createElement("div");
      note.className = "notice warn";
      const line = document.createElement("p");
      line.textContent = heard
        ? "The connection dropped before the answer finished showing. Belay keeps the answer: reload to see it."
        : "The connection dropped. Reload to see whether your message was sent.";
      const again = document.createElement("button");
      again.type = "button";
      again.className = "quiet";
      again.textContent = "Reload";
      again.addEventListener("click", () => location.reload());
      note.append(line, again);
      theirs.append(note);
      say(line.textContent);
    }
  }
})();
