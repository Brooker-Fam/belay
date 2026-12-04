/**
 * Climbing holds and the wall they're bolted to. A hold is a chunky shape in a tape colour
 * (art.css's tape-* classes), with a shine and its bolt; a route's holds share one colour, like
 * a gym's routes. Shapes are about 30 units across, centred on 0,0.
 */
import type { FC } from "hono/jsx";

export const TAPES = ["pink", "yellow", "teal", "purple", "orange", "lime", "blue"] as const;
export type Tape = (typeof TAPES)[number];

export const HOLD_SHAPES = {
  jug: { d: "M-15 4C-17 -8 -6 -14 4 -12C14 -10 18 -1 13 6C9 11 -11 12 -15 4Z", lip: "M-9 1C-3 -3 5 -3 10 1" },
  crimp: { d: "M-14 -2C-14 -8 14 -8 14 -2L13 3C13 6 -13 6 -13 3Z", lip: "M-10 -1H10" },
  sloper: { d: "M-16 6C-16 -12 16 -12 16 6C10 9 -10 9 -16 6Z", lip: "" },
  pinch: { d: "M-6 -14C3 -16 8 -8 7 0C6 9 2 15 -4 14C-9 13 -10 6 -9 -2C-8 -9 -10 -12 -6 -14Z", lip: "M-1 -9C2 -3 2 5 -1 9" },
  pocket: { d: "M-14 -2C-14 -12 -2 -14 6 -11C14 -8 16 2 10 8C4 13 -10 12 -14 -2Z", lip: "" },
  star: { d: "M0 -15L4.5 -5.5L15 -4.5L7 2.5L9.5 13L0 7.5L-9.5 13L-7 2.5L-15 -4.5L-4.5 -5.5Z", lip: "" },
} as const;
export type HoldShape = keyof typeof HOLD_SHAPES;
export const SHAPES = Object.keys(HOLD_SHAPES) as HoldShape[];

export const Hold: FC<{ x: number; y: number; shape: HoldShape; tape: Tape; turn?: number; scale?: number; class?: string }> = (props) => {
  const shape = HOLD_SHAPES[props.shape];
  const scale = props.scale ?? 1;
  return (
    <g
      class={`hold tape-${props.tape}${props.class ? ` ${props.class}` : ""}`}
      transform={`translate(${props.x.toFixed(1)} ${props.y.toFixed(1)}) rotate(${Math.round(props.turn ?? 0)})${scale === 1 ? "" : ` scale(${scale.toFixed(2)})`}`}
    >
      <path class="hold-shape art-stroke" d={shape.d} />
      {shape.lip && <path class="hold-lip" d={shape.lip} />}
      {props.shape === "pocket" && <ellipse class="hold-hole" cx="0" cy="-1" rx="5" ry="3.5" />}
      <ellipse class="hold-shine" cx="-5" cy="-6" rx="4" ry="2" transform="rotate(-20 -5 -6)" />
      <circle class="hold-bolt" cx="2" cy="1" r="1.7" />
    </g>
  );
};

/** A wooden volume: a big triangle bolted to the wall, for holds to sit on (or not). */
export const Volume: FC<{ x: number; y: number; size: number; turn: number }> = ({ x, y, size, turn }) => (
  <g class="volume" transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${Math.round(turn)}) scale(${(size / 40).toFixed(2)})`}>
    <path class="volume-face art-stroke" d="M-34 18L0 -26L34 18Z" />
    <path class="volume-side" d="M0 -26L34 18L4 8Z" />
  </g>
);

/** The wall: plywood panels with rows of t-nuts, a crash mat along the bottom. */
export const Wall: FC<{ width: number; height: number; floor: number; idPrefix: string }> = ({ width, height, floor, idPrefix }) => {
  const cols = 3;
  const rows = 4;
  const left = 10;
  const top = 8;
  const w = (width - left * 2) / cols;
  const h = (floor - top) / rows;
  const panels = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      panels.push(<rect class={`wall-panel wall-panel-${(r + c) % 3}`} x={(left + c * w + 1).toFixed(1)} y={(top + r * h + 1).toFixed(1)} width={(w - 2).toFixed(1)} height={(h - 2).toFixed(1)} rx="6" />);
    }
  }
  return (
    <g class="wall">
      <defs>
        <pattern id={`${idPrefix}-tnuts`} width="18" height="18" patternUnits="userSpaceOnUse">
          <circle class="wall-tnut" cx="9" cy="9" r="1.3" />
        </pattern>
      </defs>
      <rect class="wall-back" x="0" y="0" width={width} height={height} rx="0" />
      {panels}
      <rect x={left} y={top} width={width - left * 2} height={floor - top} fill={`url(#${idPrefix}-tnuts)`} />
      <rect class="wall-mat art-stroke" x="-6" y={floor - 4} width={width + 12} height={height - floor + 10} rx="10" />
      <path class="wall-mat-seam" d={`M${(width / 3).toFixed(0)} ${floor}V${height}M${((width / 3) * 2).toFixed(0)} ${floor}V${height}`} />
    </g>
  );
};
