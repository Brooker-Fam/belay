// Belay parent pages: small conveniences only. Everything works without this file.
"use strict";
document.addEventListener("submit", (event) => {
  const form = event.target;
  const message = form instanceof HTMLFormElement ? form.dataset.confirm : undefined;
  if (message && !window.confirm(message)) event.preventDefault();
});
for (const field of document.querySelectorAll("input[data-browser-timezone]")) {
  if (!field.value || field.value === "UTC") {
    try {
      field.value = Intl.DateTimeFormat().resolvedOptions().timeZone || field.value;
    } catch {
      // Leave the server's guess.
    }
  }
}
for (const button of document.querySelectorAll("button[data-copy]")) {
  button.hidden = false;
  button.addEventListener("click", () => {
    const target = document.getElementById(button.dataset.copy || "");
    if (target && navigator.clipboard) {
      navigator.clipboard.writeText(target.textContent || "").then(() => {
        button.textContent = "Copied";
      });
    }
  });
}
// A form that came back with a problem: start there, so a screen reader reads it first.
const problem = document.querySelector(".notice.error:not([data-standing])");
if (problem instanceof HTMLElement) {
  problem.tabIndex = -1;
  problem.focus();
}
// On a phone, a phone's tabs are a row that scrolls sideways: start it at the current page.
for (const link of document.querySelectorAll('nav.tabs [aria-current="page"]')) {
  const strip = link.parentElement;
  if (strip && strip.scrollWidth > strip.clientWidth) strip.scrollLeft = link.offsetLeft - (strip.clientWidth - link.offsetWidth) / 2;
}
// The menu's More on a phone: without this file it's a link to #more, a sheet that :target shows.
// Here it's a button that opens the sheet in place, keeps the focus in it, and closes with Escape,
// a tap beside it or Close, handing the focus back.
const more = document.getElementById("more");
const moreLink = document.getElementById("more-link");
if (more && moreLink) {
  const isOpen = () => more.classList.contains("open");
  const targets = () => [...more.querySelectorAll("a[href], button")].filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);
  const open = () => {
    more.classList.add("open");
    document.documentElement.classList.add("menu-open");
    moreLink.setAttribute("aria-expanded", "true");
    const first = targets()[0];
    if (first) first.focus();
  };
  const close = () => {
    more.classList.remove("open");
    document.documentElement.classList.remove("menu-open");
    moreLink.setAttribute("aria-expanded", "false");
    moreLink.focus();
  };
  moreLink.setAttribute("role", "button");
  moreLink.setAttribute("aria-expanded", "false");
  moreLink.setAttribute("aria-controls", "more");
  moreLink.addEventListener("click", (event) => {
    event.preventDefault();
    if (isOpen()) close();
    else open();
  });
  moreLink.addEventListener("keydown", (event) => {
    if (event.key !== " ") return;
    event.preventDefault();
    moreLink.click();
  });
  for (const link of more.querySelectorAll("[data-close]")) {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      close();
    });
  }
  more.addEventListener("keydown", (event) => {
    if (!isOpen()) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "Tab") {
      const all = targets();
      const first = all[0];
      const last = all[all.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });
  // Opened by its link before this file ran: the class takes over from :target.
  if (location.hash === "#more") {
    location.replace("#more-link");
    open();
  }
}
// A long page's less-used sections (Fold, web/ui.tsx): each folds under its heading, whose words
// become a button that opens and closes it. Without this file they're open. One the server marks
// (something's wrong in it) stays open, and all of them when a form on the page came back with a
// problem; one the address points into (a form's way back, a link on the page) opens.
const folds = [...document.querySelectorAll("section.fold")];
if (folds.length > 0) {
  const toggleOf = (section) => section.querySelector(":scope > :first-child > .fold-toggle");
  const setOpen = (section, open) => {
    const toggle = toggleOf(section);
    const body = section.querySelector(":scope > .fold-body");
    if (!toggle || !body) return;
    toggle.setAttribute("aria-expanded", String(open));
    body.hidden = !open;
  };
  const cameBack = problem instanceof HTMLElement;
  folds.forEach((section, i) => {
    const heading = section.firstElementChild;
    const body = section.querySelector(":scope > .fold-body");
    if (!heading || !body || !/^H[2-6]$/.test(heading.tagName)) return;
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "fold-toggle";
    if (!body.id) body.id = `fold-${i}`;
    toggle.setAttribute("aria-controls", body.id);
    toggle.append(...heading.childNodes);
    heading.append(toggle);
    section.classList.add("folds");
    toggle.addEventListener("click", () => setOpen(section, toggle.getAttribute("aria-expanded") !== "true"));
    setOpen(section, cameBack || section.hasAttribute("data-open"));
  });
  const reveal = () => {
    let id = "";
    try {
      id = decodeURIComponent(location.hash.slice(1));
    } catch {
      return;
    }
    const target = id ? document.getElementById(id) : null;
    const inside = target && target.closest("section.fold");
    if (!inside) return;
    for (let section = inside; section; section = section.parentElement && section.parentElement.closest("section.fold")) setOpen(section, true);
    target.scrollIntoView();
  };
  window.addEventListener("hashchange", reveal);
  reveal();
}
for (const box of document.querySelectorAll("input[data-select-all]")) {
  box.addEventListener("change", () => {
    for (const other of document.querySelectorAll(`input[name="${box.dataset.selectAll}"]`)) other.checked = box.checked;
  });
}

// Settings → Notifications: subscribes this browser to Web Push with the server's public key,
// then posts the subscription with the page's form (and its CSRF token).
function fromBase64Url(text) {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

async function setUpNotifications(onForm) {
  const offForm = document.getElementById("push-off");
  const onButton = onForm.querySelector("button");
  const offButton = offForm && offForm.querySelector("button");
  const status = document.querySelector("[data-push-status]");
  const say = (text) => {
    if (status) status.textContent = text;
  };
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    const help = document.querySelector("[data-push-unsupported]");
    if (help) help.hidden = false;
    return;
  }
  const registration = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const current = await registration.pushManager.getSubscription();
  onButton.hidden = false;
  if (current && offButton) {
    offButton.hidden = false;
    say("Notifications are on for this browser.");
  }
  onButton.addEventListener("click", async () => {
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        say("This browser blocks notifications from Belay. Allow them in its settings, then try again.");
        return;
      }
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(onForm.dataset.vapidKey || "") });
      const json = subscription.toJSON();
      onForm.elements.namedItem("endpoint").value = json.endpoint || "";
      onForm.elements.namedItem("p256dh").value = (json.keys && json.keys.p256dh) || "";
      onForm.elements.namedItem("auth").value = (json.keys && json.keys.auth) || "";
      onForm.submit();
    } catch {
      say("This browser couldn't turn on notifications.");
    }
  });
  if (offButton) {
    offButton.addEventListener("click", async () => {
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        offForm.elements.namedItem("endpoint").value = subscription.endpoint;
        await subscription.unsubscribe();
      }
      offForm.submit();
    });
  }
}

const pushForm = document.getElementById("push-on");
if (pushForm) {
  setUpNotifications(pushForm).catch(() => {
    const status = document.querySelector("[data-push-status]");
    if (status) status.textContent = "This browser couldn't set up notifications.";
  });
}
