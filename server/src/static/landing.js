// The page about Belay (web/landing.tsx): "You're the belayer", the altimeter, and the gentle
// reveals. Plain browser JavaScript under the page's Content-Security-Policy: no inline styles
// (positions go through the CSSOM), nothing fetched, nothing stored. The score is forgotten when
// the page goes. Sound is off unless the visitor turns it on. Under prefers-reduced-motion,
// everything happens at once and nothing flies around.
(() => {
  "use strict";

  const doc = document;
  doc.documentElement.classList.add("ld-js");
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let still = motionQuery.matches;
  if (motionQuery.addEventListener) motionQuery.addEventListener("change", (e) => (still = e.matches));

  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const f = (n) => (Math.round(n * 10) / 10).toString();
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const clamp01 = (t) => clamp(t, 0, 1);
  const seg = (t, a, b) => clamp01((t - a) / (b - a));
  const lerp = (a, b, t) => a + (b - a) * t;
  const lerpP = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });
  const arc = (a, b, t, lift) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) - Math.sin(Math.PI * t) * lift });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const easeOutBack = (t) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, still ? Math.min(ms, 600) : ms));

  // ── Reveals and the altimeter (the whole page) ─────────────────────────

  const revealables = doc.querySelectorAll(".ld-sec h2, .ld-art, .ld-shots > li, .ld-icons > li, .ld-fit-card, .ld-steps > li, .ld-faq-item");
  if ("IntersectionObserver" in window && !still) {
    const seen = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("is-in");
          seen.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    let lastParent = null;
    let n = 0;
    revealables.forEach((el) => {
      if (el.parentElement !== lastParent) {
        lastParent = el.parentElement;
        n = 0;
      }
      el.classList.add("ld-reveal");
      el.style.transitionDelay = `${Math.min(n++, 5) * 70}ms`;
      seen.observe(el);
    });
  }

  const altimeter = doc.querySelector(".ld-altimeter");
  const altM = altimeter && altimeter.querySelector(".ld-alt-m");
  const altP = altimeter && altimeter.querySelector(".ld-alt-p");
  const SUMMIT_M = 312;
  let topped = false;
  let onTopOut = () => undefined;
  let altTimer = 0;
  // Shown while the page scrolls, then out of the way of the words.
  function updateAltimeter(scrolled) {
    if (!altimeter) return;
    const max = Math.max(1, doc.documentElement.scrollHeight - window.innerHeight);
    const y = window.scrollY;
    const meters = Math.round((clamp(y / max, 0, 1)) * SUMMIT_M);
    altimeter.hidden = false;
    clearTimeout(altTimer);
    if (scrolled && y > window.innerHeight * 0.6) {
      altimeter.classList.add("is-on");
      altTimer = setTimeout(() => altimeter.classList.remove("is-on"), y >= max - 4 ? 3000 : 1500);
    } else altimeter.classList.remove("is-on");
    altM.textContent = `${meters} m`;
    let name = "";
    altimeter.classList.toggle("is-top", y >= max - 4);
    if (y >= max - 4) {
      name = "Summit! You topped out the page";
      if (!topped) {
        topped = true;
        onTopOut();
      }
    }
    altP.textContent = name;
  }
  let altQueued = false;
  window.addEventListener(
    "scroll",
    () => {
      if (altQueued) return;
      altQueued = true;
      requestAnimationFrame(() => {
        altQueued = false;
        updateAltimeter(true);
      });
    },
    { passive: true },
  );

  // ── The game ───────────────────────────────────────────────────────────

  const stage = doc.querySelector(".ld-stage");
  const panel = doc.querySelector(".ld-panel");
  if (!stage || !panel || !stage.dataset.scene) {
    updateAltimeter();
    return;
  }
  const scene = JSON.parse(stage.dataset.scene);
  const NAME = scene.name;
  // Stance 0 stands on the mat with both hands on hold 1; stance n (1…) has its lead hand on hold
  // n + 1; the last, TOP, is at the anchor. Past TOP, the kid is being lowered.
  const stances = scene.stances;
  const HOLDS = scene.holds.length;
  const TOP = stances.length - 1;
  const svg = stage.querySelector("svg");
  const $ = (sel, root = doc) => root.querySelector(sel);
  const $$ = (sel, root = doc) => Array.from(root.querySelectorAll(sel));

  // The bodies (keep in step with web/art/pose.ts).
  const KID = { shoulders: [{ x: -11, y: -32 }, { x: 11, y: -32 }], hips: [{ x: -6, y: 1 }, { x: 6, y: 1 }], upper: 16, fore: 16, thigh: 19, shin: 18 };
  const ADULT = { shoulders: [{ x: -13, y: -91 }, { x: 13, y: -91 }], upper: 24, fore: 23 };
  const ADULT_REST = { guide: { x: 9, y: -80 }, brake: { x: 23, y: -47 } };

  function reach(root, target, a, b, side) {
    const dx = target.x - root.x;
    const dy = target.y - root.y;
    const d = clamp(Math.hypot(dx, dy), Math.abs(a - b) + 0.01, a + b - 0.01);
    const base = Math.atan2(dy, dx);
    const bend = Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));
    const one = { x: root.x + a * Math.cos(base + bend), y: root.y + a * Math.sin(base + bend) };
    const two = { x: root.x + a * Math.cos(base - bend), y: root.y + a * Math.sin(base - bend) };
    const joint = (one.x - two.x) * side >= 0 ? one : two;
    return { root, joint, end: { x: root.x + d * Math.cos(base), y: root.y + d * Math.sin(base) } };
  }
  const turn = (p, deg) => {
    const r = (deg * Math.PI) / 180;
    return { x: p.x * Math.cos(r) - p.y * Math.sin(r), y: p.x * Math.sin(r) + p.y * Math.cos(r) };
  };
  const limbD = (l) => `M${f(l.root.x)} ${f(l.root.y)}L${f(l.joint.x)} ${f(l.joint.y)}L${f(l.end.x)} ${f(l.end.y)}`;

  const kidEl = $("#ld-kid", svg);
  const kidUpper = $(".kid-upper", kidEl);
  const limbOf = (root, name) => {
    const g = $(`[data-limb="${name}"]`, root);
    const paths = $$("path", g);
    return { out: paths[0], col: paths[1], sleeve: g.querySelector(".kid-sleeve"), end: g.querySelector("circle, ellipse") };
  };
  const kidArms = [limbOf(kidEl, "arm-l"), limbOf(kidEl, "arm-r")];
  const kidLegs = [limbOf(kidEl, "leg-l"), limbOf(kidEl, "leg-r")];
  const adultEl = $("#ld-belayer", svg);
  const adultArms = { guide: limbOf(adultEl, "guide"), brake: limbOf(adultEl, "brake") };
  const dogEl = $("#ld-dog", svg);
  const liveRope = $$('[data-rope="live"]', svg);
  const brakeRope = $$('[data-rope="brake"]', svg);
  const draws = scene.draws.map((d, i) => ({ ...d, el: $(`.qd[data-draw="${i}"]`, svg), clipped: i === 0 }));
  const routeHolds = $$(".route-hold", svg);
  const legendItems = $$(".ld-legend li");
  const puffs = $(".ld-puffs", svg);
  const bell = $(".anchor-bell", svg);
  const bubbles = { kid: $(".ld-bubble-kid", stage), adult: $(".ld-bubble-adult", stage) };
  const holdCard = $(".ld-holdcard", stage);
  const canvas = $(".ld-confetti", stage);
  const grip = $("[data-grip]", svg);
  const live = $("[data-live]");
  const buttons = Object.fromEntries($$("[data-act]").map((b) => [b.dataset.act, b]));
  const stats = Object.fromEntries($$("[data-stat]", panel).map((s) => [s.dataset.stat, s]));
  const logbook = $(".ld-logbook");
  const toasts = $(".bl-toasts");
  const gameSection = $(".ld-game");

  const copy = (s) => ({ at: { ...s.at }, hands: s.hands.map((h) => ({ ...h })), feet: s.feet.map((p) => ({ ...p })), tilt: s.tilt || 0 });
  const body = copy(stances[0]);
  const hands = { guide: { ...ADULT_REST.guide }, brake: { ...ADULT_REST.brake } };
  let yank = 0;
  let yankTarget = 0;
  let sag = 6;
  let anchorClipped = false;

  // ── Drawing ──

  function setLimb(limb, l, arm, side) {
    const d = limbD(l);
    limb.out.setAttribute("d", d);
    limb.col.setAttribute("d", d);
    if (arm) {
      if (limb.sleeve) {
        const mid = lerpP(l.root, l.joint, 0.5);
        limb.sleeve.setAttribute("d", `M${f(l.root.x)} ${f(l.root.y)}L${f(mid.x)} ${f(mid.y)}`);
      }
      limb.end.setAttribute("cx", f(l.end.x));
      limb.end.setAttribute("cy", f(l.end.y));
    } else {
      limb.end.setAttribute("transform", `translate(${f(l.end.x)} ${f(l.end.y)}) rotate(${side * 12}) translate(${side * 2} 0)`);
    }
  }

  function drawKid() {
    const { at, tilt } = body;
    kidEl.setAttribute("transform", `translate(${f(at.x)} ${f(at.y)})`);
    kidUpper.setAttribute("transform", `rotate(${f(tilt)})`);
    for (const i of [0, 1]) {
      const side = i === 0 ? -1 : 1;
      const local = (p) => ({ x: p.x - at.x, y: p.y - at.y });
      setLimb(kidArms[i], reach(turn(KID.shoulders[i], tilt), local(body.hands[i]), KID.upper, KID.fore, side), true, side);
      setLimb(kidLegs[i], reach(KID.hips[i], local(body.feet[i]), KID.thigh, KID.shin, side), false, side);
    }
  }

  const belayerAt = scene.belayer.at;
  const belayerScale = scene.belayer.scale;
  const adultWorld = (p) => ({ x: belayerAt.x + p.x * belayerScale, y: belayerAt.y - yank + p.y * belayerScale });
  const device = () => adultWorld({ x: 17, y: -52 });

  function drawAdult() {
    adultEl.setAttribute("transform", `translate(${f(belayerAt.x)} ${f(belayerAt.y - yank)}) scale(${belayerScale})`);
    setLimb(adultArms.guide, reach(ADULT.shoulders[0], hands.guide, ADULT.upper, ADULT.fore, -1), true, -1);
    setLimb(adultArms.brake, reach(ADULT.shoulders[1], hands.brake, ADULT.upper, ADULT.fore, 1), true, 1);
  }

  function drawRope() {
    const dev = device();
    const points = [dev];
    for (const d of draws) if (d.clipped) points.push(d.clip);
    if (anchorClipped) points.push({ x: scene.anchor.x, y: scene.anchor.y + 5 });
    points.push(body.at);
    const a = points[0];
    const b = points[1];
    const depth = Math.sqrt(Math.max(0, (3 * dist(a, b) * sag) / 8));
    let d = `M${f(a.x)} ${f(a.y)}Q${f((a.x + b.x) / 2)} ${f((a.y + b.y) / 2 + 2 * depth)} ${f(b.x)} ${f(b.y)}`;
    for (let i = 2; i < points.length; i++) d += `L${f(points[i].x)} ${f(points[i].y)}`;
    for (const p of liveRope) p.setAttribute("d", d);
    const hand = adultWorld(hands.brake);
    const pile = scene.pile;
    const bd = `M${f(dev.x)} ${f(dev.y)}L${f(hand.x)} ${f(hand.y)}Q${f(hand.x - 6)} ${f(pile.y - 4)} ${f(pile.x + 12)} ${f(pile.y - 6)}`;
    for (const p of brakeRope) p.setAttribute("d", bd);
  }

  function render() {
    drawKid();
    drawAdult();
    drawRope();
    if (bubbles.kid.classList.contains("is-on")) placeBubble("kid");
  }

  // ── Animation: tweens, a little physics, one loop ──

  const tweens = new Set();
  let fall = null;
  let raf = 0;
  let lastFrame = 0;

  function animate(ms, update, ease = (t) => t) {
    return new Promise((resolve) => {
      if (still || ms <= 0) {
        update(1);
        kick();
        resolve();
        return;
      }
      tweens.add({ start: performance.now(), ms, update, ease, resolve });
      kick();
    });
  }

  function kick() {
    if (!raf) raf = requestAnimationFrame(loop);
  }

  function loop(now) {
    raf = 0;
    const dt = Math.min(0.033, lastFrame ? (now - lastFrame) / 1000 : 0.016);
    lastFrame = now;
    for (const tw of Array.from(tweens)) {
      const t = clamp01((now - tw.start) / tw.ms);
      tw.update(tw.ease(t));
      if (t >= 1) {
        tweens.delete(tw);
        tw.resolve();
      }
    }
    if (fall) stepFall(dt);
    yank += (yankTarget - yank) * Math.min(1, dt * 14);
    if (!fall) yankTarget *= Math.max(0, 1 - dt * 6);
    render();
    if (tweens.size || fall || Math.abs(yank) > 0.1 || Math.abs(yankTarget) > 0.1) kick();
    else {
      lastFrame = 0;
      yank = 0;
    }
  }

  // ── Words: bubbles, the live region, the hold card, toasts ──

  const bubbleTimers = { kid: 0, adult: 0 };
  let bubbleAt = { kid: null, adult: null };

  function headOf(who) {
    // Just above the head, leaving room for the bubble's tail.
    if (who === "dog") return { x: 346, y: 410 };
    if (who === "adult") return adultWorld({ x: 0, y: -150 });
    const head = turn({ x: 0, y: -53 }, body.tilt);
    return { x: body.at.x + head.x, y: body.at.y + head.y - 30 };
  }

  // Where the 400 × 500 scene sits in the stage: the whole wall, or on a narrow screen before
  // the climb, its bottom part (the scene's preserveAspectRatio is "xMidYMax slice").
  function sceneBox(w, h) {
    const scale = Math.max(w / 400, h / 500);
    return { scale, dx: (w - 400 * scale) / 2, dy: h - 500 * scale };
  }

  function placeBubble(key) {
    const el = bubbles[key];
    const p = headOf(bubbleAt[key] || key);
    const w = Math.max(1, stage.clientWidth);
    const h = Math.max(1, stage.clientHeight);
    const box = sceneBox(w, h);
    const width = (el.offsetWidth / w) * 100;
    const x = clamp(((box.dx + p.x * box.scale) / w) * 100, width / 2 + 2, 98 - width / 2);
    el.style.left = `${x}%`;
    el.style.top = `${clamp(((box.dy + p.y * box.scale) / h) * 100, 12, 96)}%`;
  }

  function say(who, text, ms = 1700, opts = {}) {
    const key = who === "kid" ? "kid" : "adult";
    const el = bubbles[key];
    bubbleAt[key] = who;
    el.textContent = text;
    el.classList.toggle("is-wide", text.length > 22);
    el.classList.toggle("is-shout", !!opts.shout);
    placeBubble(key);
    el.classList.add("is-on");
    clearTimeout(bubbleTimers[key]);
    bubbleTimers[key] = setTimeout(() => el.classList.remove("is-on"), still ? ms + 600 : ms);
  }

  let liveTimer = 0;
  function announce(text) {
    clearTimeout(liveTimer);
    live.textContent = "";
    liveTimer = setTimeout(() => (live.textContent = text), 60);
  }

  let cardTimer = 0;
  function showHold(index) {
    const hold = scene.holds[index - 1];
    const info = index > HOLDS ? scene.summit : hold;
    const at = index > HOLDS ? scene.anchor : hold;
    holdCard.replaceChildren();
    const title = doc.createElement("b");
    title.textContent = index > HOLDS ? `The anchor · ${info.title}` : `Hold ${index} · ${info.title}`;
    const text = doc.createElement("span");
    text.textContent = info.text;
    holdCard.append(title, text);
    const routeHold = routeHolds[0] && routeHolds[0].querySelector(".hold");
    const tape = routeHold ? getComputedStyle(routeHold).getPropertyValue("--hold") : "";
    if (tape) holdCard.style.setProperty("--card-tape", tape.trim());
    // Out of the kid's way: at the top of the wall while they're low; once they're high, above
    // the mat on the dog's side, clear of the grown-up.
    const low = Math.min(body.at.y, at.y + 58) > 265;
    holdCard.style.top = low ? "3%" : "auto";
    holdCard.style.bottom = low ? "auto" : "9%";
    holdCard.style.left = low ? "0" : "auto";
    holdCard.style.right = low ? "0" : "3%";
    holdCard.classList.add("is-on");
    clearTimeout(cardTimer);
    cardTimer = setTimeout(() => holdCard.classList.remove("is-on"), 3200);
  }

  const medal =
    '<svg class="ld-toast-medal" viewBox="0 0 34 34" aria-hidden="true"><path d="M9 2h7l-3 11H6zM18 2h7l3 11h-7z"/><circle cx="17" cy="21" r="11"/><circle cx="17" cy="21" r="5"/></svg>';
  function leave(el) {
    if (el.classList.contains("is-leaving")) return;
    el.classList.add("is-leaving");
    setTimeout(() => el.remove(), still ? 0 : 260);
  }
  function toast(title, text) {
    if (!toasts) return;
    const el = doc.createElement("div");
    el.className = "bl-toast";
    el.innerHTML = medal;
    // Where it was earned: half a screen's scroll from there, it goes.
    el.dataset.y = String(Math.round(window.scrollY));
    const words = doc.createElement("span");
    const strong = doc.createElement("strong");
    strong.textContent = title;
    words.append(strong, doc.createTextNode(text));
    el.append(words);
    toasts.append(el);
    while (toasts.children.length > 3) toasts.firstElementChild.remove();
    setTimeout(() => leave(el), 3400);
  }
  // A toast stays with the part of the page it's about: the summit's went back up with a quick
  // scroll to the top and sat over the hero's words.
  if (toasts) {
    window.addEventListener(
      "scroll",
      () => {
        for (const el of Array.from(toasts.children)) {
          if (Math.abs(window.scrollY - Number(el.dataset.y)) > window.innerHeight / 2) leave(el);
        }
      },
      { passive: true },
    );
  }

  // ── Score, ticks ──

  let score = 0;
  let best = 0;
  let falls = 0;
  let fallsThisClimb = 0;
  let chalks = 0;
  let dynoed = false;
  const got = new Set();
  const TICK_WORDS = {};
  $$("[data-tick]", logbook || doc).forEach((li) => (TICK_WORDS[li.dataset.tick] = li.querySelector("b").textContent));

  function bump(name, value) {
    const el = stats[name];
    if (!el) return;
    el.textContent = String(value);
    const chip = el.parentElement;
    chip.classList.remove("is-bump");
    void chip.offsetWidth;
    chip.classList.add("is-bump");
  }

  function addScore(n) {
    score = Math.max(0, score + n);
    best = Math.max(best, score);
    bump("score", score);
    bump("best", best);
  }

  function tick(id) {
    if (got.has(id) || !TICK_WORDS[id]) return;
    got.add(id);
    const li = logbook && logbook.querySelector(`[data-tick="${id}"]`);
    if (li) {
      li.classList.add("is-got");
      const state = li.querySelector(".ld-tick-state");
      if (state) state.textContent = " Got it!";
    }
    if (stats.ticks) stats.ticks.textContent = String(got.size);
    toast(TICK_WORDS[id], "New tick in your logbook");
    announce(`New tick in your logbook: ${TICK_WORDS[id]}.`);
    sound("tick");
  }

  onTopOut = () => tick("summit-selfie");

  // ── Sound: off unless asked for ──

  let soundOn = false;
  let audio = null;
  function tone(freq, ms, { type = "sine", gain = 0.06, to = freq, delay = 0 } = {}) {
    if (!audio) return;
    const t0 = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const amp = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + ms / 1000);
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + ms / 1000);
    osc.connect(amp).connect(audio.destination);
    osc.start(t0);
    osc.stop(t0 + ms / 1000 + 0.05);
  }
  function noise(ms, { gain = 0.05, freq = 1200 } = {}) {
    if (!audio) return;
    const length = Math.floor((audio.sampleRate * ms) / 1000);
    const buffer = audio.createBuffer(1, length, audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const src = audio.createBufferSource();
    const filter = audio.createBiquadFilter();
    const amp = audio.createGain();
    src.buffer = buffer;
    filter.type = "lowpass";
    filter.frequency.value = freq;
    amp.gain.value = gain;
    src.connect(filter).connect(amp).connect(audio.destination);
    src.start();
  }
  function sound(kind) {
    if (!soundOn || !audio) return;
    switch (kind) {
      case "move":
        tone(440, 120, { to: 660 });
        break;
      case "clip":
        tone(1400, 40, { type: "square", gain: 0.03 });
        tone(1100, 40, { type: "square", gain: 0.03, delay: 0.07 });
        break;
      case "fall":
        noise(380, { gain: 0.08, freq: 900 });
        break;
      case "boing":
        tone(320, 520, { type: "triangle", to: 110, gain: 0.08 });
        break;
      case "bell":
        tone(1320, 1300, { gain: 0.05, to: 1310 });
        tone(1980, 900, { gain: 0.025, to: 1975 });
        break;
      case "tick":
        tone(523, 110, { gain: 0.05 });
        tone(659, 110, { gain: 0.05, delay: 0.1 });
        tone(784, 220, { gain: 0.05, delay: 0.2 });
        break;
      case "chalk":
        noise(140, { gain: 0.05, freq: 2400 });
        break;
      case "woof":
        tone(260, 120, { type: "sawtooth", to: 170, gain: 0.04 });
        tone(240, 140, { type: "sawtooth", to: 160, gain: 0.04, delay: 0.18 });
        break;
      default:
        tone(600, 80);
    }
  }

  // ── Chalk dust ──

  function puff(at, count = 7) {
    if (still || !puffs) return;
    for (let i = 0; i < count; i++) {
      const c = doc.createElementNS("http://www.w3.org/2000/svg", "circle");
      const from = { x: at.x + rand(-4, 4), y: at.y + rand(-4, 4) };
      const to = { x: from.x + rand(-22, 22), y: from.y + rand(-26, 4) };
      const r = rand(2.5, 5.5);
      c.setAttribute("r", f(r));
      puffs.append(c);
      const start = performance.now();
      const life = rand(550, 900);
      const stepPuff = (now) => {
        const t = clamp01((now - start) / life);
        const p = lerpP(from, to, easeOut(t));
        c.setAttribute("cx", f(p.x));
        c.setAttribute("cy", f(p.y));
        c.setAttribute("r", f(r * (1 + t * 1.6)));
        c.setAttribute("opacity", f(0.85 * (1 - t)));
        if (t < 1) requestAnimationFrame(stepPuff);
        else c.remove();
      };
      requestAnimationFrame(stepPuff);
    }
  }

  function confetti(at) {
    if (still || !canvas || !canvas.getContext) return;
    const box = stage.getBoundingClientRect();
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(box.width * ratio);
    canvas.height = Math.round(box.height * ratio);
    const ctx = canvas.getContext("2d");
    const scale = (box.width / 400) * ratio;
    const colors = ["#ffffff", "#ffffff", "#ffd166", "#ff5d9e", "#22b8a6", "#8b6cf0", "#ff8a3d"];
    const bits = Array.from({ length: 110 }, () => ({
      x: at.x,
      y: at.y,
      vx: rand(-170, 170),
      vy: rand(-330, -60),
      r: rand(1.6, 4.2),
      spin: rand(0, Math.PI),
      color: pick(colors),
      square: Math.random() < 0.4,
    }));
    const start = performance.now();
    let prev = start;
    const draw = (now) => {
      const dt = Math.min(0.033, (now - prev) / 1000);
      prev = now;
      const t = (now - start) / 2400;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const b of bits) {
        b.vy += 420 * dt;
        b.vx *= 1 - 0.9 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.spin += dt * 6;
        ctx.globalAlpha = Math.max(0, 1 - t);
        ctx.fillStyle = b.color;
        ctx.beginPath();
        if (b.square) {
          ctx.save();
          ctx.translate(b.x * scale, b.y * scale);
          ctx.rotate(b.spin);
          ctx.fillRect(-b.r * scale, -b.r * 0.6 * scale, b.r * 2 * scale, b.r * 1.2 * scale);
          ctx.restore();
        } else {
          ctx.arc(b.x * scale, b.y * scale, b.r * scale, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (t < 1) requestAnimationFrame(draw);
      else ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
    requestAnimationFrame(draw);
  }

  // ── Moves ──

  const snapshot = () => copy(body);

  function setMood(mood) {
    kidEl.classList.toggle("is-scared", mood === "scared");
    kidEl.classList.toggle("is-proud", mood === "proud");
  }

  async function climbTo(index, ms = 820) {
    const from = snapshot();
    const to = stances[index];
    const sagFrom = sag;
    const moving = [0, 1].filter((i) => dist(from.hands[i], to.hands[i]) > 1).sort((a, b) => to.hands[a].y - to.hands[b].y);
    const lead = moving[0] === undefined ? 1 : moving[0];
    sound("move");
    await animate(ms, (t) => {
      body.at = lerpP(from.at, to.at, easeOutBack(seg(t, 0.12, 1)));
      for (const i of [0, 1]) {
        const order = moving.indexOf(i);
        const span = order === 0 ? [0, 0.5] : [0.42, 0.92];
        body.hands[i] = order < 0 ? { ...to.hands[i] } : arc(from.hands[i], to.hands[i], easeInOut(seg(t, span[0], span[1])), 14);
      }
      body.feet[0] = arc(from.feet[0], to.feet[0], easeInOut(seg(t, 0.3, 0.72)), 10);
      body.feet[1] = arc(from.feet[1], to.feet[1], easeInOut(seg(t, 0.52, 0.95)), 10);
      body.tilt = lerp(from.tilt, 0, t) + Math.sin(Math.PI * t) * (lead === 1 ? 9 : -9);
      sag = lerp(sagFrom, 6, t);
    });
  }

  async function settleTo(target, ms) {
    const from = snapshot();
    await animate(ms, (t) => {
      const e = easeInOut(t);
      body.at = lerpP(from.at, target.at, e);
      for (const i of [0, 1]) {
        body.hands[i] = arc(from.hands[i], target.hands[i], easeInOut(seg(t, i * 0.2, 0.6 + i * 0.3)), 10);
        body.feet[i] = arc(from.feet[i], target.feet[i], easeInOut(seg(t, 0.2 + i * 0.2, 0.7 + i * 0.2)), 8);
      }
      body.tilt = lerp(from.tilt, target.tilt || 0, e);
    });
  }

  /** Hanging on the rope: hands on the rope above the knot, feet out. */
  const hangingAt = (at) => ({ at, hands: [{ x: at.x - 4, y: at.y - 30 }, { x: at.x + 3, y: at.y - 34 }], feet: [{ x: at.x - 9, y: at.y + 36 }, { x: at.x + 10, y: at.y + 33 }], tilt: 0 });

  async function belayerMove(kind) {
    const from = { guide: { ...hands.guide }, brake: { ...hands.brake } };
    const pose =
      kind === "feed"
        ? { guide: { x: 22, y: -104 }, brake: { x: 19, y: -60 } }
        : kind === "take"
          ? { guide: { x: 13, y: -68 }, brake: { x: 27, y: -34 } }
          : { guide: { x: 6, y: -100 }, brake: { x: 24, y: -40 } };
    await animate(380, (t) => {
      const k = Math.sin(Math.PI * t);
      hands.guide = lerpP(from.guide, lerpP(ADULT_REST.guide, pose.guide, k), Math.min(1, t * 3));
      hands.brake = lerpP(from.brake, lerpP(ADULT_REST.brake, pose.brake, k), Math.min(1, t * 3));
    });
    hands.guide = { ...ADULT_REST.guide };
    hands.brake = { ...ADULT_REST.brake };
  }

  function highestClip() {
    if (anchorClipped) return { x: scene.anchor.x, y: scene.anchor.y + 5 };
    let top = null;
    for (const d of draws) if (d.clipped && (!top || d.clip.y < top.y)) top = d.clip;
    return top;
  }

  function stepFall(dt) {
    const F = fall;
    const sub = 4;
    const h = dt / sub;
    for (let s = 0; s < sub; s++) {
      F.v.y += 1500 * h;
      const dx = F.p.x - F.top.x;
      const dy = F.p.y - F.top.y;
      const d = Math.hypot(dx, dy) || 1;
      const L = F.length + yank * 0.6;
      let tension = 0;
      if (d > L) {
        const ux = dx / d;
        const uy = dy / d;
        const vr = F.v.x * ux + F.v.y * uy;
        tension = 160 * (d - L) + Math.max(0, vr) * 10;
        F.v.x -= tension * ux * h;
        F.v.y -= tension * uy * h;
      }
      F.v.x *= 1 - 1.2 * h;
      F.v.y *= 1 - 0.25 * h;
      F.p.x += F.v.x * h;
      F.p.y += F.v.y * h;
      if (F.p.y > scene.floor - 40) {
        F.p.y = scene.floor - 40;
        F.v.y *= -0.3;
        F.v.x *= 0.7;
      }
      F.p.x = clamp(F.p.x, 30, 370);
      yankTarget = clamp(tension * 0.006, 0, 24);
    }
    F.t += dt;
    const flail = Math.sin(F.t * 22) * 7;
    const settling = F.t > 0.9;
    const hang = hangingAt(F.p);
    const wild = {
      hands: [{ x: F.p.x - 16 + flail, y: F.p.y - 58 }, { x: F.p.x + 16 - flail, y: F.p.y - 60 }],
      feet: [{ x: F.p.x - 12 - flail, y: F.p.y + 34 }, { x: F.p.x + 12 + flail, y: F.p.y + 30 }],
    };
    const k = settling ? clamp01((F.t - 0.9) / 0.5) : 0;
    body.at = { ...F.p };
    body.hands = [0, 1].map((i) => lerpP(wild.hands[i], hang.hands[i], k));
    body.feet = [0, 1].map((i) => lerpP(wild.feet[i], hang.feet[i], k));
    body.tilt = clamp(F.v.x * 0.06, -24, 24) * (1 - k);
    sag = Math.max(1, sag - dt * 160);
    const speed = Math.hypot(F.v.x, F.v.y);
    F.calm = speed < 14 ? F.calm + dt : 0;
    if (!F.boinged && F.t > 0.15 && yankTarget > 6) {
      F.boinged = true;
      sound("boing");
    }
    if ((F.calm > 0.5 && F.t > 1.2) || F.t > 3.4) {
      fall = null;
      yankTarget = 0;
      F.done();
    }
  }

  function takeFall(extraSlack) {
    const top = highestClip();
    return new Promise((resolve) => {
      setMood("scared");
      sound("fall");
      const length = Math.max(24, dist(top, body.at) + extraSlack + 8);
      if (still) {
        const lowest = Math.min(top.y + length, scene.floor - 40);
        Object.assign(body, hangingAt({ x: top.x, y: lowest }));
        sag = 6;
        kick();
        resolve();
        return;
      }
      sag = Math.max(sag, 6 + extraSlack);
      fall = { top, p: { ...body.at }, v: { x: rand(-50, 50), y: -60 }, length, t: 0, calm: 0, boinged: false, done: resolve };
      kick();
    });
  }

  // ── The climb ──

  const LINES = {
    earn: ["Watch me!", "These crimps are crimpy.", "Is this a jug? This is a jug!", "Don't look at my footwork.", "Okay okay okay.", "Breathing. I'm breathing.", "Send it!", "Who put this hold here?"],
    nag: ["Slack, please!", "Slaaack!", "Any day now!", "Hello? Belayer?", "My arms are noodles!", "Slack! (please)"],
    fell: ["That's what belays are for.", "Totally meant to do that.", "Falling is part of climbing!", "Again! Again!", "Best. Whipper. Ever."],
    cheer: ["Allez!", "You've got this!", "Nice clip!", "Looking strong!", "Trust your feet!", "Breathe!"],
    tight: ["Hey! Too tight!", "I can't move up!", "Less rope tug, more slack!"],
    chalk: ["Chalk is 90% of climbing.", "One more coat.", "Extra chalky.", "Chalk tax paid.", "For grip. And drama."],
    tap: ["Hi!", "Can't talk, climbing.", "Are you watching?", "I'm basically a spider.", "Snack after this?"],
    adult: ["I've got you.", "Harness? Knot? Helmet? Good.", "Watching you!", "Rope's on. Go!"],
  };

  let state = "idle";
  let at = 0;
  let callType = "";
  let callTime = 0;
  let earnTimer = 0;
  let nagTimer = 0;
  let lastCall = "";
  let visible = true;
  let pendingCall = false;

  function setButtons(mode) {
    buttons.start.hidden = mode !== "idle";
    buttons.slack.hidden = mode !== "play";
    buttons.take.hidden = mode !== "play";
    buttons.again.hidden = mode !== "done";
    stage.classList.toggle("is-playing", mode === "play");
  }

  // The climb needs the whole wall: on a narrow screen it opens out from its bottom, and stays
  // open. Then the page moves, if it must, so the wall and the rope's buttons are both in view.
  function openWall() {
    if (stage.classList.contains("is-open")) return;
    stage.classList.add("is-open");
    const top = stage.getBoundingClientRect().top;
    const bottom = $(".ld-moves", panel).getBoundingClientRect().bottom;
    const room = window.innerHeight - 12;
    let by = 0;
    if (bottom - top > room - 12 || bottom > room) by = bottom - room;
    else if (top < 12) by = top - 12;
    if (Math.abs(by) > 1) window.scrollBy({ top: by, behavior: still ? "auto" : "smooth" });
  }

  function markHold(index) {
    routeHolds.forEach((g, i) => {
      g.classList.toggle("is-ticked", i < index);
      g.classList.toggle("is-next", i === index && state !== "idle" && state !== "done");
    });
    legendItems.forEach((li, i) => li.classList.toggle("is-ticked", i < index));
  }

  function urgent(which) {
    buttons.slack.classList.toggle("is-urgent", which === "slack");
    buttons.take.classList.toggle("is-urgent", which === "take");
  }

  function scheduleCall() {
    clearTimeout(earnTimer);
    state = "earn";
    urgent("");
    const ms = rand(900, 2600);
    earnTimer = setTimeout(() => {
      if (!visible) {
        pendingCall = true;
        return;
      }
      makeCall();
    }, ms);
    if (Math.random() < 0.4 && at > 0) setTimeout(() => state === "earn" && say("kid", pick(LINES.earn), 1400), ms * 0.35);
  }

  function makeCall() {
    pendingCall = false;
    if (state !== "earn") return;
    const take = at > 0 && at < TOP && lastCall !== "take" && Math.random() < 0.22;
    callType = at > TOP ? "take" : take ? "take" : "slack";
    lastCall = callType;
    state = "call";
    callTime = performance.now();
    const word = callType === "slack" ? "Slack!" : "Take!";
    say("kid", word, 2200, { shout: true });
    announce(`${NAME} calls: ${word}`);
    urgent(callType);
    clearInterval(nagTimer);
    nagTimer = setInterval(() => {
      if (state === "call" && visible) say("kid", callType === "slack" ? pick(LINES.nag) : "Take! Take!", 1800, { shout: true });
    }, 4800);
  }

  async function start() {
    if (state !== "idle") return;
    state = "busy";
    setButtons("play");
    openWall();
    buttons.slack.focus({ preventScroll: true });
    score = 0;
    fallsThisClimb = 0;
    bump("score", 0);
    announce(`On belay? Belay on! Climbing! Climb on! ${NAME} is climbing. Give slack when ${NAME} calls “Slack!”, and take when ${NAME} calls “Take!”.`);
    say("kid", "On belay?", 900);
    await wait(900);
    say("adult", "Belay on!", 900);
    await wait(900);
    say("kid", "Climbing!", 900);
    await wait(900);
    say("adult", "Climb on!", 900);
    await wait(700);
    at = 0;
    markHold(1);
    showHold(1);
    scheduleCall();
  }

  async function giveSlack() {
    if (state === "earn" && at === 0) {
      // Still on the mat, so there's nothing to fall from: the slack just piles up.
      sag = Math.min(sag + 16, 40);
      kick();
      say("kid", "I'm still on the ground!", 1400, { shout: true });
      announce(`${NAME} hasn't left the ground yet. Give slack when ${NAME} calls for it.`);
      tick("gumby");
      return;
    }
    if (state === "earn" || (state === "call" && callType === "take")) {
      clearTimeout(earnTimer);
      clearInterval(nagTimer);
      const wasTake = state === "call";
      state = "busy";
      urgent("");
      belayerMove("feed");
      sag += 38;
      kick();
      falls += 1;
      fallsThisClimb += 1;
      bump("falls", falls);
      addScore(-50);
      say("kid", wasTake ? "I said TAKE!" : "Whoa, slack?!", 900, { shout: true });
      announce(wasTake ? `${NAME} wanted you to take, but got slack, and falls. The rope catches them.` : `Too much slack, too soon. ${NAME} falls, and the rope catches them.`);
      await wait(350);
      await takeFall(38);
      sag = 6;
      setMood("");
      say("kid", fallsThisClimb === 1 ? "That's what belays are for." : pick(LINES.fell), 2200);
      say("adult", "Got you!", 1200);
      tick("gumby");
      if (fallsThisClimb >= 3) tick("zipper");
      await wait(1300);
      say("kid", "Climbing!", 900);
      await settleTo(stances[Math.min(at, stances.length - 1)], 1100);
      scheduleCall();
      return;
    }
    if (state !== "call" || callType !== "slack") return;
    clearInterval(nagTimer);
    const reaction = performance.now() - callTime;
    state = "busy";
    urgent("");
    belayerMove("feed");
    addScore(100 + Math.max(0, Math.round(150 - reaction / 10)));
    if (reaction < 500) tick("lightning");
    if (Math.random() < 0.3) say("adult", pick(LINES.cheer), 1200);
    at += 1;
    await climbTo(at);
    // Each quickdraw hangs by a hold; the kid clips it from the next hold up, at chest height.
    const draw = draws.find((d) => d.at + 1 === at && !d.clipped);
    if (at < TOP) {
      const hold = scene.holds[at];
      markHold(at + 1);
      showHold(at + 1);
      announce(`${NAME} reaches hold ${at + 1} of ${HOLDS}: ${hold.title}. ${hold.text}`);
    }
    if (draw) await clip(draw);
    if (at >= TOP) {
      await topOut();
      return;
    }
    scheduleCall();
  }

  async function clip(draw) {
    const i = dist(body.hands[0], draw.clip) < dist(body.hands[1], draw.clip) ? 0 : 1;
    const hand = { ...body.hands[i] };
    say("kid", "Clipping!", 900);
    await animate(260, (t) => (body.hands[i] = lerpP(hand, { x: draw.clip.x, y: draw.clip.y }, easeOut(t))));
    draw.clipped = true;
    draw.el.classList.add("is-clipped");
    sound("clip");
    puff({ x: draw.clip.x, y: draw.clip.y }, 4);
    await animate(260, (t) => (body.hands[i] = lerpP({ x: draw.clip.x, y: draw.clip.y }, hand, easeInOut(t))));
  }

  async function take() {
    if (state === "call" && callType === "take") {
      clearInterval(nagTimer);
      state = "busy";
      urgent("");
      belayerMove("take");
      addScore(150);
      tick("brake-hand");
      if (at > TOP) {
        await lowerOff();
        return;
      }
      const top = highestClip();
      const rest = hangingAt({ x: lerp(body.at.x, top.x, 0.5), y: Math.min(body.at.y + 16, scene.floor - 40) });
      say("kid", "Thanks! Resting.", 1400);
      announce(`You took. ${NAME} sits back on the rope and rests.`);
      await settleTo(rest, 700);
      await wait(1300);
      say("kid", "Climbing!", 900);
      await settleTo(stances[at], 900);
      scheduleCall();
      return;
    }
    if (state === "call" || state === "earn") {
      belayerMove("take");
      addScore(-20);
      const from = snapshot();
      say("kid", pick(LINES.tight), 1400, { shout: true });
      announce(`Too tight! ${NAME} ${callType === "slack" && state === "call" ? "wanted slack" : "wasn't asking for anything"}.`);
      await animate(420, (t) => {
        const k = Math.sin(Math.PI * t);
        body.at = { x: from.at.x, y: from.at.y + k * 6 };
        body.tilt = from.tilt + k * 6;
      });
    }
  }

  async function topOut() {
    state = "busy";
    say("kid", "Clipping the anchor!", 1100);
    anchorClipped = true;
    sound("clip");
    kick();
    bell.classList.remove("is-ringing");
    void bell.getBoundingClientRect();
    bell.classList.add("is-ringing");
    sound("bell");
    setMood("proud");
    markHold(HOLDS + 1);
    showHold(HOLDS + 1);
    confetti({ x: scene.anchor.x, y: scene.anchor.y });
    addScore(500);
    const onsight = fallsThisClimb === 0 && !dynoed;
    if (onsight) addScore(300);
    tick("first-send");
    if (onsight) tick("onsight");
    announce(`${NAME} clips the anchor and rings the bell: ${scene.summit.title}. ${scene.summit.text} ${onsight ? "No falls: that's an onsight." : ""} Now take, to lower them.`);
    await wait(1300);
    state = "earn";
    at = TOP + 1;
    makeCall();
  }

  async function lowerOff() {
    say("kid", "Lower me!", 1200);
    announce(`${NAME} sits back, and you lower them to the ground.`);
    const from = snapshot();
    const ground = stances[0];
    const startAt = { ...from.at };
    const steps = 5;
    await animate(2600, (t) => {
      const e = easeInOut(t);
      const p = lerpP(startAt, ground.at, e);
      body.at = p;
      const walk = Math.sin(t * Math.PI * 2 * steps);
      if (t < 0.92) {
        body.hands = [{ x: p.x - 4, y: p.y - 30 }, { x: p.x + 3, y: p.y - 34 }];
        body.feet = [{ x: p.x - 14, y: p.y + 30 + walk * 6 }, { x: p.x + 13, y: p.y + 30 - walk * 6 }];
      } else {
        const k = (t - 0.92) / 0.08;
        body.hands = [0, 1].map((i) => lerpP({ x: p.x + (i ? 3 : -4), y: p.y - (i ? 34 : 30) }, ground.hands[i], k));
        body.feet = [0, 1].map((i) => lerpP({ x: p.x + (i ? 13 : -14), y: p.y + 30 }, ground.feet[i], k));
      }
      body.tilt = lerp(from.tilt, 0, e);
    });
    Object.assign(body, copy(ground));
    kick();
    say("kid", "Off belay!", 1200);
    await wait(1000);
    say("adult", "Belay off!", 1400);
    announce(`${NAME} is down. Off belay! Belay off! You scored ${score} points.`);
    await wait(800);
    state = "done";
    setButtons("done");
    buttons.again.focus({ preventScroll: true });
    setMood("proud");
  }

  async function again() {
    if (state !== "done") return;
    state = "busy";
    setMood("");
    draws.forEach((d, i) => {
      d.clipped = i === 0;
      d.el.classList.toggle("is-clipped", i === 0);
    });
    anchorClipped = false;
    dynoed = false;
    at = 0;
    fallsThisClimb = 0;
    score = 0;
    bump("score", 0);
    markHold(1);
    const helmets = ["red", "yellow", "blue", "purple", "green", "orange"];
    const shirts = ["teal", "pink", "sun", "sky", "grape", "lime"];
    for (const c of Array.from(kidEl.classList)) {
      if (c.startsWith("helmet-") || c.startsWith("shirt-")) kidEl.classList.remove(c);
    }
    kidEl.classList.add(`helmet-${pick(helmets)}`, `shirt-${pick(shirts)}`);
    Object.assign(body, copy(stances[0]));
    kick();
    setButtons("play");
    buttons.slack.focus({ preventScroll: true });
    say("kid", "Again! New helmet!", 1200);
    announce(`${NAME} ties in again, in a new helmet. Climbing!`);
    await wait(1200);
    scheduleCall();
  }

  async function chalk() {
    if (state === "busy" && fall) return;
    chalks += 1;
    if (chalks >= 10) tick("chalk-monster");
    sound("chalk");
    const i = 1;
    const from = { ...body.hands[i] };
    const bag = { x: body.at.x + 1, y: body.at.y + 4 };
    say("kid", chalks === 10 ? "CHALK MONSTER!" : pick(LINES.chalk), 1300);
    announce(chalks === 10 ? `${NAME} has chalked up ten times. Chalk Monster!` : `${NAME} chalks up.`);
    if (state === "busy") {
      puff(bag, 6);
      return;
    }
    await animate(240, (t) => (body.hands[i] = lerpP(from, bag, easeOut(t))));
    puff(bag, 9);
    await animate(300, (t) => (body.hands[i] = lerpP(bag, from, easeInOut(t))));
  }

  async function dyno() {
    if (fall) return;
    clearTimeout(earnTimer);
    clearInterval(nagTimer);
    state = "busy";
    dynoed = true;
    setButtons("play");
    tick("dyno");
    say("kid", "DYNOOOO!", 1200, { shout: true });
    announce(`${NAME} jumps for the top. A dyno!`);
    const from = snapshot();
    const to = stances[stances.length - 1];
    draws.forEach((d) => {
      d.clipped = true;
      d.el.classList.add("is-clipped");
    });
    await animate(1100, (t) => {
      const e = easeInOut(t);
      body.at = arc(from.at, to.at, e, 60);
      body.tilt = from.tilt + e * 360;
      for (const i of [0, 1]) {
        body.hands[i] = arc(from.hands[i], to.hands[i], e, 60);
        body.feet[i] = arc(from.feet[i], to.feet[i], e, 60);
      }
    });
    body.tilt = 0;
    at = TOP;
    markHold(HOLDS);
    await topOut();
  }

  function act(name) {
    if (name === "start") start();
    else if (name === "slack") giveSlack();
    else if (name === "take") take();
    else if (name === "again") again();
    else if (name === "chalk") chalk();
    else if (name === "sound") toggleSound();
    else if (name === "logbook") openLogbook();
    else if (name === "close") closeLogbook();
  }

  function toggleSound() {
    soundOn = !soundOn;
    buttons.sound.setAttribute("aria-pressed", String(soundOn));
    if (soundOn && !audio) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audio = new Ctx();
    }
    if (audio && audio.state === "suspended") audio.resume();
    if (soundOn) sound("tick");
  }

  function openLogbook() {
    if (!logbook || typeof logbook.showModal !== "function") return;
    logbook.showModal();
    requestAnimationFrame(() => requestAnimationFrame(() => logbook.classList.add("is-open")));
  }

  function closeLogbook() {
    if (!logbook || !logbook.open) return;
    logbook.classList.remove("is-open");
    setTimeout(() => logbook.close(), still ? 0 : 380);
  }

  if (logbook) {
    logbook.addEventListener("cancel", (e) => {
      e.preventDefault();
      closeLogbook();
    });
    logbook.addEventListener("click", (e) => {
      if (e.target !== logbook) return;
      const box = logbook.getBoundingClientRect();
      if (e.clientY < box.top || e.clientY > box.bottom || e.clientX < box.left || e.clientX > box.right) closeLogbook();
    });
  }

  // ── Input ──

  for (const [name, button] of Object.entries(buttons)) button.addEventListener("click", () => act(name));

  kidEl.addEventListener("click", () => {
    if (state === "idle" || state === "earn" || state === "done") say("kid", pick(LINES.tap), 1400);
  });
  adultEl.addEventListener("click", () => say("adult", pick(LINES.adult), 1500));
  dogEl.addEventListener("click", () => {
    say("dog", pick(["Woof!", "Woof woof!", "*wags*", "Woof (nice catch)."]), 1300);
    sound("woof");
    tick("good-dog");
  });

  const playing = () => state !== "idle" && state !== "done";
  doc.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const inGame = gameSection && gameSection.contains(doc.activeElement) && !(logbook && logbook.open);
    if (!inGame) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (playing() && (k === "ArrowUp" || k === "s" || k === "w")) {
      e.preventDefault();
      act("slack");
    } else if (playing() && (k === "ArrowDown" || k === "t")) {
      e.preventDefault();
      act("take");
    } else if (k === "c" && doc.activeElement.tagName !== "SUMMARY") {
      act("chalk");
    }
  });

  const KONAMI = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];
  let konami = 0;
  doc.addEventListener("keydown", (e) => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k === KONAMI[konami]) konami += 1;
    else konami = k === "ArrowUp" ? (konami === 2 ? 2 : 1) : 0;
    if (konami === KONAMI.length) {
      konami = 0;
      dyno();
    }
  });

  if (grip) {
    let dragFrom = null;
    const toScene = (e) => {
      const r = svg.getBoundingClientRect();
      const box = sceneBox(r.width, r.height);
      return { x: (e.clientX - r.left - box.dx) / box.scale, y: (e.clientY - r.top - box.dy) / box.scale };
    };
    grip.addEventListener("pointerdown", (e) => {
      if (!playing()) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      dragFrom = toScene(e);
    });
    grip.addEventListener("pointermove", (e) => {
      if (!dragFrom) return;
      const p = toScene(e);
      const dy = p.y - dragFrom.y;
      if (dy < -16) {
        dragFrom = p;
        act("slack");
      } else if (dy > 16) {
        dragFrom = p;
        act("take");
      }
    });
    const end = () => (dragFrom = null);
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", end);
  }

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(
      (entries) => {
        visible = entries.some((entry) => entry.isIntersecting);
        if (visible && pendingCall) makeCall();
      },
      { threshold: 0.25 },
    ).observe(stage);
  }

  // Ready: show the controls, draw the scene as the script sees it.
  panel.hidden = false;
  setButtons("idle");
  render();
  updateAltimeter();
  if (!still) setTimeout(() => state === "idle" && visible && say("kid", `Ready when you are!`, 1800), 1400);
})();
