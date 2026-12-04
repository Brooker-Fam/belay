/**
 * The rest of the rack: quickdraws, the anchor at the top (with a bell and a flag), a coil of
 * rope, and the crag dog. All SVG in the scene's units; colours from art.css.
 */
import type { FC } from "hono/jsx";
import type { Point } from "./pose.js";

/** Where the rope runs through a quickdraw hung from a bolt at `bolt`. */
export const clipPoint = (bolt: Point): Point => ({ x: bolt.x, y: bolt.y + 25 });

export const Quickdraw: FC<{ bolt: Point; clipped?: boolean; index: number }> = ({ bolt, clipped, index }) => (
  <g class={`qd${clipped ? " is-clipped" : ""}`} data-draw={index} transform={`translate(${bolt.x.toFixed(1)} ${bolt.y.toFixed(1)})`}>
    <circle class="qd-hanger art-stroke" cx="0" cy="0" r="3.4" />
    <rect class="qd-biner art-stroke" x="-3" y="1" width="6" height="10" rx="3" />
    <rect class="qd-sling art-stroke" x="-2.6" y="9" width="5.2" height="9" rx="2" />
    <rect class="qd-biner art-stroke" x="-3.6" y="16" width="7.2" height="12" rx="3.6" />
  </g>
);

/** The anchor: two bolts, chains to a ring, a bell to ring and a flag that says you made it. */
export const Anchor: FC<{ at: Point }> = ({ at }) => (
  <g class="anchor" transform={`translate(${at.x.toFixed(1)} ${at.y.toFixed(1)})`}>
    <path class="anchor-chain" d="M-11 -14L-2 2M11 -14L2 2" />
    <circle class="qd-hanger art-stroke" cx="-11" cy="-14" r="3.6" />
    <circle class="qd-hanger art-stroke" cx="11" cy="-14" r="3.6" />
    <circle class="anchor-ring" cx="0" cy="5" r="4.5" />
    <g class="anchor-bell">
      <path class="anchor-bell-cord" d="M-26 -18V-10" />
      <g class="anchor-bell-swing">
        <path class="anchor-bell-body art-stroke" d="M-34 4C-34 -6 -30 -11 -26 -11C-22 -11 -18 -6 -18 4Z" />
        <circle class="anchor-bell-clapper art-stroke" cx="-26" cy="6" r="2.4" />
      </g>
    </g>
    <g class="anchor-flag">
      <path class="anchor-pole" d="M24 8V-34" />
      <path class="anchor-pennant art-stroke" d="M24 -34L52 -27L24 -19Z" />
      <text class="anchor-flag-text" x="34" y="-24.5">TOP</text>
    </g>
  </g>
);

/** A loose coil of rope on the floor, where the slack lives. */
export const RopePile: FC<{ at: Point }> = ({ at }) => (
  <g class="rope-pile" transform={`translate(${at.x.toFixed(1)} ${at.y.toFixed(1)})`}>
    <ellipse class="art-outline-fill" cx="0" cy="-4" rx="19" ry="7" />
    <path class="rope-coil" d="M-16 -4C-16 -10 16 -10 16 -4C16 1 -14 2 -14 -4C-14 -8 13 -8 12 -3C11 0 -10 0 -10 -4" />
  </g>
);

export const FURS = ["toast", "cocoa", "cream", "ink"] as const;

/** Every crag has one. Sits by the belayer, wags. */
export const CragDog: FC<{ at: Point; fur: (typeof FURS)[number]; id?: string }> = ({ at, fur, id }) => (
  <g id={id} class={`dog fur-${fur}`} transform={`translate(${at.x.toFixed(1)} ${at.y.toFixed(1)})`}>
    <path class="dog-tail" d="M16 -10C26 -12 30 -24 24 -30" />
    <ellipse class="dog-body art-stroke" cx="6" cy="-14" rx="15" ry="13" />
    <ellipse class="dog-paw art-stroke" cx="-4" cy="-2" rx="5.5" ry="3.2" />
    <ellipse class="dog-paw art-stroke" cx="9" cy="-2" rx="5.5" ry="3.2" />
    <rect class="dog-collar" x="-12" y="-25" width="15" height="4.5" rx="2.2" transform="rotate(18 -4 -23)" />
    <g class="dog-head" transform="translate(-6 -33)">
      <circle class="dog-face art-stroke" r="11.5" />
      <path class="dog-ear art-stroke" d="M3 -9C10 -13 15 -6 11 3C8 0 5 -4 3 -9Z" />
      <ellipse class="dog-snout art-stroke" cx="-7" cy="4" rx="6.5" ry="4.8" />
      <circle class="dog-nose" cx="-11.5" cy="2" r="2.2" />
      <circle class="dog-eye" cx="-3" cy="-3" r="1.9" />
      <path class="dog-tongue art-stroke" d="M-8 8.5C-8 13 -4 13 -4 8.5Z" />
    </g>
  </g>
);
