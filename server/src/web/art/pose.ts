/**
 * The geometry behind the climbing art: two-bone limbs that reach for a point (inverse
 * kinematics), and the bodies' measurements. Pages draw a still pose with these; static/landing.js
 * has the same few lines (keep them in step) to move the same bodies in the browser.
 */

export interface Point {
  x: number;
  y: number;
}

/** A limb's joints: where it starts, its elbow or knee, and where its hand or foot ends up. */
export interface Limb {
  root: Point;
  joint: Point;
  end: Point;
}

/**
 * A two-bone limb from `root` reaching for `target`, with bones `a` and `b` long. The bend goes
 * to the outside (`side` -1 for the left of the body, 1 for the right), like a climber's elbows
 * and frog-legged knees. Out of reach, the limb points at the target, straight.
 */
export function reach(root: Point, target: Point, a: number, b: number, side: -1 | 1): Limb {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const d = Math.min(Math.max(Math.hypot(dx, dy), Math.abs(a - b) + 0.01), a + b - 0.01);
  const base = Math.atan2(dy, dx);
  const bend = Math.acos(Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d))));
  const one = { x: root.x + a * Math.cos(base + bend), y: root.y + a * Math.sin(base + bend) };
  const two = { x: root.x + a * Math.cos(base - bend), y: root.y + a * Math.sin(base - bend) };
  const joint = (one.x - two.x) * side >= 0 ? one : two;
  return { root, joint, end: { x: root.x + d * Math.cos(base), y: root.y + d * Math.sin(base) } };
}

const round = (n: number): number => Math.round(n * 10) / 10;

/** An SVG path through a limb's three points. */
export function limbPath(limb: Limb): string {
  return `M${round(limb.root.x)} ${round(limb.root.y)}L${round(limb.joint.x)} ${round(limb.joint.y)}L${round(limb.end.x)} ${round(limb.end.y)}`;
}

/** Turn a point about the origin by `deg` degrees. */
export function turn(p: Point, deg: number): Point {
  const r = (deg * Math.PI) / 180;
  return { x: p.x * Math.cos(r) - p.y * Math.sin(r), y: p.x * Math.sin(r) + p.y * Math.cos(r) };
}

/** The kid's measurements, from the harness tie-in at 0,0 (keep in step with landing.js's KID). */
export const KID = {
  shoulders: [
    { x: -11, y: -32 },
    { x: 11, y: -32 },
  ],
  hips: [
    { x: -6, y: 1 },
    { x: 6, y: 1 },
  ],
  upperArm: 16,
  forearm: 16,
  thigh: 19,
  shin: 18,
} as const;

/** The grown-up's, from between their feet at 0,0 (keep in step with landing.js's ADULT). */
export const ADULT = {
  shoulders: [
    { x: -13, y: -91 },
    { x: 13, y: -91 },
  ],
  device: { x: 15, y: -52 },
  upperArm: 24,
  forearm: 23,
} as const;
