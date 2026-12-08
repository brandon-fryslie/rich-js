/**
 * What an effect costs a moving frame: a fixed two-row bar, drawn one frame
 * after another at 1/30 s steps under each catalogued effect, beside the same
 * bar drawn with none. `npm run bench:effects` builds and runs it; add
 * `-- <name>` to run one selection, and run it under `node --cpu-prof` for the
 * profile a change to effect cost is judged by (rich-effect-cost-3fx7).
 *
 * [LAW:verifiable-goals] One in-process draw after another, never a loaded
 * machine or repeated runs: what is read is the ratio of each selection to
 * the no-effect draw, which a busy machine scales alike. It is not a test and
 * gates nothing, since a timing on a shared runner is a stress test.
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

// A status bar's segments: ink, fill, text.
const SEGMENTS = [
  ["#1e1e2e", "#89b4fa", " ~/code/rich-js "],
  ["#1e1e2e", "#a6e3a1", "  master "],
  ["#cdd6f4", "#313244", " ✚ 3 ● 2 "],
  ["#1e1e2e", "#f9e2af", " opus 5.5 "],
  ["#cdd6f4", "#45475a", " ctx 41% "],
  ["#1e1e2e", "#f38ba8", " $2.17 "],
  ["#cdd6f4", "#1e1e2e", " 01:23 "],
];
/** @param {number} shift */
const row = (shift) => SEGMENTS.map(([ink, , text], i) => `[${ink} on ${SEGMENTS[(i + shift) % SEGMENTS.length]?.[1]}]${text}[/]`).join("");
const bar = () => renderMarkup(`${row(0)}\n${row(3)}`);

const target = { z: 0.37 };
const loops = EFFECT_CATALOGUE.loops;
const glyphs = GLYPH_EFFECT_CATALOGUE;
// Each transition spans the measured sequence so its changed cells move through the bar.
/** @param {keyof typeof GLYPH_DEFAULTS} name */
const held = (name) => glyphs.transitions[name](target, { seconds: FRAMES / 30, ease: GLYPH_DEFAULTS[name].ease }).effect;
const four = () => layered(loops.shimmer(target), loops.pulse(target), loops.sparkle(target), loops.wheel(target));
const color = (/** @type {any} */ effect) => (/** @type {any} */ element) => new Effected(element, effect(), { key: "bar" });
const glyph = (/** @type {any} */ effect) => (/** @type {any} */ element) => new GlyphEffected(element, effect(), { key: "bar" });

/** Each selection, as what it wraps the bar in. @type {Record<string, (element: any) => any>} */
const SELECTIONS = {
  ...Object.fromEntries(Object.keys(loops).map((name) => [name, color(() => loops[name](target))])),
  "four loops": color(four),
  "every loop": color(() => layered(...Object.values(loops).map((loop) => loop(target)))),
  ...Object.fromEntries(Object.keys(glyphs.transitions).map((name) => [name, glyph(() => held(name))])),
  ...Object.fromEntries(Object.keys(glyphs.loops).map((name) => [name, glyph(() => glyphs.loops[name](target))])),
  "marching ants": glyph(() => marchingAnts(GLYPH_DEFAULTS.march)),
  "scramble under four loops": (element) => color(four)(glyph(() => held("scramble"))(element)),
};

const only = process.argv[2];
if (only !== undefined && !Object.hasOwn(SELECTIONS, only)) throw new Error(`no selection named ${only}: one of ${Object.keys(SELECTIONS).join(", ")}`);

/** ms per frame of `view` drawn from `from`, one frame after another. @param {any} view @param {number} from @param {number} frames */
function perFrame(view, from, frames) {
  const draw = (/** @type {number} */ t) => renderToString(view, { width: WIDTH, colorSystem: "truecolor", frame: { time: t, host } });
  const start = performance.now();
  for (let i = 0; i < frames; i++) draw(from + i / 30);
  return (performance.now() - start) / frames;
}

// The no-effect draw is measured beside each selection, so a machine whose
// load moves between the two scales both alike.
for (const [name, make] of Object.entries(SELECTIONS)) {
  if (only !== undefined && name !== only) continue;
  const subject = name === "marching ants" ? new Panel(bar()) : bar();
  const view = make(subject);
  perFrame(view, 1000, WARM);
  const none = perFrame(subject, 0, FRAMES);
  const ms = perFrame(view, 0, FRAMES);
  console.log(`${name.padEnd(26)} ${ms.toFixed(3).padStart(8)} ms/frame  ${(ms / none).toFixed(1).padStart(6)}× none (${none.toFixed(3)} ms)`);
}
