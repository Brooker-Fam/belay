/**
 * The kid on the wall: a cartoon climber seen from behind, face turned to look down at their
 * belayer, with a helmet, a chalk bag and frog legs. Drawn in SVG user units (about 110 tall),
 * placed by the harness tie-in (where the rope goes), its hands and feet reaching for points
 * (pose.ts). Colours come from art.css classes, so a page picks a look, never a colour.
 *
 * static/landing.js moves it: it finds the parts by class (kid-upper, data-limb="arm-l", …) and
 * rewrites the same attributes this draws.
 */
import type { FC } from "hono/jsx";
import { KID, type Point, limbPath, reach, turn } from "./pose.js";

export const SKINS = [1, 2, 3, 4, 5] as const;
export const HELMETS = ["red", "yellow", "blue", "purple", "green", "orange"] as const;
export const SHIRTS = ["teal", "pink", "sun", "sky", "grape", "lime"] as const;
export const PANTS = ["navy", "plum", "olive", "denim"] as const;
export const HAIRS = ["brown", "black", "ginger", "blond"] as const;

export interface KidLook {
  skin: (typeof SKINS)[number];
  helmet: (typeof HELMETS)[number];
  shirt: (typeof SHIRTS)[number];
  pants: (typeof PANTS)[number];
  hair: (typeof HAIRS)[number];
}

export interface KidPose {
  /** The harness tie-in, in the scene's units. */
  at: Point;
  /** Left and right hand, in the scene's units. */
  hands: readonly [Point, Point];
  /** Left and right foot, in the scene's units. */
  feet: readonly [Point, Point];
  /** The upper body's lean, in degrees (positive leans right). */
  tilt?: number;
}

const local = (p: Point, at: Point): Point => ({ x: p.x - at.x, y: p.y - at.y });

const Limb: FC<{ name: string; d: string; sleeve?: string; end: Point; kind: "arm" | "leg"; side: -1 | 1 }> = ({ name, d, sleeve, end, kind, side }) => (
  <g class={`kid-${kind}`} data-limb={name}>
    <path class="art-outline" d={d} stroke-width={kind === "arm" ? 10 : 12} />
    <path class={kind === "arm" ? "kid-skin-stroke" : "kid-pants-stroke"} d={d} stroke-width={kind === "arm" ? 7 : 9} />
    {sleeve && <path class="kid-sleeve" d={sleeve} />}
    {kind === "arm" ? (
      <circle class="kid-hand art-stroke" cx={end.x.toFixed(1)} cy={end.y.toFixed(1)} r="4.6" />
    ) : (
      <ellipse class="kid-shoe art-stroke" cx="0" cy="0" rx="7.5" ry="4.2" transform={`translate(${end.x.toFixed(1)} ${end.y.toFixed(1)}) rotate(${side * 12}) translate(${side * 2} 0)`} />
    )}
  </g>
);

/** A sleeve: the first half of the upper arm, in the shirt's colour. */
export function sleevePath(root: Point, joint: Point): string {
  const mid = { x: root.x + (joint.x - root.x) * 0.5, y: root.y + (joint.y - root.y) * 0.5 };
  return `M${root.x.toFixed(1)} ${root.y.toFixed(1)}L${mid.x.toFixed(1)} ${mid.y.toFixed(1)}`;
}

export const Climber: FC<{ id?: string; look: KidLook; pose: KidPose }> = ({ id, look, pose }) => {
  const tilt = pose.tilt ?? 0;
  const arms = ([0, 1] as const).map((i) => {
    const side = i === 0 ? -1 : 1;
    return reach(turn(KID.shoulders[i], tilt), local(pose.hands[i], pose.at), KID.upperArm, KID.forearm, side);
  });
  const legs = ([0, 1] as const).map((i) => reach(KID.hips[i], local(pose.feet[i], pose.at), KID.thigh, KID.shin, i === 0 ? -1 : 1));
  return (
    <g
      id={id}
      class={`kid skin-${look.skin} helmet-${look.helmet} shirt-${look.shirt} pants-${look.pants} hair-${look.hair}`}
      transform={`translate(${pose.at.x.toFixed(1)} ${pose.at.y.toFixed(1)})`}
    >
      {legs.map((leg, i) => (
        <Limb name={i === 0 ? "leg-l" : "leg-r"} d={limbPath(leg)} end={leg.end} kind="leg" side={i === 0 ? -1 : 1} />
      ))}
      <g class="kid-upper" transform={`rotate(${tilt})`}>
        <rect class="kid-shirt art-stroke" x="-12" y="-38" width="24" height="39" rx="11" />
        <path class="kid-stripe" d="M-11.5 -21H11.5" />
        <rect class="kid-belt art-stroke" x="-13" y="-6" width="26" height="8" rx="4" />
        <g class="kid-bag">
          <rect class="art-stroke" x="-6" y="-3" width="12" height="13" rx="4" />
          <ellipse class="kid-chalk" cx="0" cy="-3" rx="5.5" ry="2" />
        </g>
        <g class="kid-head" transform="translate(0 -53)">
          <circle class="kid-face art-stroke" r="15" />
          <path class="kid-hair" d="M14.9 -1A15 15 0 0 1 3 14.7C8 10 9.5 5 8.5 -1Z" />
          <g class="kid-eyes">
            <ellipse cx="-7" cy="1" rx="2" ry="2.6" />
            <ellipse cx="2" cy="1" rx="2" ry="2.6" />
          </g>
          <circle class="kid-cheek" cx="-11" cy="6" r="3" />
          <path class="kid-mouth m-smile" d="M-8 7Q-3.5 11 1 7" />
          <ellipse class="kid-mouth m-o" cx="-3.5" cy="8.5" rx="2.6" ry="3.4" />
          <path class="kid-mouth m-grin" d="M-9 6Q-3.5 15 2 6Z" />
          <path class="kid-helmet art-stroke" d="M-17 -1C-17 -24 17 -24 17 -1Z" />
          <path class="kid-helmet-shine" d="M-9 -13C-6 -17 0 -18 4 -17" />
          <path class="kid-strap" d="M-15 0C-14 8 -9 13 -3 14" />
        </g>
      </g>
      {arms.map((arm, i) => (
        <Limb name={i === 0 ? "arm-l" : "arm-r"} d={limbPath(arm)} sleeve={sleevePath(arm.root, arm.joint)} end={arm.end} kind="arm" side={i === 0 ? -1 : 1} />
      ))}
    </g>
  );
};
