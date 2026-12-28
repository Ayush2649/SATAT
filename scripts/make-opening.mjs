// Works out the logo opening from lib/brand/mark.ts: the line the dot draws, and its movement.
// Writes styles/opening-frames.css and lib/brand/openingPaths.ts. Run: node scripts/make-opening.mjs
import { writeFileSync } from "node:fs";
import { MARK_DOT, MARK_HEIGHT, MARK_WIDTH } from "../lib/brand/mark.ts";

const round = (n) => +n.toFixed(1);
const deg = Math.PI / 180;

// ── One centre line through the whole mark: tip, right ring, crossing, left ring, tip ──
const RING = { x: 993, y: 351, r: 264 };
const onRing = (a) => [RING.x + RING.r * Math.cos(a * deg), RING.y + RING.r * Math.sin(a * deg)];
const line = (from, to, steps) =>
  Array.from({ length: steps + 1 }, (_, i) => [0, 1].map((k) => from[k] + ((to[k] - from[k]) * i) / steps));

const right = line([376.3, 594.3], onRing(225), 60);
for (let a = 227; a <= 493; a += 2) right.push(onRing(a));
// The left half is the right half turned around.
const left = right.map(([x, y]) => [MARK_WIDTH - x, MARK_HEIGHT - 1 - y]).reverse();
const crossing = line(right.at(-1), left[0], 30).slice(1, -1);
const path = [...right, ...crossing, ...left];

const dist = [0];
for (let i = 1; i < path.length; i++) dist.push(dist[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
const total = dist.at(-1);
const rightEnd = dist[right.length - 1];
const leftStart = dist[right.length + crossing.length];
const coreFrom = right.findIndex((p, i) => i > 70 && p[1] >= RING.y - 20);
const coreTo = path.length - 1 - coreFrom;

const pointAt = (d) => {
  let i = 1;
  while (i < path.length - 1 && dist[i] < d) i++;
  const k = (d - dist[i - 1]) / (dist[i] - dist[i - 1]);
  return [0, 1].map((n) => path[i - 1][n] + (path[i][n] - path[i - 1][n]) * k);
};

// ── Speed: gathers, holds, then eases so the dot can leave the tip without stopping ──
const speed = (u) =>
  u < 0.28 ? 0.12 + 0.88 * Math.sin((u / 0.28) * (Math.PI / 2))
  : u > 0.72 ? 1 - 0.5 * (1 - Math.cos(((u - 0.72) / 0.28) * (Math.PI / 2)))
  : 1;
const FINE = 960;
const sum = [0];
for (let i = 1; i <= FINE; i++) sum.push(sum[i - 1] + speed((i - 0.5) / FINE));
const drawn = (u) => (sum[Math.round(u * FINE)] / sum[FINE]) * total;
const whenDrawn = (d) => { let u = 0; while (u < 1 && drawn(u) < d) u += 1 / FINE; return u; };

// ── Keyframes ──
/** Drops frames that repeat the one before and the one after. */
const frames = (name, list) =>
  `@keyframes ${name}{${list.filter(([, v], i) => !(list[i - 1]?.[1] === v && list[i + 1]?.[1] === v)).map(([at, v]) => `${round(at)}%{${v}}`).join("")}}`;

const STEPS = 80;
const wipe = (name, from, to) =>
  frames(name, Array.from({ length: STEPS + 1 }, (_, i) => {
    const shown = Math.min(to - from, Math.max(0, drawn(i / STEPS) - from));
    return [(i / STEPS) * 100, `stroke-dashoffset:${round(to - from - shown)}`];
  }));

// Drawing takes the first 78% of --opening-draw-land, the dot's swing to its place the rest.
const DRAW = 78;
const place = ([x, y, s]) => `transform:translate(${round(x)}px,${round(y)}px) scale(${round(s)})`;
const trace = Array.from({ length: 97 }, (_, i) => [...pointAt(drawn(i / 96)), Math.min(1, i / 8)]);
const swing = [path.at(-1), [1130, 172], [1290, 800], [MARK_DOT.cx, MARK_DOT.cy]];
const arc = Array.from({ length: 31 }, (_, i) => {
  const t = 1 - (1 - i / 30) ** 1.9;
  return [...[0, 1].map((k) => (1 - t) ** 3 * swing[0][k] + 3 * (1 - t) ** 2 * t * swing[1][k] + 3 * (1 - t) * t * t * swing[2][k] + t ** 3 * swing[3][k]), 1];
});
const dot = [
  ...trace.map((p, i) => [(i / 96) * DRAW, place(p)]),
  ...arc.slice(1).map((p, i) => [DRAW + ((i + 1) / 30) * (100 - DRAW), place(p)]),
];

// Between these two moments the dot is behind the first half of the ribbon.
const under = round(whenDrawn(rightEnd + 90) * DRAW);
const out = round(whenDrawn(dist[path.findIndex((p, i) => i > right.length && p[0] + p[1] < 734)]) * DRAW);
const swap = (name, a, b) => `@keyframes ${name}{0%{opacity:${a}}${under}%{opacity:${b}}${out}%,100%{opacity:${a}}}`;

writeFileSync("styles/opening-frames.css", [
  "/* Made by scripts/make-opening.mjs. Do not edit by hand. */",
  wipe("opening-right", 0, rightEnd),
  wipe("opening-left", leftStart, total),
  wipe("opening-core", dist[coreFrom], dist[coreTo]),
  // The second property does nothing visible. It stops browsers from moving the dot on a separate
  // thread, where it would run ahead of the line whenever the page is busy.
  frames("opening-dot", dot.map(([at, v], i) => [at, i === 0 || i === dot.length - 1 ? `${v};stroke-dashoffset:${i ? 1 : 0}` : v])),
  swap("opening-over", 1, 0),
  swap("opening-under", 0, 1),
].join("\n") + "\n");

const d = (points) => "M" + points.map(([x, y]) => `${round(x)} ${round(y)}`).join("L");
const stroke = (points, from, to) => `{ d: "${d(points)}", length: ${round(to - from)} }`;
writeFileSync("lib/brand/openingPaths.ts", `// Made by scripts/make-opening.mjs. Do not edit by hand.
/** The line the dot draws, in the three parts that uncover the ribbon and its green core. */
export const OPENING_RIGHT = ${stroke(right, 0, rightEnd)};
export const OPENING_LEFT = ${stroke(left, leftStart, total)};
export const OPENING_CORE = ${stroke(path.slice(coreFrom, coreTo + 1), dist[coreFrom], dist[coreTo])};
`);
console.log("Opening written");
