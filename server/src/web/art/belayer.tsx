/**
 * The grown-up holding the rope: a cartoon belayer seen from behind and a little to the side,
 * looking up at their kid, with the rope running through a belay device at the harness. Placed
 * by the point between their feet; about 125 units tall. The guide hand holds the rope above the
 * device and the brake hand below it (pose.ts reaches them there). Colours come from art.css.
 */
import type { FC } from "hono/jsx";
import { ADULT, type Point, limbPath, reach } from "./pose.js";

export const TOPS = ["coral", "forest", "mustard", "slate", "berry"] as const;
export const HATS = ["cap", "beanie", "curls", "bun", "none"] as const;

export interface AdultLook {
  skin: 1 | 2 | 3 | 4 | 5;
  top: (typeof TOPS)[number];
  hat: (typeof HATS)[number];
}

/** Where the hands rest, from between the feet: the guide hand above the device, the brake hand below. */
export const ADULT_HANDS = {
  guide: { x: 9, y: -80 },
  brake: { x: 23, y: -47 },
} as const;

const Hat: FC<{ hat: AdultLook["hat"] }> = ({ hat }) => {
  switch (hat) {
    case "cap":
      return (
        <g class="adult-hat">
          <path class="art-stroke" d="M-16 -2C-16 -21 16 -21 16 -2Z" />
          <path class="art-stroke" d="M2 -5H24C24 -1 20 1 14 0H2Z" />
        </g>
      );
    case "beanie":
      return (
        <g class="adult-hat">
          <path class="art-stroke" d="M-16 -1C-17 -24 17 -24 16 -1Z" />
          <rect class="art-stroke" x="-17" y="-5" width="34" height="7" rx="3.5" />
          <circle class="art-stroke" cx="0" cy="-21" r="4.5" />
        </g>
      );
    case "curls":
      return (
        <g class="adult-hair">
          <path class="art-stroke" d="M-16 2C-22 -4 -18 -14 -11 -15C-9 -22 1 -24 5 -18C12 -22 20 -14 17 -6C21 -1 18 6 14 6C14 -2 10 -8 0 -8C-8 -8 -13 -3 -13 4Z" />
        </g>
      );
    case "bun":
      return (
        <g class="adult-hair">
          <circle class="art-stroke" cx="3" cy="-19" r="7" />
          <path class="art-stroke" d="M-16 3C-18 -12 -6 -17 3 -16C12 -15 18 -8 16 4C12 -4 2 -8 -8 -5C-12 -3 -14 0 -16 3Z" />
        </g>
      );
    default:
      return (
        <g class="adult-hair">
          <path class="art-stroke" d="M-16 2C-17 -12 -7 -17 2 -16C11 -15 17 -9 16 2C13 -5 4 -9 -4 -8C-10 -7 -14 -3 -16 2Z" />
        </g>
      );
  }
};

export const Belayer: FC<{ id?: string; look: AdultLook; at: Point; scale?: number }> = ({ id, look, at, scale = 1 }) => {
  const guide = reach(ADULT.shoulders[0], ADULT_HANDS.guide, ADULT.upperArm, ADULT.forearm, -1);
  const brake = reach(ADULT.shoulders[1], ADULT_HANDS.brake, ADULT.upperArm, ADULT.forearm, 1);
  return (
    <g id={id} class={`adult skin-${look.skin} top-${look.top} hat-${look.hat}`} transform={`translate(${at.x} ${at.y}) scale(${scale})`}>
      <g class="adult-body">
        <path class="art-outline" d="M-7 -52L-9 -27L-11 -4M7 -52L9 -27L11 -4" stroke-width="14" />
        <path class="adult-pants-stroke" d="M-7 -52L-9 -27L-11 -4M7 -52L9 -27L11 -4" stroke-width="11" />
        <ellipse class="adult-shoe art-stroke" cx="-14" cy="-3" rx="9" ry="4.5" />
        <ellipse class="adult-shoe art-stroke" cx="14" cy="-3" rx="9" ry="4.5" />
        <g class="adult-upper">
          <rect class="adult-top art-stroke" x="-17" y="-101" width="34" height="55" rx="14" />
          <path class="adult-pocket" d="M-9 -66H9" />
          <rect class="adult-belt art-stroke" x="-18" y="-58" width="36" height="9" rx="4.5" />
          <g class="adult-device">
            <rect class="art-stroke" x={ADULT.device.x - 5} y={ADULT.device.y - 7} width="10" height="13" rx="3.5" />
            <circle cx={ADULT.device.x} cy={ADULT.device.y - 1} r="1.8" />
          </g>
          <g class="adult-head" transform="translate(0 -117) rotate(10)">
            <circle class="adult-face art-stroke" r="16" />
            <g class="adult-eyes">
              <ellipse cx="3" cy="-3" rx="2" ry="2.6" />
              <ellipse cx="11" cy="-3" rx="2" ry="2.6" />
            </g>
            <path class="adult-mouth m-smile" d="M3 6Q7.5 9.5 12 6" />
            <ellipse class="adult-mouth m-o" cx="7.5" cy="7" rx="2.6" ry="3.2" />
            <Hat hat={look.hat} />
          </g>
        </g>
      </g>
      <g class="adult-arm" data-limb="guide">
        <path class="art-outline" d={limbPath(guide)} stroke-width="12" />
        <path class="adult-top-stroke" d={limbPath(guide)} stroke-width="9" />
        <circle class="adult-hand art-stroke" cx={guide.end.x.toFixed(1)} cy={guide.end.y.toFixed(1)} r="5.2" />
      </g>
      <g class="adult-arm" data-limb="brake">
        <path class="art-outline" d={limbPath(brake)} stroke-width="12" />
        <path class="adult-top-stroke" d={limbPath(brake)} stroke-width="9" />
        <circle class="adult-hand art-stroke" cx={brake.end.x.toFixed(1)} cy={brake.end.y.toFixed(1)} r="5.2" />
      </g>
    </g>
  );
};
