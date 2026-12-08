// Run after npm run build. Pass a directory to save per-effect CPU profiles
// of moving frames after the first draw. The plain draw is the layout control.
import { Session } from "node:inspector/promises";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist/index.js");
/** @type {any} */
const rich = await import(pathToFileURL(dist).href);
const { RichText, Style, FlexStrip, SEPARATOR_STYLES, Effected, GlyphEffected, EFFECT_CATALOGUE, GLYPH_EFFECT_CATALOGUE, GLYPH_DEFAULTS, layered, renderToString } = rich;
const labels = [" ~/code/rich-js ", " master ", " ✚ 3 ● 2 ", " opus ", " ctx 41% ", " $2.17 ", " 01:23 "];
const fills = ["#89b4fa", "#a6e3a1", "#94e2d5", "#f9e2af", "#cba6f7", "#f38ba8", "#fab387"];
const target = { z: 0.37 };
const loops = EFFECT_CATALOGUE.loops;
const host = {};
const frames = 300;
const profileDir = process.argv[2];
for (const mode of ["plain", "four-loops", "scramble"]) {
  const cells = labels.map((label, i) => new RichText(label, { style: Style.parse(`#1e1e2e on ${fills[i]}`), end: "" }));
  const strip = new FlexStrip(cells, { separator: SEPARATOR_STYLES.powerline });
  let layouts = 0;
  const layout = strip.render.bind(strip);
  strip.render = (/** @type {any} */ options) => { layouts++; return layout(options); };
  const effect = layered(loops.shimmer(target), loops.pulse(target), loops.sparkle(target), loops.wheel(target));
  const glyph = GLYPH_EFFECT_CATALOGUE.transitions.scramble(target, { seconds: frames / 30, ease: GLYPH_DEFAULTS.scramble.ease }).effect;
  const draw = (/** @type {number} */ time) => {
    const view = mode === "plain" ? strip : mode === "four-loops" ? new Effected(strip, effect, { key: "bar" }) : new GlyphEffected(strip, glyph, { key: "bar" });
    return renderToString(view, { width: 51, colorSystem: "truecolor", frame: { time, host } });
  };
  draw(0);
  const first = layouts;
  const profile = profileDir && mode !== "plain" ? new Session() : undefined;
  profile?.connect();
  if (profile) { await profile.post("Profiler.enable"); await profile.post("Profiler.start"); }
  const start = performance.now();
  for (let i = 1; i <= frames; i++) draw(i / 30);
  const elapsed = performance.now() - start;
  if (profile && profileDir) {
    const result = await profile.post("Profiler.stop");
    profile.disconnect();
    await writeFile(path.join(profileDir, mode + ".cpuprofile"), JSON.stringify(result.profile));
  }
  console.log(`${mode}: ${(elapsed / frames).toFixed(3)} ms/frame; layouts on first draw ${first}, on next ${frames} draws ${layouts - first}`);
}
