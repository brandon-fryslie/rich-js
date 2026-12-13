/**
 * effects-kit — what an effect's program on the docs' effects playground page
 * imports besides the library: the effects-feel demo's subjects, drawn in its
 * theme, and a frame clock to play an effect on them at.
 *
 * The effects are not here. Each program carries its effect's code, cut from
 * `src/renderables/effects.ts` and the noise it is built from (programs.ts),
 * so what a card runs is the library's code and what is edited there is that
 * code. This file is one of each card's files, as the demo's subjects are
 * (../effects-feel/subjects.ts), so it imports the library by its published
 * names.
 */

import { Animation, CATPPUCCIN_MOCHA, ColorDepth, ColorSpec, Console, Effected, Group, Live, Padding, RichText, Style, frameRate, systemClock, type ColorRgba, type Effect } from "@promptctl/rich-js";
import { drawnSubject, stripSubject, textSubject, type DrawnSubject } from "../effects-feel/subjects.js";

export { pulsedOn, type DrawnSubject } from "../effects-feel/subjects.js";

/** The theme the subjects are drawn in: the effects-feel demo's first dark one. */
export const THEME = CATPPUCCIN_MOCHA;

/** A program's effect: what `subject` is drawn under, on the effect's own clock from 0. */
export type Make = (subject: DrawnSubject) => Effect;

/** How a program plays: frames a second, how far each moves curve time, and how often a transition starts over. */
export interface Pace {
  readonly fps: number;
  /** Curve time a frame moves, whatever the frame rate: what a curve's `seconds` are measured in. */
  readonly step: number;
  /** Curve time between a transition's starts; a loop never starts over. */
  readonly every: number;
}

export const scene = (make: Make, pace: Pace) => ({ make, pace });

/** Play one scene. A control change reconstructs its derived effects and
 * repaints the current sample, preserving the terminal, time and graph. */
export function play(configure: () => ReturnType<typeof scene>): () => void {
  let { make, pace } = configure();
  const console = new Console({ terminal: THEME });
  const drawnWith = console.options;
  const subjects = [stripSubject(THEME), textSubject(THEME, drawnWith.colorSystem ?? ColorDepth.TRUECOLOR)].map((s) => drawnSubject(s, drawnWith));
  const ink = ColorSpec.fromRgba(THEME.foregroundColor);
  const dim = Style.fromColor(ink).add(Style.parse("dim"));
  const paper = Style.fromColor(ink, ColorSpec.fromRgba(THEME.backgroundColor));

  // Made once: settling a loop's shares is costly, and every frame reads them.
  // A transition starting over is the same effect played again every turn.
  const replayed = (effect: Effect): Effect =>
    Number.isFinite(pace.every)
      ? (drawn) => {
          const once = effect(drawn);
          return Animation.repeat(pace.every, () => once);
        }
      : effect;
  // Observe the exact cell transformation used by the preview. One sample is
  // the largest channel change anywhere on the strip, compared with its base.
  let peak = 0;
  const distance = (a: ColorRgba, b: ColorRgba) =>
    Math.max(Math.abs(a.red - b.red), Math.abs(a.green - b.green), Math.abs(a.blue - b.blue));
  const observed = (effect: Effect): Effect => (drawn) =>
    Animation.map(effect(drawn), (apply) => (look, cell) => {
      const result = apply(look, cell);
      peak = Math.max(peak, distance(look.fg, result.fg), distance(look.bg, result.bg));
      return result;
    });
  const buildEffects = () => subjects.map((s, index) => {
    const effect = replayed(make(s));
    return index === 0 ? observed(effect) : effect;
  });
  let effects = buildEffects();
  const history: string[] = [];
  const levels = "▁▂▃▄▅▆▇█";

  const live = new Live(undefined, { console, altScreen: true, autoRefresh: false });
  // Carried as the last version left it; the first starts at 0.
  const carried = (import.meta.hot?.data["clock"] ?? { frame: 0, t: 0 }) as { frame: number; t: number };
  let { frame, t } = carried;
  import.meta.hot?.accept();
  import.meta.hot?.dispose((data) => {
    data["clock"] = { frame, t };
  });
  const clock = systemClock();
  let lastTick = clock.now();
  let displayed = { frame, t };
  const paint = (sample: typeof displayed): void => {
    const heading = new RichText(`frame ${sample.frame} · curve time ${sample.t.toFixed(2)} · ${pace.fps} fps`, { style: dim, noWrap: true });
    const drawn = subjects.map((s, n) => new Effected(s.renderable, effects[n]!, { key: s.name }).at(sample.t));
    const graph = new RichText(`Strip RGB change  ${history.join("")}  ${history.length ? peak + "/255" : "sampling…"}`, { noWrap: true });
    peak = 0;
    live.update(new Padding(new Group(heading, new RichText(""), ...drawn, graph), [1, 2], { style: paper }), { refresh: true });
  };
  const draw = (): void => {
    lastTick = clock.now();
    displayed = { frame, t };
    paint(displayed);
    history.push(peak === 0 ? "·" : levels[Math.ceil(peak * levels.length / 255) - 1]!);
    if (history.length > 48) history.shift();
    t += pace.step;
    frame += 1;
  };
  live.start();
  let cancel = clock.every(frameRate(pace.fps), draw);
  return () => {
    const previousRate = pace.fps;
    ({ make, pace } = configure());
    effects = buildEffects();
    if (pace.fps !== previousRate) {
      cancel();
      const rate = frameRate(pace.fps);
      cancel = clock.at(lastTick + rate.interval, () => {
        draw();
        cancel = clock.every(rate, draw);
      });
    }
    paint(displayed);
  };
}
