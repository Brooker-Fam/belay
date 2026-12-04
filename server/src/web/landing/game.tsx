/**
 * "You're the belayer": the game at the top of the page about Belay. The server draws this
 * visit's route (route.ts) as a still picture that reads fine on its own; static/landing.js, if
 * it runs, shows the controls and plays it. The holds' features are real text in the list under
 * the wall, and the game says what happens in a polite live region.
 */
import type { FC } from "hono/jsx";
import { Climber } from "../art/climber.js";
import { Anchor, CragDog, Quickdraw, RopePile } from "../art/gear.js";
import { Hold, Volume, Wall } from "../art/holds.js";
import { ADULT_HANDS, Belayer } from "../art/belayer.js";
import { ADULT, type Point } from "../art/pose.js";
import { BELAYER_AT, BELAYER_SCALE, DOG_AT, PILE_AT, type Route, STAGE, SUMMIT } from "./route.js";

/** The achievements in the logbook, in order (landing.js unlocks them by id). */
export const TICKS = [
  ["first-send", "First Send", "Get your climber to the top."],
  ["onsight", "Onsight", "Top out without a single fall."],
  ["gumby", "Certified Gumby", "Give slack before it's called for. Everyone does, once."],
  ["zipper", "Zipper", "Three falls on one climb. The rope held every time."],
  ["brake-hand", "Brake Hand Hero", "Take when they call “Take!”"],
  ["lightning", "Lightning Belay", "Give slack within half a second of the call."],
  ["chalk-monster", "Chalk Monster", "Chalk up ten times. Chalk is 90% of climbing."],
  ["dyno", "Dyno Dad (or Mom, or Grandma Pat)", "Find the secret move."],
  ["summit-selfie", "Summit Selfie", "Top out this page. (The summit is at the bottom. Don't think about it.)"],
  ["good-dog", "Good Dog", "Say hi to the crag dog."],
] as const;

const world = (p: Point): Point => ({ x: BELAYER_AT.x + p.x * BELAYER_SCALE, y: BELAYER_AT.y + p.y * BELAYER_SCALE });

/** Where a visitor can grab the rope to give slack or take: by the guide hand. */
const GRIP = world(ADULT_HANDS.guide);

/** Where the rope leaves the belay device, in the scene's units. */
export const DEVICE = world({ x: ADULT.device.x + 2, y: ADULT.device.y });

const f1 = (n: number): string => n.toFixed(1);

/** The rope's path: from the device, up through the clipped quickdraw, down to the kid's harness. */
function ropePath(route: Route): string {
  const clip = route.draws[0]?.clip ?? route.anchor;
  const kid = route.stances[0]?.at ?? clip;
  const mid = { x: (DEVICE.x + clip.x) / 2, y: (DEVICE.y + clip.y) / 2 + 22 };
  return `M${f1(DEVICE.x)} ${f1(DEVICE.y)}Q${f1(mid.x)} ${f1(mid.y)} ${f1(clip.x)} ${f1(clip.y)}L${f1(kid.x)} ${f1(kid.y)}`;
}

function brakePath(): string {
  const hand = world(ADULT_HANDS.brake);
  return `M${f1(DEVICE.x)} ${f1(DEVICE.y)}L${f1(hand.x)} ${f1(hand.y)}Q${f1(hand.x - 6)} ${f1(PILE_AT.y - 4)} ${f1(PILE_AT.x + 12)} ${f1(PILE_AT.y - 6)}`;
}

/** The scene, as data for landing.js: everything it needs to climb this route. */
function sceneData(route: Route): string {
  return JSON.stringify({
    name: route.kid.name,
    stances: route.stances,
    holds: route.holds.map((h) => ({ x: h.x, y: h.y, title: h.feature.title, text: h.feature.text })),
    summit: SUMMIT,
    draws: route.draws.map((d) => ({ clip: d.clip, at: d.at })),
    anchor: route.anchor,
    device: DEVICE,
    belayer: { at: BELAYER_AT, scale: BELAYER_SCALE },
    pile: PILE_AT,
    floor: STAGE.floor,
  });
}

const helmetWords: Record<string, string> = { red: "red", yellow: "yellow", blue: "blue", purple: "purple", green: "green", orange: "orange" };

export const Game: FC<{ route: Route }> = ({ route }) => {
  const { kid } = route;
  const start = route.stances[0];
  if (!start) return null;
  return (
    <section class="ld-game" id="climb" aria-labelledby="game-title">
      <div class="ld-game-card">
        <div class="ld-game-head">
          <span class="bl-tape ld-tape-route">Pitch 0 · The Warm-Up · 5.fun</span>
          <h2 id="game-title">You're the belayer</h2>
          <p class="ld-game-intro">
            {kid.name} climbs; you hold the rope. Give slack when they call “Slack!”, and take when they call “Take!”. Give it too soon and,
            well, that's what belays are for.
          </p>
        </div>
        <div class="ld-stage bl-art" data-scene={sceneData(route)}>
          <svg
            class="ld-scene"
            viewBox={`0 0 ${STAGE.width} ${STAGE.height}`}
            role="img"
            aria-label={`A drawn climbing wall. ${kid.name}, a kid in a ${helmetWords[kid.look.helmet] ?? ""} helmet, is ready to climb a route of ${route.tape} holds, numbered 1 to ${route.holds.length}. Their grown-up holds the rope at the bottom, and a dog watches.`}
          >
            <Wall width={STAGE.width} height={STAGE.height} floor={STAGE.floor} idPrefix="ld" />
            {route.volumes.map((v) => (
              <Volume {...v} />
            ))}
            {route.others.map((o) => (
              <Hold x={o.x} y={o.y} shape={o.shape} tape={o.tape} turn={o.turn} scale={o.scale} class="is-other" />
            ))}
            {route.footholds.map((f) => (
              <Hold x={f.x} y={f.y} shape={f.shape} tape={route.tape} turn={f.turn} scale={0.42} class="is-foot" />
            ))}
            {route.holds.map((h, i) => (
              <g class="route-hold" data-hold={i + 1}>
                <rect class={`hold-tape tape-${route.tape}`} x={f1(h.x - 9)} y={f1(h.y + 13)} width="18" height="5" rx="1.5" />
                <Hold x={h.x} y={h.y} shape={h.shape} tape={route.tape} turn={h.turn} />
                <g class="hold-num" transform={`translate(${f1(h.x + (h.x > 222 ? 17 : -17))} ${f1(h.y - 13)})`}>
                  <circle r="8.5" />
                  <text y="3.6">{i + 1}</text>
                </g>
              </g>
            ))}
            {route.draws.map((d, i) => (
              <Quickdraw bolt={d.bolt} clipped={i === 0} index={i} />
            ))}
            <Anchor at={route.anchor} />
            <RopePile at={PILE_AT} />
            <g class="ld-rope">
              <path class="rope-out" d={brakePath()} data-rope="brake" />
              <path class="rope-main" d={brakePath()} data-rope="brake" />
              <path class="rope-out" d={ropePath(route)} data-rope="live" />
              <path class="rope-main" d={ropePath(route)} data-rope="live" />
              <path class="rope-fleck" d={ropePath(route)} data-rope="live" />
            </g>
            <Belayer id="ld-belayer" look={route.adult} at={BELAYER_AT} scale={BELAYER_SCALE} />
            <CragDog id="ld-dog" at={DOG_AT} fur={route.fur} />
            <g class="ld-grip" data-grip>
              <circle class="ld-grip-ring" cx={f1(GRIP.x)} cy={f1(GRIP.y)} r="17" />
            </g>
            <Climber id="ld-kid" look={kid.look} pose={start} />
            <g class="ld-puffs" />
          </svg>
          <div class="ld-bubble ld-bubble-kid" aria-hidden="true" />
          <div class="ld-bubble ld-bubble-adult" aria-hidden="true" />
          <div class="ld-holdcard" aria-hidden="true" />
          <canvas class="ld-confetti" aria-hidden="true" />
        </div>
        <div class="ld-panel" hidden>
          <div class="ld-scores" aria-hidden="true">
            <span>
              <b data-stat="score">0</b> points
            </span>
            <span>
              <b data-stat="best">0</b> best
            </span>
            <span>
              <b data-stat="falls">0</b> falls
            </span>
          </div>
          <div class="ld-moves">
            <button type="button" class="bl-btn bl-btn-rope ld-wide" data-act="start">
              Belay on!
            </button>
            <button type="button" class="bl-btn bl-btn-primary" data-act="slack" aria-keyshortcuts="ArrowUp S" hidden>
              Give slack <kbd aria-hidden="true">↑</kbd>
            </button>
            <button type="button" class="bl-btn bl-btn-secondary" data-act="take" aria-keyshortcuts="ArrowDown T" hidden>
              Take <kbd aria-hidden="true">↓</kbd>
            </button>
            <button type="button" class="bl-btn bl-btn-rope ld-wide" data-act="again" hidden>
              Climb again
            </button>
          </div>
          <div class="ld-extras">
            <button type="button" class="bl-btn bl-btn-small bl-btn-secondary" data-act="chalk" aria-keyshortcuts="C">
              Chalk up
            </button>
            <button type="button" class="bl-btn bl-btn-small bl-btn-secondary" data-act="sound" aria-pressed="false">
              Sound
            </button>
            <button type="button" class="bl-btn bl-btn-small bl-btn-secondary" data-act="logbook">
              <span>
                Logbook <span data-stat="ticks">0</span>/{TICKS.length}
              </span>
            </button>
          </div>
          <p class="ld-howto">
            <span class="ld-keys">Keys, once you've started: ↑ or S for slack, ↓ or T to take, C to chalk up. </span>
            Or drag the rope by the belayer's hands: up for slack, down to take. Sound stays off unless you turn it on.
          </p>
        </div>
        <noscript>
          <p class="ld-noscript">The game needs JavaScript. Everything else on this page works without it.</p>
        </noscript>
        <p class="bl-visually-hidden" role="status" aria-live="polite" data-live />
        <details class="ld-legend">
          <summary>
            <span>
              The holds on this route, from the bottom up <span class="ld-legend-count">({route.holds.length} and the anchor)</span>
            </span>
          </summary>
          <ol>
            {route.holds.map((h, i) => (
              <li data-hold={i + 1}>
                <b>{h.feature.title}.</b> {h.feature.text}
              </li>
            ))}
            <li class="ld-legend-summit" data-hold={route.holds.length + 1}>
              <b>The anchor: {SUMMIT.title}.</b> {SUMMIT.text}
            </li>
          </ol>
        </details>
      </div>
      <dialog class="bl-sheet ld-logbook" aria-labelledby="logbook-title">
        <span class="bl-sheet-grabber" aria-hidden="true" />
        <div class="bl-sheet-head">
          <h3 id="logbook-title">Logbook</h3>
          <button type="button" class="bl-btn bl-btn-small bl-btn-secondary" data-act="close">
            Close
          </button>
        </div>
        <p class="bl-muted bl-small">Ticks from this visit. Nothing is saved: leave the page and they're gone, like chalk in the rain.</p>
        <ul class="ld-ticks">
          {TICKS.map(([id, name, how]) => (
            <li data-tick={id}>
              <span class="ld-tick-mark" aria-hidden="true" />
              <span>
                <b>{name}</b>
                <span class="ld-tick-how">{how}</span>
                <span class="ld-tick-state"> Not yet.</span>
              </span>
            </li>
          ))}
        </ul>
      </dialog>
    </section>
  );
};
