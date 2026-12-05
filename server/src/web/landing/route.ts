/**
 * A new climbing route for every visit to the page about Belay: where the holds go, their
 * colour, which of Belay's features each one carries, and what the kid, their grown-up and the
 * crag dog look like. Plain data; landing/game.tsx draws it and static/landing.js climbs it.
 */
import { HAIRS, HELMETS, type KidLook, PANTS, SHIRTS, SKINS } from "../art/climber.js";
import { type AdultLook, HATS, TOPS } from "../art/belayer.js";
import { FURS, clipPoint } from "../art/gear.js";
import { type HoldShape, SHAPES, TAPES, type Tape } from "../art/holds.js";
import type { Point } from "../art/pose.js";

export const STAGE = { width: 400, height: 500, floor: 470 } as const;

/** Where the grown-up stands, and how big they're drawn. */
export const BELAYER_AT: Point = { x: 74, y: 470 };
export const BELAYER_SCALE = 1.05;
export const DOG_AT: Point = { x: 352, y: 470 };
export const PILE_AT: Point = { x: 36, y: 474 };

/** What a hold on the route stands for: a short name and one plain, true sentence. */
export interface Feature {
  title: string;
  text: string;
}

/** Always on the route, in a random order with some of the others. */
const ALWAYS: Feature[] = [
  { title: "New apps wait for you", text: "A new app stays paused until a parent says yes." },
  { title: "Emergency card", text: "Even during bedtime, your kid can open the card to call a parent or emergency services." },
  { title: "What your parent can see", text: "Your kid can open this screen to see the kinds of information their phone shares." },
];

const SOMETIMES: Feature[] = [
  { title: "Why I want it", text: "Your kid can say why they want an app, and you see it with the request." },
  { title: "Bedtime", text: "The phone keeps bedtime, even offline." },
  { title: "School time", text: "School hours and daily limits, kept on the phone." },
  { title: "Ask for more time", text: "When your kid asks for more time, you can grant another 15, 30 or 60 minutes." },
  { title: "I need help", text: "When your kid taps this button, their help request appears on your Requests page." },
  { title: "Stages", text: "More freedom, one stage at a time, when you say so." },
  { title: "Last connected", text: "Your dashboard shows when the phone last connected to Belay." },
  { title: "No ads", text: "Belay has no ads or advertising trackers." },
  { title: "AI optional", text: "Ask Claude about the phone, if you like. Everything works without it." },
  { title: "Open source", text: "Every line is there to read, under the Apache-2.0 license." },
];

/** The top of every route. */
export const SUMMIT: Feature = {
  title: "Off belay",
  text: "At this stage, bedtime and daily screen-time limits end. You decide when your kid is ready.",
};

export const KID_NAMES = ["Robin", "Sam", "Jordan", "Riley", "Alex", "Charlie", "Jamie", "Quinn"] as const;

export interface Stance {
  /** The harness tie-in. */
  at: Point;
  hands: [Point, Point];
  feet: [Point, Point];
}

export interface RouteHold {
  x: number;
  y: number;
  shape: HoldShape;
  turn: number;
  feature: Feature;
}

export interface Route {
  tape: Tape;
  holds: RouteHold[];
  /** Quickdraw bolts, and the hold (index) where the kid clips each. The first is clipped from the ground. */
  draws: { bolt: Point; clip: Point; at: number }[];
  anchor: Point;
  /** Where the kid stands at the start (0), on each hold (1…), and at the anchor (last). */
  stances: Stance[];
  footholds: { x: number; y: number; shape: HoldShape; turn: number }[];
  others: { x: number; y: number; shape: HoldShape; turn: number; tape: Tape; scale: number }[];
  volumes: { x: number; y: number; size: number; turn: number }[];
  kid: { name: string; look: KidLook };
  adult: AdultLook;
  fur: (typeof FURS)[number];
}

type Random = () => number;

const pick = <T>(list: readonly T[], random: Random): T => list[Math.floor(random() * list.length)] as T;

function shuffle<T>(list: readonly T[], random: Random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

const HOLDS = 8;
const TOP_HOLD_Y = 98;
const FIRST_HOLD_Y = 372;
/** The kid's harness hangs this far below the hold their lead hand is on. */
const HANG = 58;

const round = (n: number): number => Math.round(n * 10) / 10;
const pt = (x: number, y: number): Point => ({ x: round(x), y: round(y) });

export function newRoute(random: Random = Math.random): Route {
  const tape = pick(TAPES, random);
  const features = shuffle([...ALWAYS, ...shuffle(SOMETIMES, random).slice(0, HOLDS - ALWAYS.length)], random);
  const holds: RouteHold[] = [];
  for (let i = 0; i < HOLDS; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const x = 222 + side * (14 + random() * 16);
    const y = FIRST_HOLD_Y - ((FIRST_HOLD_Y - TOP_HOLD_Y) / (HOLDS - 1)) * i + (random() - 0.5) * 6;
    holds.push({ x: round(x), y: round(y), shape: i === 0 ? "jug" : pick(SHAPES, random), turn: Math.round((random() - 0.5) * 50), feature: features[i] as Feature });
  }
  const top = holds[HOLDS - 1] as RouteHold;
  const anchor = pt(Math.min(300, Math.max(160, top.x + (top.x > 222 ? -34 : 34))), 52);

  const draws = [1, 3, 5, 7].map((at) => {
    const hold = holds[at] as RouteHold;
    const bolt = pt(hold.x + (hold.x > 222 ? -27 : 27), hold.y - 14);
    return { bolt, clip: clipPoint(bolt), at };
  });

  const first = holds[0] as RouteHold;
  const standing: Stance = {
    at: pt(first.x - 6, FIRST_HOLD_Y + HANG),
    hands: [pt(first.x - 5, first.y), pt(first.x + 5, first.y)],
    feet: [pt(first.x - 20, STAGE.floor - 4), pt(first.x + 8, STAGE.floor - 4)],
  };
  const stances: Stance[] = [standing];
  for (let i = 1; i < HOLDS; i++) {
    const hold = holds[i] as RouteHold;
    const below = holds[i - 1] as RouteHold;
    const rightLeads = hold.x > below.x;
    const hip = pt(hold.x + (below.x - hold.x) * 0.35, hold.y + HANG);
    const lead = pt(hold.x, hold.y);
    const trail = pt(below.x, below.y);
    stances.push({
      at: hip,
      hands: rightLeads ? [trail, lead] : [lead, trail],
      feet: [pt(hip.x - 15, hip.y + 32), pt(hip.x + 13, hip.y + 29)],
    });
  }
  const ring = pt(anchor.x, anchor.y + 5);
  const summit = pt(anchor.x + (top.x - anchor.x) * 0.4, ring.y + HANG + 4);
  stances.push({
    at: summit,
    hands: anchor.x < top.x ? [ring, pt(top.x, top.y)] : [pt(top.x, top.y), ring],
    feet: [pt(summit.x - 15, summit.y + 32), pt(summit.x + 13, summit.y + 29)],
  });

  const footholds: Route["footholds"] = stances.slice(1, -1).flatMap((s) => s.feet.map((f) => ({ x: round(f.x), y: round(f.y + 3), shape: "crimp", turn: Math.round((random() - 0.5) * 30) })));

  // Other routes' holds, wherever there's room: not on this route, the grown-up or the dog.
  const taken: Point[] = [...holds, ...footholds, ...draws.map((d) => d.bolt), anchor];
  const others: Route["others"] = [];
  for (let tries = 0; tries < 400 && others.length < 18; tries++) {
    const p = { x: 24 + random() * 352, y: 22 + random() * 420 };
    if (p.x < 130 && p.y > 300) continue;
    if (p.x > 310 && p.y > 395) continue;
    if (taken.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 34)) continue;
    taken.push(p);
    others.push({ x: round(p.x), y: round(p.y), shape: pick(SHAPES, random), turn: Math.round(random() * 360), tape: pick(TAPES.filter((t) => t !== tape), random), scale: round(0.55 + random() * 0.35) });
  }
  const volumes: Route["volumes"] = [];
  for (let tries = 0; tries < 60 && volumes.length < 2; tries++) {
    const p = { x: 40 + random() * 320, y: 60 + random() * 260 };
    // Off to the sides, clear of the route up the middle and the grown-up's head.
    if (p.x > 150 && p.x < 300) continue;
    if (p.x < 150 && p.y > 255) continue;
    if (taken.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 46)) continue;
    if (volumes.some((v) => Math.hypot(v.x - p.x, v.y - p.y) < 100)) continue;
    taken.push(p);
    volumes.push({ x: round(p.x), y: round(p.y), size: round(28 + random() * 14), turn: Math.round((random() - 0.5) * 70) });
  }

  return {
    tape,
    holds,
    draws,
    anchor,
    stances,
    footholds,
    others,
    volumes,
    kid: {
      name: pick(KID_NAMES, random),
      look: { skin: pick(SKINS, random), helmet: pick(HELMETS, random), shirt: pick(SHIRTS, random), pants: pick(PANTS, random), hair: pick(HAIRS, random) },
    },
    adult: { skin: pick(SKINS, random), top: pick(TOPS, random), hat: pick(HATS, random) },
    fur: pick(FURS, random),
  };
}
