/**
 * effects-feel — the demo body: a powerline strip and a run of text under
 * each effect, and under two loops layered one way and the other, redrawn
 * at the frame rate the run was given.
 *
 * THIS IS A DEMO: the library's effects (`src/renderables/effects.ts`) at
 * any frame rate, color depth and theme, for judging how they feel.
 *
 * [LAW:no-ambient-temporal-coupling] The `App` is the frame owner: it ticks
 * at the run's frame rate and hands each frame its `t`; a `Pace` turns that
 * into the demo's own time, which runs at a rate the keys set and starts over
 * after one cycle of every loop; and the view is a function of that time, the
 * scene the keys chose, and the two transition start times. Every effect
 * below is sampled at whatever time it is handed, so 30 frames a second and
 * one every two seconds run the same code.
 *
 * [LAW:dataflow-not-control-flow] The host is a value: the demo never asks
 * which terminal it is on, and the color depth it is judged at arrives as
 * that host's environment.
 */

import {
  render,
  Animation,
  ATOM_ONE_DARK,
  ATOM_ONE_LIGHT,
  CATPPUCCIN_FRAPPE,
  CATPPUCCIN_LATTE,
  CATPPUCCIN_MACCHIATO,
  CATPPUCCIN_MOCHA,
  CYBERPUNK,
  ColorDepth,
  DRACULA,
  FLEXOKI,
  GRUVBOX,
  MONOKAI,
  NORD,
  ROSE_PINE,
  ROSE_PINE_DAWN,
  ROSE_PINE_MOON,
  SOLARIZED_DARK,
  SOLARIZED_LIGHT,
  TOKYO_NIGHT,
  ColorSpec,
  Console,
  Effected,
  drawnOf,
  Group,
  Padding,
  RichText,
  Style,
  contrastRatio,
  Timeline,
  frameRate,
  systemClock,
  type Clock,
  type FrameRate,
  type Unsubscribe,
  type Effect,
  type Renderable,
  type RenderOptions,
  Segment,
  type TerminalTheme,
  EFFECT_CATALOGUE,
  EFFECT_LIGHTS,
  LOOP_LIGHTS,
  layered,
  pulse,
  type Curve,
  type Transition,
  type LoopName,
  type TransitionName,
} from "../../src/index.js";
import { App, hostEnvironment, keyName, type TerminalHost } from "../../src/host/index.js";
import { frameClock } from "../_capabilities/frame-clock.js";
import { LOOPS, STEP, TRANSITIONS, depthDrawn, type EffectName } from "./vocabulary.js";
import type { NamedCurve, Settings } from "./settings.js";
import { drawnSubject, paletteRgba, pulsedOn, stripSubject, textSubject, type DrawnSubject, type Subject } from "./subjects.js";

/**
 * The bundled themes a run can be drawn in, in the order the theme keys walk
 * them. A run starts on the first of its ground.
 */
export const THEMES: readonly TerminalTheme[] = [
  CATPPUCCIN_MOCHA, CATPPUCCIN_LATTE, CATPPUCCIN_MACCHIATO, CATPPUCCIN_FRAPPE,
  TOKYO_NIGHT, NORD, DRACULA, GRUVBOX, MONOKAI, ROSE_PINE, ROSE_PINE_MOON, ROSE_PINE_DAWN,
  SOLARIZED_DARK, SOLARIZED_LIGHT, ATOM_ONE_DARK, ATOM_ONE_LIGHT, FLEXOKI, CYBERPUNK,
];

/** The frame rates the fps keys step through, slowest first. */
const FPS_STEPS = [0.5, 1, 2, 5, 10, 15, 30] as const;

/** How far the rate keys scale `STEP`, ×2 a press. */
const RATE_RANGE = [1 / 8, 16] as const;

/**
 * How far the magnitude keys scale every loop's swing — the flags' swing is
 * ×1 — a quarter a press, within these. A swing that is a mix toward a light
 * stops at 1, the light itself.
 */
const MAGNITUDE = { step: 0.25, range: [0.25, 4] } as const;

/** A loop's `curve` with its swing at `magnitude` times its own. */
export function magnified<C extends Curve>(curve: C, magnitude: number): C {
  return { ...curve, swing: Math.min(1, curve.swing * magnitude) };
}

/** `curves` with every loop's swing at `magnitude` times the flags'. */
function magnifiedLoops(curves: Settings["curves"], magnitude: number): Settings["curves"] {
  return { ...curves, ...Object.fromEntries(LOOPS.map((loop) => [loop, magnified(curves[loop], magnitude)])) };
}

/** How long a slice of contrast measuring may hold the event loop, in seconds: well inside a frame at 30 fps. */
const MEASURE_SLICE = 0.008;

/**
 * How a looping effect's worst contrast is measured: over `periods` of it — no
 * loop repeats exactly, so one period is only a slice of the states it reaches
 * — at `samples` moments each.
 */
export interface ContrastSampling {
  readonly periods: number;
  readonly samples: number;
}

/** What the demo measures with; `runDemo` takes another so a test need not draw every moment. */
const CONTRAST: ContrastSampling = { periods: 8, samples: 60 };

/** Two loops layered, the first under the second. */
type Order = readonly [under: LoopName, over: LoopName];
/** An order's name, and its row's label: its loops, under first. */
type OrderName = `${LoopName} · ${LoopName}`;
const orderName = ([under, over]: Order): OrderName => `${under} · ${over}`;

/**
 * Two loops layered one way and then the other: the light painted last tints
 * a cell both light, so the order shows. Two loops casting lights of their
 * own — tide's moon and ember's coals — are where it shows plainest.
 */
const PAIR: Order = ["tide", "ember"];
const ORDERS: readonly Order[] = [PAIR, [PAIR[1], PAIR[0]]];

/** An element's name for `Effected`. No curve here reads a cell's seed: a subject's `z` keeps it apart. */
const seedKey = (drawing: EffectName | OrderName, subject: Subject): string => `${drawing}:${subject.name}`;

/** `sampling.samples` moments a period, evenly across `sampling.periods` periods of `seconds`. */
function sampled(seconds: number, sampling: ContrastSampling): number[] {
  return Array.from({ length: sampling.periods * sampling.samples }, (_, i) => (i / sampling.samples) * seconds);
}

/**
 * The worst contrast between words and their ground over every frame `draw`
 * makes at each of `times`, read off what the frame draws its words in as the
 * wire writes it (`drawnOf`). Yields after each frame, so a caller can spread
 * the hundreds of frames a loop is measured over across its own frames
 * instead of holding one.
 */
function* worstContrast(
  subjects: readonly DrawnSubject[],
  draw: (subject: DrawnSubject, t: number) => Iterable<Segment>,
  times: readonly number[],
  theme: TerminalTheme,
): Generator<void, number> {
  let worst = Number.POSITIVE_INFINITY;
  for (const subject of subjects) {
    for (const t of times) {
      const { pairs } = drawnOf(draw(subject, t), subject.options.colorSystem ?? ColorDepth.TRUECOLOR, { terminal: theme, key: subject.name });
      worst = Math.min(worst, ...pairs.map(({ fg, bg }) => contrastRatio(fg, bg)));
      yield;
    }
  }
  return worst;
}

/** `steps` run to its end, a slice of `budget` seconds on `clock` at a time, between the frames. */
function spread(steps: Generator<void>, clock: Clock, budget: number): Unsubscribe {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slice = (): void => {
    const until = clock.now() + budget;
    while (clock.now() < until) if (steps.next().done) return;
    timer = setTimeout(slice);
  };
  slice();
  return () => clearTimeout(timer);
}


/**
 * Everything a theme decides: the subjects drawn in it, each loop settled on
 * their colors, the contrast each loop was measured at, and the styles of
 * the lines around them. Built once per theme, so each loop's effect settles
 * its shares on the first frame and reads them on every frame after, until
 * the keys choose another theme.
 * Measuring the contrast costs more still — hundreds of frames a loop — so
 * `contrast` says it is being measured until `measure`, run between the
 * frames, has filled each loop's line in.
 */
interface Scene {
  readonly theme: TerminalTheme;
  readonly ink: ColorSpec;
  readonly paper: ColorSpec;
  readonly quiet: Style;
  readonly heading: Style;
  readonly subjects: readonly DrawnSubject[];
  readonly loops: Record<LoopName, (subject: DrawnSubject) => Effect>;
  readonly transitions: Record<TransitionName, (subject: DrawnSubject) => Transition>;
  readonly contrast: Record<LoopName, string>;
  readonly measure: () => Generator<void>;
  /** The curves it was built with: the flags', at the magnitude on show. */
  readonly curves: Settings["curves"];
  /** `ORDERS`, each layered from this scene's own loops. */
  readonly orders: readonly { readonly order: Order; readonly effect: (subject: DrawnSubject) => Effect }[];
}

function scene(theme: TerminalTheme, drawnAt: RenderOptions, curves: Settings["curves"], sampling: ContrastSampling): Scene {
  const drawnWith = { ...drawnAt, terminal: theme };
  const ink = ColorSpec.fromRgba(theme.foregroundColor);
  const paper = ColorSpec.fromRgba(theme.backgroundColor);
  const quiet = Style.fromColor(ColorSpec.fromRgba(paletteRgba(theme, "foreground-muted")));
  const heading = Style.fromColor(ink).add(Style.parse("bold"));
  const depth = drawnWith.colorSystem ?? ColorDepth.TRUECOLOR;
  const subjects = [stripSubject(theme), textSubject(theme, depth)].map((s) => drawnSubject(s, drawnWith));

  // Each effect as the catalogue makes it, at the flags' curve, on the whole
  // subject — but a pulse, which breathes the subject's chosen elements, each
  // lit on its own (`pulsedOn`). Made once per scene: settling a loop's shares
  // is costly, and a transition is drawn at the time since it began.
  const perSubject = <Made>(make: (s: DrawnSubject) => Made): ((subject: DrawnSubject) => Made) => {
    const built = new Map(subjects.map((s) => [s, make(s)]));
    return (s) => built.get(s)!;
  };
  const each = <Name extends EffectName, Made>(names: readonly Name[], make: (name: Name, s: DrawnSubject) => Made) =>
    Object.fromEntries(names.map((name) => [name, perSubject((s) => make(name, s))])) as Record<Name, (subject: DrawnSubject) => Made>;
  const loops = each(LOOPS, (name, s) =>
    name === "pulse" ? pulsedOn(s, (z) => pulse(curves.pulse, EFFECT_LIGHTS[LOOP_LIGHTS.pulse], z)) : EFFECT_CATALOGUE.loops[name](s, curves[name]),
  );
  const transitions = each(TRANSITIONS, (name, s) => EFFECT_CATALOGUE.transitions[name](s, curves[name]));
  const orders = ORDERS.map((order) => ({ order, effect: perSubject((s) => layered(...order.map((loop) => loops[loop](s)))) }));

  // With no color drawn there is no contrast to read: every effect is the
  // identity, and every cell is the terminal's own ink on its own ground.
  const none = drawnWith.colorSystem === null;
  const contrast = Object.fromEntries(LOOPS.map((loop) => [loop, none ? "no color drawn" : "measuring contrast…"])) as Record<LoopName, string>;
  const ratio = (r: number): string => `${r.toFixed(2)}:1`;
  function* measure(): Generator<void> {
    if (none) return;
    const rest = ratio(yield* worstContrast(subjects, (s) => s.renderable.render(s.options), [0], theme));
    for (const loop of LOOPS) {
      const under = (s: DrawnSubject, at: number) =>
        new Effected(s.renderable, loops[loop](s), { key: seedKey(loop, s) }).at(at).render(s.options);
      const worst = yield* worstContrast(subjects, under, sampled(curves[loop].seconds, sampling), theme);
      contrast[loop] = `worst contrast ${ratio(worst)} over ${sampling.periods * curves[loop].seconds}s (at rest ${rest})`;
    }
  }
  return { theme, ink, paper, quiet, heading, subjects, loops, transitions, contrast, measure, curves, orders };
}

/** `renderable` drawn on `terminal`: how one app shows the terminal the keys chose, where a program names its terminal once on its `App`. */
const drawnOn = (terminal: TerminalTheme, renderable: Renderable): Renderable => ({
  render: (options) => render(renderable, { ...options, terminal }),
});

/**
 * The demo's own time: a `Timeline` over the frame count, `step` designed
 * seconds a frame — so a change of step bends the time from that frame and
 * never jumps it, and a pause holds it — running on without end, since no
 * loop ever comes back round and a time wound back would jump every one of
 * them. What comes round is the `cycle`: one full pass of every loop,
 * counted so the transitions can replay at each.
 */
class Pace {
  private timeline: Timeline;
  // Every timeline the pace has run on, so the frame a cycle began on is
  // known even when the step has changed since.
  private readonly past: Timeline[] = [];

  constructor(frame: number, step: number, private readonly cycle: number) {
    this.timeline = Timeline.play(frame, step);
  }

  /** The frames since the cycle `at(frame)` is in began, whatever steps it was run at; a pause's frames count. */
  framesIn(frame: number): number {
    const { began } = this.at(frame);
    const played = [...this.past, this.timeline].filter((s) => s.playing);
    const into = [...played].reverse().find((s) => s.time <= began) ?? played[0]!;
    return frame - Math.round(into.origin + (began - into.time) / into.rate);
  }

  /** The demo time at `frame`, which cycle it is in (from 0), and when that cycle began. */
  at(frame: number): { t: number; cycle: number; began: number } {
    const t = Timeline.at(this.timeline, frame);
    const cycle = Math.floor(t / this.cycle);
    return { t, cycle, began: cycle * this.cycle };
  }

  /** `at(frame)` as a bare time. */
  now(frame: number): number {
    return this.at(frame).t;
  }

  /** How many frames one cycle takes at the current step. */
  get frames(): number {
    return Math.ceil(this.cycle / this.timeline.rate);
  }

  get paused(): boolean {
    return !this.timeline.playing;
  }

  /** From `frame` on, each frame moves demo time by `step`. */
  set(frame: number, step: number): void {
    this.move(Timeline.withRate(this.timeline, frame, step));
  }

  /** Held from `frame` on if it was running, running from it if it was held. */
  toggle(frame: number): void {
    this.move(this.paused ? Timeline.resume(this.timeline, frame) : Timeline.pause(this.timeline, frame));
  }

  private move(next: Timeline): void {
    this.past.push(this.timeline);
    this.timeline = next;
  }
}

export interface DemoHandle {
  /** Resolves once the demo has stopped and handed the terminal back. */
  readonly done: Promise<void>;
}

export function runDemo(host: TerminalHost, settings: Settings, sampling: ContrastSampling = CONTRAST): DemoHandle {
  // What the frames are drawn with, asked of the host the app paints on.
  const drawnWith = new Console({ environment: hostEnvironment(host) }).options;
  // [LAW:no-silent-failure] A run judged at one depth and drawn at another is
  // a run judged on nothing; the heading names `settings.depth` because this
  // is what makes it true. (The first sign-off ran at 16 colors this way.)
  const resolved = drawnWith.colorSystem;
  if (resolved !== depthDrawn(settings.depth)) {
    const name = resolved === null ? "none" : resolved === undefined ? "nothing" : ColorDepth[resolved];
    throw new Error(`asked for ${settings.depth} but the terminal resolved ${name}`);
  }
  // A sampling with no moments leaves a loop's worst contrast at infinity, which the heading would state as a measurement.
  if (!(sampling.periods > 0 && sampling.samples > 0)) {
    throw new RangeError(`contrast sampling needs periods and samples above 0, got ${JSON.stringify(sampling)}`);
  }
  const { curves } = settings;

  // [LAW:no-ambient-temporal-coupling] The app owns the frames and hands each
  // its number; the pace turns it into the demo's time, and a replay starts
  // at the demo time it was asked at. One cycle is the longest loop's period:
  // by then every loop has shown a full pass and both transitions have
  // settled. The system clock is read for one thing only: how long a slice
  // of contrast measuring has held the event loop.
  const clock = systemClock();
  const frames = frameClock(clock);

  // The scene on show — a theme at a magnitude — its contrast measured
  // between the frames: a frame is never held for it, and a scene chosen
  // while the last one was still being measured stops that measurement
  // where it was.
  let at = THEMES.findIndex((theme) => theme.palette.dark === (settings.ground === "dark"));
  let magnitude = 1;
  let shown: Scene;
  let stopMeasuring: Unsubscribe = () => {};
  const show = (): void => {
    stopMeasuring();
    shown = scene(THEMES[at]!, drawnWith, magnifiedLoops(curves, magnitude), sampling);
    stopMeasuring = spread(shown.measure(), clock, MEASURE_SLICE);
  };
  show();
  const cycle = Math.max(...LOOPS.map((loop) => curves[loop].seconds), curves.fade.seconds, curves.dissolve.seconds);
  let rate = 1;
  let fps: FrameRate = frameRate(settings.fps);
  const pace = new Pace(frames.now(), STEP * rate, cycle);
  // When each transition was last replayed by its key.
  let fadePressed = 0;
  let dissolvePressed = 0;

  const describe = (name: EffectName, curve: NamedCurve): string =>
    `${name.padEnd(9)} ${curve.seconds}s · ${curve.easeName} · swing ${curve.swing}`;

  /** The subjects under `effect` at `t`, under a line saying what it is. */
  const drawnUnder = (t: number, label: string, key: EffectName | OrderName, effect: (subject: DrawnSubject) => Effect): Renderable[] => [
    new RichText(label, { style: shown.quiet, noWrap: true }),
    ...shown.subjects.map((s) => new Effected(s.renderable, effect(s), { key: seedKey(key, s) }).at(t)),
  ];
  const row = (t: number, name: EffectName, status: string, effect: (subject: DrawnSubject) => Effect): Renderable[] =>
    drawnUnder(t, `${describe(name, shown.curves[name])}   ${status}`, name, effect);

  /**
   * A transition's row, `t` into it: each subject under its own, as the
   * catalogue makes it at the flags' curve, running until every one is done.
   */
  const transitionRow = (t: number, name: TransitionName, key: string): Renderable[] => {
    const made = shown.transitions[name];
    const status = shown.subjects.every((s) => made(s).done(t)) ? `done — ${key} replays` : "running";
    return row(t, name, status, (s) => made(s).effect);
  };

  // The frame number is the app's time: its clock counts frames. Each
  // transition runs from the later of its cycle's start and its key.
  const view = Animation.map(Animation.time(), (frame): Renderable => {
    const { t, cycle: nth, began } = pace.at(frame);
    const { theme, loops, contrast } = shown;
    return drawnOn(theme, new Padding(
      new Group(
        new RichText(
          `effects feel · ${fps.perSecond} fps · rate ×${rate}${pace.paused ? " (paused)" : ""} · magnitude ×${magnitude} · ${settings.depth} · ${theme.palette.name} (${theme.palette.dark ? "dark" : "light"}) · cycle ${nth + 1} · frame ${pace.framesIn(frame)} of ${pace.frames}`,
          { style: shown.heading, noWrap: true },
        ),
        new RichText("f fade-in · d dissolve · n/p theme · </> fps · -/+ rate · space pauses · [/] magnitude · q quits", { style: shown.quiet, noWrap: true }),
        // One blank line between the sections, and none inside one: the
        // frame fits a 40-row terminal.
        new RichText(""),
        ...LOOPS.flatMap((loop) => row(t, loop, contrast[loop], loops[loop])),
        new RichText(""),
        ...shown.orders.flatMap(({ order, effect }) => drawnUnder(t, `${orderName(order).padEnd(13)} layered, ${order[1]} painted on top`, orderName(order), effect)),
        new RichText(""),
        ...transitionRow(t - Math.max(began, fadePressed), "fade", "f"),
        ...transitionRow(t - Math.max(began, dissolvePressed), "dissolve", "d"),
      ),
      [1, 2],
      { style: Style.fromColor(shown.ink, shown.paper) },
    ));
  });

  const app = new App({ host, surface: "alternate", view, clock: frames, rate: fps });

  // [LAW:dataflow-not-control-flow] Each key is a row in this table; a key
  // not in it does nothing.
  const replay = (): number => {
    app.refresh();
    return pace.now(frames.now());
  };
  const theme = (step: number): void => {
    at = (at + step + THEMES.length) % THEMES.length;
    show();
    app.refresh();
  };
  const magnify = (step: number): void => {
    const next = Math.min(Math.max(magnitude + step * MAGNITUDE.step, MAGNITUDE.range[0]), MAGNITUDE.range[1]);
    if (next === magnitude) return;
    magnitude = next;
    show();
    app.refresh();
  };
  const stepFps = (step: number): void => {
    // The next step beyond the current rate in the direction pressed, so a
    // rate between two steps reaches both of its neighbours.
    const beyond = step > 0 ? FPS_STEPS.find((f) => f > fps.perSecond) : [...FPS_STEPS].reverse().find((f) => f < fps.perSecond);
    if (beyond === undefined) return;
    fps = frameRate(beyond);
    app.rate = fps;
    app.refresh();
  };
  const scaleRate = (by: number): void => {
    rate = Math.min(Math.max(rate * by, RATE_RANGE[0]), RATE_RANGE[1]);
    pace.set(frames.now(), STEP * rate);
    app.refresh();
  };
  const pause = (): void => {
    pace.toggle(frames.now());
    app.refresh();
  };
  const keys: Record<string, () => void> = {
    f: () => (fadePressed = replay()),
    d: () => (dissolvePressed = replay()),
    n: () => theme(1),
    p: () => theme(-1),
    ">": () => stepFps(1),
    ".": () => stepFps(1),
    "<": () => stepFps(-1),
    ",": () => stepFps(-1),
    "+": () => scaleRate(2),
    "=": () => scaleRate(2),
    "-": () => scaleRate(0.5),
    " ": pause,
    "]": () => magnify(1),
    "[": () => magnify(-1),
    q: () => app.stop(),
  };
  app.onKey((press) => keys[keyName(press)]?.());

  const done = app.run().finally(stopMeasuring);
  return { done };
}
