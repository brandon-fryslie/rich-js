import { Animation } from "../../src/core/animation.js";
import { frameRate, systemClock, type Clock } from "../../src/core/clock.js";
import { Console } from "../../src/core/console.js";
import { render, type Renderable } from "../../src/core/protocol.js";
import { RichText } from "../../src/core/text.js";
import { tween } from "../../src/core/tween.js";
import { EASES } from "../../src/core/easing.js";
import { Spinner } from "../../src/renderables/spinner.js";
import { Timeline } from "../../src/core/timeline.js";
import { drawView } from "../../src/core/view.js";
import { App } from "../../src/host/app.js";
import { BrowserTerminalHost } from "../../src/host/terminal-host.js";
import { Live } from "../../src/renderables/live.js";

export const END = 2;
const AMBER = 0.63;
const AMBER_HOLD = 0.45;
const PARK = 1.25;
const EDIT = 0.6;
const REQUEST = 1.55;
const STALL = 0.4;
const RESUME = 1.1;
export const experiments = {
  material: { title: "Spinner · material", moments: [[1, "One second"], [END, "End of recording"]], prompt: 'Play new Spinner("material") at its built-in speed. Follow the band as it fills, slides, and wraps. Lower the host rate to see which frames it skips.' },
  signal: { title: "Held signal", moments: [[AMBER, "Amber begins"], [AMBER + AMBER_HOLD, "Green begins"]], prompt: "A signal holds RED until 0.63 s, shows AMBER until 1.08 s, then holds GREEN. Look for empty space between samples." },
  sweep: { title: "Progress tween", moments: [[PARK, "Tween settles"], [REQUEST, "Manual refresh"]], prompt: "A linear tween advances from 0% to 100% in 1.25 seconds. Double the rate to compare the change between samples." },
  edit: { title: "Silent edit", moments: [[EDIT, "Silent edit"], [REQUEST, "Update burst"]], prompt: "At 0.60 s, someone edits a label without telling the host. At 1.55 s, three update notifications arrive together. Which rows show the edit first?" },
  busy: { title: "Busy host", moments: [[STALL, "Dispatch pauses"], [RESUME, "Dispatch resumes"]], prompt: "The same progress tween runs while dispatch pauses from 0.40 to 1.10 s. Inspect the first frame after the gap and compare elapsed motion with the App tick count." },
} as const;
export type Experiment = keyof typeof experiments;
export type Transport = "deadline" | "display";
export const policies = {
  app: { name: "App · adaptive", about: "The view declares how long its output holds. App schedules the next visible change and sleeps once the scene settles." },
  tick: { name: "App · onTick", about: "A model step runs before each due frame. Extra input can repaint the same step. After a stall, one tick advances the model once." },
  poll: { name: "Live · polling", about: "Periodic sampling discovers unannounced changes to caller state. Discrete animation boundaries can also wake the display between polls." },
  animation: { name: "Live · animation", about: "Interactive Live owns a console region and follows the view’s timing. Replacing its view asks for a presentation even when it was asleep." },
  manual: { name: "App · manual", about: "Startup draws once. With automatic sampling disabled, the caller chooses when to request another frame. Multiple pending refreshes coalesce." },
  file: { name: "Live · file output", about: "A noninteractive sink receives one final frame when the display stops. The scene can change many times before any output is written." },
  offscreen: { name: "drawView · offscreen", about: "The caller supplies the timestamp. This recorder samples at 0, 1 and 2 seconds, and can inspect each sample’s validity without starting a host." },
} as const;
export type Policy = keyof typeof policies;
export interface Sample { time: number; text: string; screen: string; source: string; ticks?: number; validUntil?: number }
export interface Track { policy: Policy; frames: Sample[] }
type FiredBy = "deadline timer" | "display opportunity";

// [LAW:no-ambient-temporal-coupling] Only time delivery is simulated. The
// production hosts decide which callbacks to register, replace or cancel.
class ExperimentClock implements Clock {
  private time = 0;
  source = "startup";
  private readonly waits = new Map<() => void, number>();
  readonly requestFrame?: Clock["requestFrame"];
  constructor(transport: Transport) {
    if (transport === "display") this.requestFrame = (paint) => {
      const next = (Math.floor(this.time * 60 + 1e-9) + 1) / 60;
      return this.wait(next, () => paint(this.time), "display opportunity");
    };
  }
  now = () => this.time;
  private wait(time: number, tick: () => void, source: FiredBy) {
    const fire = () => { this.source = source; tick(); };
    this.waits.set(fire, Math.max(this.time, time));
    return () => { this.waits.delete(fire); };
  }
  at: Clock["at"] = (time, tick) => this.wait(time, tick, "deadline timer");
  every: Clock["every"] = (rate, tick) => {
    let active = true;
    const fire = () => { tick(); if (active) stop = this.at(this.time + rate.interval, fire); };
    let stop = this.at(this.time + rate.interval, fire);
    return () => { active = false; stop(); };
  };
  advance(to: number) {
    while (this.waits.size) {
      const [fire, due] = [...this.waits].sort((a, b) => a[1] - b[1])[0]!;
      if (due > to) break;
      this.time = Math.max(this.time, due);
      this.waits.delete(fire);
      fire();
    }
    this.time = to;
  }
  busyUntil(time: number) { this.time = time; }
}

const word = (s: string) => new RichText(s, { end: "" });
const signal = Animation.sequence(Animation.constant(word("RED")), AMBER,
  Animation.sequence(Animation.constant(word("AMBER")), AMBER_HOLD, Animation.constant(word("GREEN"))));
const spinner = new Spinner("material");
const progress = Animation.map(tween(0, 100, { seconds: PARK, ease: EASES.linear }), value => word(`${Math.round(value)}%`));

async function runTrack(policy: Policy, experiment: Experiment, transport: Transport, fps: number): Promise<Track> {
  const clock = new ExperimentClock(transport);
  const frames: Sample[] = [];
  let label = "Original label";
  let ticks = 0;
  const scene = experiment === "material" ? spinner : experiment === "signal" ? signal
    : experiment === "edit" ? () => word(label) : progress;
  const view: Renderable = { render(options) {
    const segments = [...render(typeof scene === "function" ? scene() : scene, options)];
    const screen = segments.map(s => s.text).join("").trimEnd();
    frames.push({ time: clock.now(), source: clock.source, screen, text: screen.split("\n", 1)[0]!,
      ticks: policy === "tick" ? ticks : undefined });
    return segments;
  } };
  const rate = frameRate(fps);
  let notify: () => void = () => {};
  let stop: () => void = () => {};
  let done: Promise<void> | undefined;
  const snapshot = () => {
    clock.source = "explicit sample";
    const frame = drawView(view, { now: clock.now(), timeline: Timeline.play(0) }, clock, { maxWidth: 30 });
    frames[frames.length - 1]!.validUntil = frame.validUntil;
  };
  if (policy === "offscreen") snapshot();
  else if (policy === "poll" || policy === "animation" || policy === "file") {
    const interactive = policy !== "file";
    const live = new Live(view, { clock, refreshPerSecond: fps, autoRefresh: policy === "animation" ? "animation" : true,
      transient: interactive, console: new Console({ forceInteractive: interactive, forceTerminal: interactive, width: 30,
        environment: { env: {} }, file: { write() {} } }) });
    live.start();
    notify = () => live.update(view);
    stop = () => live.stop();
  } else {
    const subscription = () => ({ dispose() {} });
    const host = new BrowserTerminalHost({ passWheel() {}, terminal: { rows: 8, cols: 30, write() {}, onData: subscription, onResize: subscription } });
    const app = new App({ host, surface: "inline", clock, view, rate, autoRefresh: policy !== "manual",
      onTick: policy === "tick" ? () => { ticks++; } : undefined });
    done = app.run();
    notify = () => app.refresh();
    stop = () => app.stop();
  }

  try {
    if (experiment === "busy" && policy !== "offscreen") {
      clock.advance(STALL);
      clock.busyUntil(RESUME);
    }
    if (experiment === "edit") {
      clock.advance(EDIT);
      label = "Revised label";
    }
    if (policy === "offscreen") { clock.advance(1); snapshot(); }
    clock.advance(REQUEST);
    if (experiment === "edit") { notify(); notify(); notify(); }
    // Give manual mode one deliberate sample in the other experiments.
    else if (policy === "manual") notify();
    clock.advance(END);
    if (policy === "offscreen") snapshot();
  } finally {
    clock.source = "final output";
    stop();
    await done;
  }
  return { policy, frames };
}

export function record(experiment: Experiment, transport: Transport, fps: number): Promise<Track[]> {
  return Promise.all((Object.keys(policies) as Policy[]).map(policy => runTrack(policy, experiment, transport, fps)));
}

/** Run the same held signal on this browser's two real delivery mechanisms. */
export function observeDisplay(observed: (transport: Transport, time: number) => void): () => void {
  const display = systemClock();
  if (!display.requestFrame) throw new Error("This browser does not expose animation frame callbacks.");
  const origin = Timeline.play(display.now());
  const scene = signal;
  const deadline: Clock = { now: display.now, at: display.at, every: display.every };
  const hosts: Live[] = [];
  const stop = () => { for (const host of hosts) host.stop(); };
  try {
    for (const transport of ["deadline", "display"] as const) {
      const view: Renderable = { render(options) {
        const time = options.frame!.time;
        const output = [...render(scene, options)];
        if (time >= AMBER) observed(transport, time);
        return output;
      } };
      const live = new Live(view, {
        clock: transport === "display" ? display : deadline, timeline: origin, autoRefresh: "animation",
        transient: true, console: new Console({ width: 30, forceInteractive: true, forceTerminal: true,
          environment: { env: {} }, file: { write() {} } }),
      });
      hosts.push(live);
      live.start();
    }
  } catch (error) { stop(); throw error; }
  return stop;
}
