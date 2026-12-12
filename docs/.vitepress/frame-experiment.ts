import { Animation } from "../../src/core/animation.js";
import { frameRate, systemClock, type Clock } from "../../src/core/clock.js";
import { Console } from "../../src/core/console.js";
import { render, type Renderable } from "../../src/core/protocol.js";
import { RichText } from "../../src/core/text.js";
import { tween } from "../../src/core/tween.js";
import { EASES } from "../../src/core/easing.js";
import { Group } from "../../src/renderables/group.js";
import { Spinner } from "../../src/renderables/spinner.js";
import { Timeline } from "../../src/core/timeline.js";
import { drawView } from "../../src/core/view.js";
import { App } from "../../src/host/app.js";
import { BrowserTerminalHost } from "../../src/host/terminal-host.js";
import { Live } from "../../src/renderables/live.js";

export const END = 2;
const CAST_OFF = 0.63;
const CROSSING_HOLD = 0.45;
const PARK = 1.25;
const EDIT = 0.6;
const REQUEST = 1.55;
const STALL = 0.4;
const RESUME = 1.1;
export const experiments = {
  voyage: { title: "Ferry underway", moments: [[1, "Mid-crossing"], [END, "Arrival"]], prompt: "Play the crossing. The ferry accelerates away from West Pier and eases into East Pier while the depth sounder scans. Switch between 4 and 30 fps to compare the motion." },
  signal: { title: "Ferry departure", moments: [[CAST_OFF, "Cast off"], [CAST_OFF + CROSSING_HOLD, "Dock at East Pier"]], prompt: "Watch the ferry leave West Pier at 0.63 s and dock at East Pier at 1.08 s. Each position holds until the next departure-board update." },
  sweep: { title: "Harbor crossing", moments: [[PARK, "Ferry docks"], [REQUEST, "Manual refresh"]], prompt: "The ferry travels twelve columns in 1.25 s and docks. Double the rate and compare the distance between samples before and after it arrives." },
  edit: { title: "Silent edit", moments: [[EDIT, "Silent edit"], [REQUEST, "Update burst"]], prompt: "At 0.60 s, dispatch changes the destination without telling the host. At 1.55 s, three update notifications arrive together. Which rows show the edit first?" },
  busy: { title: "Busy host", moments: [[STALL, "Dispatch pauses"], [RESUME, "Dispatch resumes"]], prompt: "The same ferry crosses the harbor while dispatch pauses from 0.40 to 1.10 s. Inspect the first frame after the gap and compare elapsed motion with the App tick count." },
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
// The first line doubles as the compact summary in the policy table.
function ferry(position: number, status: string): RichText {
  const offset = " ".repeat(position);
  return word([
    status,
    "WEST PIER            EAST PIER",
    `   ${offset}  ┌─┐`,
    `   ${offset}┌─┴─┴─┐`,
    `   ${offset}╲_____╱`,
    "══╡≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈╞══",
  ].join("\n"));
}
const departure = Animation.sequence(Animation.constant(ferry(0, "Boarding")), CAST_OFF,
  Animation.sequence(Animation.constant(ferry(7, "Underway")), CROSSING_HOLD, Animation.constant(ferry(15, "Docked"))));
const sweep = Animation.sequence(Animation.continuous((t) => Math.floor(t / PARK * 12)), PARK, Animation.constant(12));

// Both animations are placed in the host's view, so each contributes its
// own frame validity and is sampled on the same timeline as the preview.
const voyage = new Group(
  Animation.map(tween(0, 1, { seconds: 1.75, ease: EASES["ease-in-out"] }), progress =>
    ferry(Math.round(15 * progress), progress === 1 ? "Docked" : `Crossing ${Math.round(progress * 100)}%`)),
  word("\nDepth sounder\n"),
  new Spinner("material"),
);

async function runTrack(policy: Policy, experiment: Experiment, transport: Transport, fps: number): Promise<Track> {
  const clock = new ExperimentClock(transport);
  const frames: Sample[] = [];
  let label = "East Pier";
  let ticks = 0;
  const scene = experiment === "voyage" ? voyage : experiment === "signal" ? departure
    : experiment === "edit" ? () => ferry(0, `Next stop: ${label}`)
    : Animation.map(sweep, (x) => ferry(x, x === 12 ? "Docked" : `Crossing ${x}/12`));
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
      label = "North Quay";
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

/** Run the same ferry departure on this browser's two real delivery mechanisms. */
export function observeDisplay(observed: (transport: Transport, time: number) => void): () => void {
  const display = systemClock();
  if (!display.requestFrame) throw new Error("This browser does not expose animation frame callbacks.");
  const origin = Timeline.play(display.now());
  const scene = departure;
  const deadline: Clock = { now: display.now, at: display.at, every: display.every };
  const hosts: Live[] = [];
  const stop = () => { for (const host of hosts) host.stop(); };
  try {
    for (const transport of ["deadline", "display"] as const) {
      const view: Renderable = { render(options) {
        const time = options.frame!.time;
        const output = [...render(scene, options)];
        if (time >= CAST_OFF) observed(transport, time);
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
