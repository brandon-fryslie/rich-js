/**
 * What an effect costs a moving frame: a fixed ten-row bar, about five
 * times the two-row bar's cells and no two rows alike, drawn one frame
 * after another at 1/30 s steps under each catalogued effect, beside the same
 * bar drawn with none. `npm run bench:effects` builds and runs it; add
 * `-- <name>` to run one selection, and run it under `node --cpu-prof` for the
 * profile a change to effect cost is judged by (rich-effect-cost-3fx7).
 *
 * [LAW:verifiable-goals] Run on a quiet machine. Each timed selection draws
 * the same subject as its no-effect baseline, including the box whose edges
 * the marching ants follow. Timings are evidence for the PR.
 *
 * It imports the built package by a computed path, so `npm run lint`, which
 * type-checks this file, needs no build to have run.
 */

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const FRAMES = 300;
const WARM = 30;
const WIDTH = 200;
const host = {};

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "index.js");
/** @type {any} */
const rich = await import(pathToFileURL(dist).href);
const { renderMarkup, renderToString, Effected, GlyphEffected, Panel, EFFECT_CATALOGUE, GLYPH_EFFECT_CATALOGUE, GLYPH_DEFAULTS, layered, marchingAnts } = rich;

// A status bar's segments: ink, fill. The text is built per row below.
// Five times the two-row bar's cells, made tougher than five copies of it:
// no two rows are alike, so a settled colour or a walked row in one row
// serves no other. Each row's numbers move by its place (one row's count
// up, the next's down), one row leaves an eight-cell gap with no segment
// over it, and one row carries sparkline items whose blocks alternate in
// height between its segments.
const SEGMENTS = [
  ["#1e1e2e", "#89b4fa"],
  ["#1e1e2e", "#a6e3a1"],
  ["#cdd6f4", "#313244"],
  ["#1e1e2e", "#f9e2af"],
  ["#cdd6f4", "#45475a"],
  ["#1e1e2e", "#f38ba8"],
  ["#cdd6f4", "#1e1e2e"],
];
const BRANCHES = ["master", "bench-5x", "main", "effect-cost", "ve7-recovery", "layout-once", "window-color", "release-0.35", "candybar", "look-window"];
const HEIGHTS = ["▁", "▃", "▅", "█", "▅", "▃", "▁"];
/** Row `k`'s segment texts, its numbers bumped by its place, at the digit widths of the first row's. @param {number} k */
const texts = (k) => [
  k % 2 === 0 ? " ~/code/rich-js " : " ~/code/cc-candybar ",
  `  ${BRANCHES[k]} `,
  ` ✚ ${3 + (k % 3) - 1} ● ${2 - (k % 3) + 1} `,
  k % 2 === 0 ? " opus 5.5 " : " haiku 5.5 ",
  ` ctx ${41 + k}% `,
  ` $${(2.17 + k * 0.03).toFixed(2)} `,
  ` 01:${23 + k} `,
];
/**
 * Row `k` as markup: segment `i` in the shifted fill, with row 4's gap
 * (eight plain cells, no segment over them) and row 6's sparkline items
 * alternating in height between its segments. @param {number} k
 */
const row = (k) => {
  const parts = texts(k).map((text, i) => {
    const segment = `[${SEGMENTS[i]?.[0]} on ${SEGMENTS[(i + k) % SEGMENTS.length]?.[1]}]${text}[/]`;
    return k === 6 ? `${segment}[#cdd6f4 on #313244] ${HEIGHTS[i]} [/]` : segment;
  });
  if (k === 4) parts.splice(3, 0, "        ");
  return parts.join("");
};
const bar = renderMarkup(Array.from({ length: 10 }, (_, k) => row(k)).join("\n"));

const target = { z: 0.37 };
const loops = EFFECT_CATALOGUE.loops;
const glyphs = GLYPH_EFFECT_CATALOGUE;
// Each transition spans the measured sequence so its changed cells move through the bar.
/** @param {keyof typeof GLYPH_DEFAULTS} name */
const transition = (name) => glyphs.transitions[name](target, { seconds: FRAMES / 30, ease: GLYPH_DEFAULTS[name].ease }).effect;
const four = () => layered(loops.shimmer(target), loops.pulse(target), loops.sparkle(target), loops.wheel(target));
const color = (/** @type {any} */ effect) => (/** @type {any} */ element) => new Effected(element, effect(), { key: "bar" });
const glyph = (/** @type {any} */ effect) => (/** @type {any} */ element) => new GlyphEffected(element, effect(), { key: "bar" });

/** Each selection, as what it wraps the bar in. @type {Record<string, (element: any) => any>} */
const SELECTIONS = {
  ...Object.fromEntries(Object.keys(loops).map((name) => [name, color(() => loops[name](target))])),
  "four loops": color(four),
  "every loop": color(() => layered(...Object.values(loops).map((loop) => loop(target)))),
  ...Object.fromEntries(Object.keys(glyphs.transitions).map((name) => [name, glyph(() => transition(name))])),
  ...Object.fromEntries(Object.keys(glyphs.loops).map((name) => [name, glyph(() => glyphs.loops[name](target))])),
  "marching ants": glyph(() => marchingAnts(GLYPH_DEFAULTS.march)),
  "scramble under four loops": (element) => color(four)(glyph(() => transition("scramble"))(element)),
};

const only = process.argv[2];
if (only !== undefined && !Object.hasOwn(SELECTIONS, only)) throw new Error(`no selection named ${only}: one of ${Object.keys(SELECTIONS).join(", ")}`);

/** @param {any} view @param {number} time */
const draw = (view, time) => renderToString(view, { width: WIDTH, colorSystem: "truecolor", frame: { time, host } });

/** ms per frame of `view` drawn from `from`, one frame after another. @param {any} view @param {number} from @param {number} frames */
function perFrame(view, from, frames) {
  const start = performance.now();
  for (let i = 0; i < frames; i++) draw(view, from + i / 30);
  return (performance.now() - start) / frames;
}

const framed = new Panel(bar);
const baselines = new Map();
for (const [name, make] of Object.entries(SELECTIONS)) {
  if (only !== undefined && name !== only) continue;
  const subject = name === "marching ants" ? framed : bar;
  const view = make(subject);
  if (Object.hasOwn(glyphs.transitions, name) && draw(view, 0) === draw(view, (FRAMES - 1) / 30)) throw new Error(`${name} did not move during the benchmark`);
  perFrame(view, 1000, WARM);
  if (!baselines.has(subject)) {
    perFrame(subject, 1000, WARM);
    baselines.set(subject, perFrame(subject, 0, FRAMES));
  }
  const none = baselines.get(subject);
  const ms = perFrame(view, 0, FRAMES);
  console.log(`${name.padEnd(26)} ${ms.toFixed(3).padStart(8)} ms/frame  ${(ms / none).toFixed(1).padStart(6)}× none (${none.toFixed(3)} ms)`);
}
