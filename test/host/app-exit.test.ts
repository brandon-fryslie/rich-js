/**
 * Contract of an app's exit: whatever a step of the hand-back throws, every
 * other step still runs, the terminal is released, and what was thrown
 * reaches `run`'s caller (or, as the program ends, the host's exit handler)
 * after the release, not in place of it. An exit asked from inside a frame —
 * a view, an `onPaint` handler — hands the terminal back, and the frame that
 * asked is not painted after it.
 *
 * [LAW:behavior-not-structure] Driven through an `App` on a scripted host,
 * with a host method made to throw where a real terminal's could (a write to
 * a stdout whose reader has gone): what is asserted is the terminal's state
 * and what `run` settles with.
 */

import { describe, expect, it } from "vitest";
import xterm from "@xterm/headless";

import { App } from "../../src/host/app.js";
import { RichText } from "../../src/core/text.js";
import { RenderWriteError } from "../../src/core/state.js";
import { declareCapabilities, type TerminalSend } from "../../src/core/terminal-capabilities.js";
import { frameRate, type Clock } from "../../src/core/clock.js";
import { Timeline } from "../../src/core/timeline.js";
import { Animation } from "../../src/core/animation.js";
import { Segment } from "../../src/core/segment.js";
import { afterPass, type RenderOptions } from "../../src/core/protocol.js";
import { fakeClock } from "../core/fake-clock.js";
import { scriptedHost, type ScriptedHost } from "./scripted-host.js";

const ESC = "\x1b";
const ST = `${ESC}\\`;
const ALT_OFF = `${ESC}[?1049l`;
// The first byte of the mode-off write the hand-back makes: focus reports off.
const MODE_OFF = `${ESC}[?1004l`;
const KITTY = { terminalFeatures: { capabilities: declareCapabilities([], "kitty") } } as const;
// A terminal that shows a progress indicator (OSC 9;4).
const ITERM2 = { terminalFeatures: { capabilities: declareCapabilities([], "iterm2") } } as const;
const PROGRESS = `${ESC}]9;4;`;
const SYNC_END = `${ESC}[?2026l`;

// A view that moves every moment, so the app's clock is ticking while it shows.
const moving = Animation.map(Animation.time(), (t) => new RichText(`t=${t}`, { end: "" }));

// `clock` with every timer's cancel throwing `error`.
const cancelThrows = (clock: Clock, error: Error): Clock => ({
  now: () => clock.now(),
  every: (rate, tick) => {
    clock.every(rate, tick);
    return () => {
      throw error;
    };
  },
  at: (time, tick) => {
    clock.at(time, tick);
    return () => {
      throw error;
    };
  },
});

// A later task: what `refresh` paints in.
const nextTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

// The host with one of its methods replaced.
const with_ = (host: ScriptedHost, overrides: Partial<ScriptedHost>): ScriptedHost => ({ ...host, ...overrides });

// A host whose write of the hand-back's mode-offs throws `error`.
const modeOffThrows = (host: ScriptedHost, error: Error): ScriptedHost =>
  with_(host, {
    write(data) {
      if (typeof data === "string" && data.includes(MODE_OFF)) throw error;
      host.write(data);
    },
  });

// A view that draws `FRAME <n>`, calling `on(n)` as it draws frame n.
function counted(on: (n: number) => void): () => RichText {
  let n = 0;
  return () => {
    n += 1;
    on(n);
    return new RichText(`FRAME ${n}`, { end: "" });
  };
}

describe("an exit undo that throws", () => {
  it("still releases raw mode, stops the host and rejects run with what it threw", async () => {
    const base = scriptedHost();
    const failed = new Error("EPIPE");
    const host = modeOffThrows(base, failed);
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    const done = app.run();
    app.stop();
    await expect(done).rejects.toBe(failed);
    expect(base.output()).toContain(ALT_OFF);
    expect(base.raw()).toBe(false);
    expect(base.started()).toBe(false);
  });

  it("reaches run's caller after the release, not in place of it", async () => {
    const base = scriptedHost();
    const host = modeOffThrows(base, new Error("EPIPE"));
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    const done = app.run();
    app.stop();
    const atRejection = await done.then(
      () => "resolved",
      () => ({ raw: base.raw(), started: base.started() }),
    );
    expect(atRejection).toEqual({ raw: false, started: false });
  });

  it("from the host's stop still releases raw mode, and run rejects with it", async () => {
    const base = scriptedHost();
    const failed = new Error("stop failed");
    const host = with_(base, {
      stop() {
        throw failed;
      },
    });
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    const done = app.run();
    app.stop();
    await expect(done).rejects.toBe(failed);
    expect(base.raw()).toBe(false);
  });

  it("from one unsubscribe still releases the others", async () => {
    const base = scriptedHost();
    const failed = new Error("unsubscribe failed");
    let resizeReleased = false;
    const host = with_(base, {
      onData(handler) {
        base.onData(handler);
        return () => {
          throw failed;
        };
      },
      onResize(handler) {
        const unsubscribe = base.onResize(handler);
        return () => {
          resizeReleased = true;
          unsubscribe();
        };
      },
    });
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    const done = app.run();
    app.stop();
    await expect(done).rejects.toBe(failed);
    expect(resizeReleased).toBe(true);
    expect(base.raw()).toBe(false);
  });

  it("with another, rejects run with an AggregateError holding both in the order thrown", async () => {
    const base = scriptedHost();
    const modeOff = new Error("EPIPE");
    const stop = new Error("stop failed");
    const host = with_(modeOffThrows(base, modeOff), {
      stop() {
        throw stop;
      },
    });
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    const done = app.run();
    app.stop();
    const error: unknown = await done.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors).toEqual([modeOff, stop]);
  });

  it("as the program ends reaches the host's exit handler after the release, and run does not settle", async () => {
    const base = scriptedHost();
    const failed = new Error("EPIPE");
    const host = modeOffThrows(base, failed);
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    let settled = false;
    void app.run().then(
      () => (settled = true),
      () => (settled = true),
    );
    host.exit();
    await nextTask();
    expect(host.exitFailures()).toEqual([failed]);
    expect(base.raw()).toBe(false);
    expect(base.started()).toBe(false);
    expect(settled).toBe(false);
  });
});

describe("an exit asked from inside a frame", () => {
  it("a stop from a view with an outstanding click report hands the terminal back, and run resolves", async () => {
    const host = scriptedHost();
    let stopOn = 0;
    const clock = fakeClock();
    const app: App = new App({ host, surface: "alternate", clock, ...KITTY, view: counted((n) => n === stopOn && app.stop()) });
    const done = app.run();
    const id = app.notify("Done", undefined, { reportClicks: true });
    stopOn = 2;
    app.refresh();
    clock.advance(0);
    await done;
    expect(host.output()).toContain(`${ESC}]99;i=${id}:p=close;${ST}`);
    expect(host.raw()).toBe(false);
    expect(host.started()).toBe(false);
    expect(host.output()).toContain("FRAME 1");
    expect(host.output()).not.toContain("FRAME 2");
  });

  it("a stop from a view paints nothing after the hand-back", async () => {
    const host = scriptedHost();
    const clock = fakeClock();
    const app: App = new App({ host, surface: "alternate", clock, view: counted((n) => n === 2 && app.stop()) });
    const done = app.run();
    app.refresh();
    clock.advance(0);
    await done;
    expect(host.output()).toContain(ALT_OFF);
    expect(host.output()).not.toContain("FRAME 2");
  });

  it("a failure from a view rejects run with it, and its frame is not painted", async () => {
    const host = scriptedHost();
    const failed = new Error("from the view");
    const clock = fakeClock();
    const app: App = new App({ host, surface: "alternate", clock, view: counted((n) => n === 2 && app.fail(failed)) });
    const done = app.run();
    app.refresh();
    clock.advance(0);
    await expect(done).rejects.toBe(failed);
    expect(host.raw()).toBe(false);
    expect(host.output()).not.toContain("FRAME 2");
  });

  it("a suspend from a view hands the terminal back, its click reports withdrawn, and the resume repaints", async () => {
    const host = scriptedHost();
    let suspended: Promise<void> | undefined;
    let suspendOn = 0;
    const clock = fakeClock();
    const app: App = new App({ host, surface: "alternate", clock, ...KITTY, view: counted((n) => n === suspendOn && (suspended = app.suspend())) });
    const done = app.run();
    const id = app.notify("Done", undefined, { reportClicks: true });
    suspendOn = 2;
    app.refresh();
    clock.advance(0);
    await nextTask();
    expect(host.suspends()).toBe(1);
    expect(host.raw()).toBe(false);
    expect(host.output()).toContain(`${ESC}]99;i=${id}:p=close;${ST}`);
    expect(host.output()).not.toContain("FRAME 2");
    host.resume();
    await suspended;
    expect(host.output()).toContain("FRAME 3");
    app.stop();
    await done;
  });

  it("the program ending from a view hands the terminal back and paints nothing after it", async () => {
    const host = scriptedHost();
    const clock = fakeClock();
    const app: App = new App({ host, surface: "alternate", clock, view: counted((n) => n === 2 && host.exit()) });
    void app.run();
    app.refresh();
    clock.advance(0);
    await nextTask();
    expect(app.phase).toBe("stopped");
    expect(host.raw()).toBe(false);
    expect(host.output()).toContain(ALT_OFF);
    expect(host.output()).not.toContain("FRAME 2");
  });

  it("a stop from an onPaint handler is the last handler called", async () => {
    const host = scriptedHost();
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    let later = 0;
    app.onPaint(() => app.stop());
    app.onPaint(() => void (later += 1));
    await app.run();
    expect(later).toBe(0);
  });

  it.each<[string, (app: App) => void]>([
    ["terminal", (app) => (app.terminal = app.terminal)],
    ["terminalFeatures", (app) => (app.terminalFeatures = app.terminalFeatures)],
    ["timeline", (app) => (app.timeline = app.timeline)],
    ["rate", (app) => (app.rate = frameRate(10))],
    ["pointerShape", (app) => (app.pointerShape = "pointer")],
    ["chrome", (app) => (app.chrome = { title: "x" })],
    // A guard: the console already refused this one.
    ["notify", (app) => void app.notify("x")],
  ])("%s, set from a view, is refused as a write in a render pass", async (_, write) => {
    const host = scriptedHost();
    const clock = fakeClock();
    const app: App = new App({ host, surface: "alternate", clock, view: counted((n) => n === 2 && write(app)) });
    const done = app.run();
    app.refresh();
    clock.advance(0);
    await expect(done).rejects.toBeInstanceOf(RenderWriteError);
    expect(host.raw()).toBe(false);
  });
});

describe("a setter called from the send log as it hears a frame", () => {
  // The ticket's repro through the road a program takes
  // (rich-control-codes-xh4n.6ch.rgt): the first value is committed with the
  // first frame, and the handler hearing it sets the second.
  it.each<[string, (app: App, value: string) => void, string, string]>([
    ["pointerShape", (app, value) => (app.pointerShape = value as "text"), `${ESC}]22;text${ST}`, `${ESC}]22;crosshair${ST}`],
    ["chrome", (app, value) => (app.chrome = { title: value }), "first-title", "second-title"],
  ])("%s: the second value follows the frame, and the app believes what the wire shows", async (_, set, first, second) => {
    const host = scriptedHost();
    const values = (marker: string): string => (marker.startsWith(ESC) ? marker.slice(`${ESC}]22;`.length, -ST.length) : marker);
    let settled = false;
    const app: App = new App({
      host,
      surface: "alternate",
      clock: fakeClock(0),
      view: new RichText("frame", { end: "" }),
      terminalFeatures: {
        capabilities: declareCapabilities([], "kitty"),
        onSend: (send) => {
          // Once only: setting the first value again below is heard too.
          if (settled || !send.bytes?.includes(first)) return;
          settled = true;
          set(app, values(second));
        },
      },
    });
    set(app, values(first));
    const done = app.run();
    await nextTask();
    const wire = host.output();
    // The frame's write is its synchronized rows, then its declarations.
    expect(wire.indexOf(first)).toBeGreaterThan(wire.lastIndexOf(SYNC_END));
    expect(wire.indexOf(second)).toBeGreaterThan(wire.indexOf(first));
    const before = wire.length;
    set(app, values(first));
    expect(host.output().slice(before)).toContain(first);
    app.stop();
    await done;
  });
});

describe("a take that fails", () => {
  it("at the host's start ends the app with that error and stops the host", async () => {
    const base = scriptedHost();
    const failed = new Error("start failed");
    let stops = 0;
    const host = with_(base, {
      start() {
        throw failed;
      },
      stop() {
        stops += 1;
        base.stop();
      },
    });
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    await expect(app.run()).rejects.toBe(failed);
    expect(stops).toBe(1);
    expect(app.phase).toBe("stopped");
  });

  it("at a subscription releases the subscriptions made before it", async () => {
    const base = scriptedHost();
    const failed = new Error("onResize failed");
    let dataReleased = false;
    const host = with_(base, {
      onData(handler) {
        const unsubscribe = base.onData(handler);
        return () => {
          dataReleased = true;
          unsubscribe();
        };
      },
      onResize() {
        throw failed;
      },
    });
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    await expect(app.run()).rejects.toBe(failed);
    expect(dataReleased).toBe(true);
    expect(base.started()).toBe(false);
  });

  it("on resume ends the app with that error and stops the host", async () => {
    const base = scriptedHost();
    const failed = new Error("raw mode failed");
    let resumed = false;
    const host = with_(base, {
      setRawMode(next) {
        if (next && resumed) throw failed;
        base.setRawMode(next);
      },
    });
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    const done = app.run();
    const suspended = app.suspend();
    resumed = true;
    host.resume();
    await suspended;
    await expect(done).rejects.toBe(failed);
    expect(base.raw()).toBe(false);
    expect(base.started()).toBe(false);
  });
});

describe("a suspend that fails", () => {
  it("in its hand-back ends the app with the error and never suspends", async () => {
    const base = scriptedHost();
    const failed = new Error("EPIPE");
    const host = modeOffThrows(base, failed);
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    const done = app.run();
    await app.suspend();
    await expect(done).rejects.toBe(failed);
    expect(base.suspends()).toBe(0);
    expect(base.raw()).toBe(false);
    expect(base.started()).toBe(false);
  });

  it("in the host's suspend ends the app with that error", async () => {
    const base = scriptedHost();
    const failed = new Error("SIGTSTP failed");
    const host = with_(base, {
      suspend: () => Promise.reject(failed),
    });
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    const done = app.run();
    await app.suspend();
    await expect(done).rejects.toBe(failed);
    expect(base.started()).toBe(false);
  });
});

describe("an exit outside the hand-back's list", () => {
  it("a clock whose cancel throws still releases raw mode, stops the host and rejects run with it", async () => {
    const base = scriptedHost();
    const failed = new Error("cancel");
    const app = new App({ host: base, surface: "alternate", clock: cancelThrows(fakeClock(0), failed), rate: frameRate(30), view: moving });
    const done = app.run();
    app.stop();
    await expect(done).rejects.toBe(failed);
    expect(base.raw()).toBe(false);
    expect(base.started()).toBe(false);
  });

  it("a clock that refuses a requested playback timer ends the app with that error", async () => {
    const base = scriptedHost();
    const failed = new Error("no timers");
    const clock: Clock = { ...fakeClock(0), at: () => { throw failed; } };
    const app = new App({ host: base, surface: "alternate", clock, rate: frameRate(30), view: moving });
    await expect(app.run()).rejects.toBe(failed);
    expect(base.raw()).toBe(false);
    expect(base.started()).toBe(false);
  });

  it.each(["resume", "set rate"])("hands back the terminal if %s cannot start playback", async (request) => {
    const host = scriptedHost();
    const failed = new Error("no timers");
    const base = fakeClock();
    let refuse = false;
    const clock: Clock = { ...base, at: (time, tick) => {
      if (refuse) throw failed;
      return base.at(time, tick);
    } };
    const paused = request === "resume";
    const app = new App({
      host, surface: "alternate", clock, view: moving,
      timeline: paused ? Timeline.pause(Timeline.play(0), 0) : Timeline.play(0),
      rate: paused ? frameRate(30) : undefined,
    });
    const done = app.run();
    refuse = true;
    if (paused) app.timeline = Timeline.play(0);
    else app.rate = frameRate(10);
    await expect(done).rejects.toBe(failed);
    expect(host.raw()).toBe(false);
    expect(host.started()).toBe(false);
  });

  it("hands back the terminal if changing cadence cannot cancel the timer", async () => {
    const host = scriptedHost();
    const failed = new Error("cancel");
    const clock = fakeClock();
    let samples = 0;
    const app = new App({ host, surface: "alternate", clock: cancelThrows(clock, failed), rate: frameRate(10), view: () => {
      samples++;
      return moving;
    } });
    const done = app.run();
    app.rate = frameRate(20);
    // The replaced timer and its replacement each report their own cancellation.
    await expect(done).rejects.toMatchObject({ errors: [failed, failed] });
    expect(host.raw()).toBe(false);
    expect(host.started()).toBe(false);
    clock.advance(1);
    expect(samples).toBe(1);
  });

  it("a view that stops the app and then throws rejects run with what it threw, never throwing out of run", async () => {
    const host = scriptedHost();
    const failed = new Error("after the stop");
    const app: App = new App({
      host,
      surface: "alternate",
      clock: fakeClock(0),
      view: () => {
        app.stop();
        throw failed;
      },
    });
    let ran: Promise<void> | undefined;
    expect(() => (ran = app.run())).not.toThrow();
    await expect(ran).rejects.toBe(failed);
    expect(host.raw()).toBe(false);
  });

  it("a first frame that fails the app and then throws rejects run with both, the failure first", async () => {
    const host = scriptedHost();
    const first = new Error("failed");
    const late = new Error("then thrown");
    const app: App = new App({
      host,
      surface: "alternate",
      clock: fakeClock(0),
      view: () => {
        app.fail(first);
        throw late;
      },
    });
    const error = await app.run().then(() => undefined, (thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors).toEqual([first, late]);
    expect(host.raw()).toBe(false);
  });

  it("a reattach whose resend throws ends the app with that error", async () => {
    const base = scriptedHost();
    const failed = new Error("EPIPE");
    let broken = false;
    const host = with_(base, {
      write(data) {
        if (broken) throw failed;
        base.write(data);
      },
    });
    const clock = fakeClock();
    const app = new App({ host, surface: "alternate", clock, view: new RichText("hi") });
    const done = app.run();
    broken = true;
    base.resize({ cols: 30, rows: 5 });
    clock.advance(0);
    // The resend's error first, then the hand-back's own writes to the broken output.
    const error = await done.then(() => undefined, (thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors[0]).toBe(failed);
    expect(base.raw()).toBe(false);
    expect(base.started()).toBe(false);
  });

  it("a stop before the run keeps the app from taking the terminal", async () => {
    const host = scriptedHost();
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    app.stop();
    await expect(app.run()).rejects.toThrow(/runs once, and this one is stopped/);
    expect(host.output()).toBe("");
    expect(host.raw()).toBe(false);
  });
});

// The kitty title stack: the push an app's title makes, and its pop.
const TITLE_PUSH = `${ESC}[22;0t`;
const TITLE_POP = `${ESC}[23;0t`;
const count = (text: string, part: string): number => text.split(part).length - 1;

// The send log of a kitty terminal, calling `exit` on the first decision it
// hears once armed.
function exitOnSend(exit: () => void): { features: { capabilities: ReturnType<typeof declareCapabilities>; onSend: () => void }; arm: () => void } {
  let armed = false;
  return {
    features: {
      capabilities: declareCapabilities([], "kitty"),
      onSend: () => {
        if (!armed) return;
        armed = false;
        exit();
      },
    },
    arm: () => (armed = true),
  };
}

// What xterm's model of a `cols` by `rows` terminal shows after `bytes`, every
// line of scrollback and screen, to the last one written.
async function shown(bytes: string, cols: number, rows: number): Promise<string[]> {
  const term = new xterm.Terminal({ cols, rows, allowProposedApi: true });
  await new Promise<void>((resolve) => term.write(bytes, resolve));
  const buffer = term.buffer.active;
  const all = Array.from({ length: buffer.length }, (_, i) => buffer.getLine(i)!.translateToString(true));
  while (all.length > 0 && all.at(-1) === "") all.pop();
  return all;
}

describe("an exit asked from the send log", () => {
  // [LAW:behavior-not-structure] The send log hears a send once its bytes are
  // written, so an exit it asks for follows them: asserted on what the
  // terminal holds after the leave, and how often it was left.
  it("at a frame's first send hands the terminal back once, after the frame, with the title it saved given back", async () => {
    const host = scriptedHost();
    const log = exitOnSend(() => app.stop());
    const app: App = new App({ host, surface: "alternate", clock: fakeClock(0), terminalFeatures: log.features, view: counted(() => {}) });
    app.chrome = { title: "build" };
    log.arm();
    await app.run();
    const out = host.output();
    expect(count(out, ALT_OFF)).toBe(1);
    expect(out.slice(0, out.indexOf(ALT_OFF))).toContain("FRAME 1");
    expect(out.slice(out.indexOf(ALT_OFF))).not.toContain("FRAME");
    expect(count(out, TITLE_PUSH)).toBe(1);
    expect(count(out, TITLE_POP)).toBe(1);
    expect(out.indexOf(TITLE_PUSH)).toBeLessThan(out.indexOf(TITLE_POP));
  });

  it("at a frame's first send is heard after the rest of that frame's sends, so the log hears every send in the order its bytes went out", async () => {
    const host = scriptedHost();
    const heard: string[] = [];
    const log = exitOnSend(() => app.stop());
    const features = { ...log.features, onSend: (send: TerminalSend) => {
      if (send.bytes !== undefined) heard.push(send.bytes);
      log.features.onSend();
    } };
    const app: App = new App({ host, surface: "alternate", clock: fakeClock(0), terminalFeatures: features, view: counted(() => {}) });
    app.chrome = { title: "build" };
    log.arm();
    await app.run();
    const out = host.output();
    // The hand-back's pop is heard, and after the frame's own title.
    expect(heard).toContain(TITLE_POP);
    expect(heard.indexOf(`${ESC}]2;build${ST}`)).toBeLessThan(heard.indexOf(TITLE_POP));
    // Each send heard is found in the output after the one heard before it.
    let from = 0;
    for (const bytes of heard) {
      const at = out.indexOf(bytes, from);
      expect(at, JSON.stringify(bytes)).toBeGreaterThanOrEqual(from);
      from = at + bytes.length;
    }
  });

  it("hears a notification raised at a frame's first send after the rest of that frame's sends, its drawing console sending through the app's one log", async () => {
    const host = scriptedHost();
    const heard: string[] = [];
    let armed = false;
    const app: App = new App({
      host,
      surface: "alternate",
      clock: fakeClock(0),
      terminalFeatures: {
        capabilities: declareCapabilities([], "kitty"),
        onSend: (send: TerminalSend) => {
          if (send.bytes !== undefined) heard.push(send.bytes);
          if (!armed) return;
          armed = false;
          app.notify("Done");
          app.stop();
        },
      },
      view: counted(() => {}),
    });
    // Two declarations, so the frame carries a send after the first.
    app.chrome = { title: "build" };
    app.pointerShape = "pointer";
    armed = true;
    await app.run();
    const out = host.output();
    const notification = heard.find((bytes) => bytes.includes("Done"));
    expect(notification).toBeDefined();
    // The frame's title is heard before the notification raised while it was heard.
    expect(heard.indexOf(`${ESC}]2;build${ST}`)).toBeLessThan(heard.indexOf(notification!));
    // Each send heard is found in the output after the one heard before it.
    let from = 0;
    for (const bytes of heard) {
      const at = out.indexOf(bytes, from);
      expect(at, JSON.stringify(bytes)).toBeGreaterThanOrEqual(from);
      from = at + bytes.length;
    }
  });

  it("that throws at a frame's first send fails the app with it, the terminal handed back once with nothing of the frame after", async () => {
    const host = scriptedHost();
    const failed = new Error("from the send log");
    const log = exitOnSend(() => {
      throw failed;
    });
    const app: App = new App({ host, surface: "alternate", clock: fakeClock(0), terminalFeatures: log.features, view: counted(() => {}) });
    app.chrome = { title: "build" };
    log.arm();
    await expect(app.run()).rejects.toBe(failed);
    const out = host.output();
    expect(count(out, ALT_OFF)).toBe(1);
    expect(out.slice(out.indexOf(ALT_OFF))).not.toContain("FRAME");
    expect(count(out, TITLE_POP)).toBe(1);
  });

  it.each([
    [
      "a pointer shape",
      (app: App): void => {
        app.pointerShape = "pointer";
      },
      `${ESC}]22;pointer${ST}`,
    ],
    [
      "a title",
      (app: App): void => {
        app.chrome = { title: "build" };
      },
      `${ESC}]2;build${ST}`,
    ],
  ] as const)("at the settle of %s hands the terminal back after what it settled, and takes it away", async (_, settle, settled) => {
    const host = scriptedHost();
    const log = exitOnSend(() => app.stop());
    const app: App = new App({ host, surface: "alternate", clock: fakeClock(0), terminalFeatures: log.features, view: new RichText("hi") });
    const done = app.run();
    log.arm();
    settle(app);
    await done;
    const out = host.output();
    expect(count(out, ALT_OFF)).toBe(1);
    expect(out.indexOf(settled)).toBeGreaterThan(-1);
    expect(out.indexOf(settled)).toBeLessThan(out.indexOf(ALT_OFF));
    expect(count(out, TITLE_POP)).toBe(count(out, TITLE_PUSH));
    expect(out.slice(out.indexOf(ALT_OFF))).toContain(settled.includes("]22;") ? `${ESC}]22;default${ST}` : TITLE_POP);
  });

  it("hears a frame whose write throws with each send it carried of unknown arrival, and the app fails with what the write threw", async () => {
    const base = scriptedHost();
    const failed = new Error("EPIPE");
    const host = with_(base, {
      write(data) {
        if (typeof data === "string" && data.includes("FRAME 1")) throw failed;
        base.write(data);
      },
    });
    const decided: TerminalSend[] = [];
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), terminalFeatures: { capabilities: declareCapabilities([], "kitty"), onSend: (send) => void decided.push(send) }, view: counted(() => {}) });
    app.chrome = { title: "build" };
    await expect(app.run()).rejects.toBe(failed);
    const title = `${ESC}]2;build${ST}`;
    const carried = decided.filter((send) => send.bytes === TITLE_PUSH || send.bytes === title);
    expect(carried.map((send) => [send.bytes, send.arrival])).toEqual([
      [TITLE_PUSH, "unknown"],
      [title, "unknown"],
    ]);
    // The push may not have reached the terminal, so its pop is withheld.
    expect(base.output()).not.toContain(TITLE_POP);
  });

  it("suspending inline at a frame's first send resumes painting from the line the hand-back left the cursor on", async () => {
    const host = scriptedHost({ cols: 20, rows: 10 });
    let suspended: Promise<void> | undefined;
    const log = exitOnSend(() => (suspended = app.suspend()));
    const app: App = new App({ host, surface: "inline", clock: fakeClock(0), terminalFeatures: log.features, view: new RichText("A\nB\nC", { end: "" }) });
    app.chrome = { title: "build" };
    log.arm();
    const done = app.run();
    await nextTask();
    expect(host.suspends()).toBe(1);
    const handedBack = host.output();
    host.resume();
    await suspended;
    app.stop();
    await done;
    // The shell's line, printed while the job is suspended, stays where it was.
    const bytes = `${handedBack}$ fg\r\n${host.output().slice(handedBack.length)}`;
    expect(await shown(bytes.replaceAll(/(?<!\r)\n/g, "\r\n"), 20, 10)).toEqual(["A", "B", "C", "$ fg", "A", "B", "C"]);
  });
});

describe("a suspend asked where an exit can follow", () => {
  it("in the host's suspend that throws ends the app with that error", async () => {
    const base = scriptedHost();
    const failed = new Error("EPERM");
    const host = with_(base, {
      suspend: () => {
        throw failed;
      },
    });
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    const done = app.run();
    await app.suspend();
    await expect(done).rejects.toBe(failed);
    expect(app.phase).toBe("stopped");
    expect(base.started()).toBe(false);
  });

  it("stopped from the send log during its hand-back never suspends the job", async () => {
    const host = scriptedHost();
    let suspending = false;
    const app: App = new App({
      host,
      surface: "alternate",
      clock: fakeClock(0),
      terminalFeatures: { capabilities: declareCapabilities([], "kitty"), onSend: () => suspending && app.stop() },
      view: new RichText("hi"),
    });
    const done = app.run();
    // A shape on screen, so the hand-back has something to take away, and logs it.
    app.pointerShape = "pointer";
    suspending = true;
    await app.suspend();
    await done;
    expect(host.suspends()).toBe(0);
    expect(host.raw()).toBe(false);
    expect(host.started()).toBe(false);
  });

  it("from a view, what its frame declares after it is not committed with the resumed frame", async () => {
    const host = scriptedHost();
    let suspended: Promise<void> | undefined;
    let n = 0;
    const clock = fakeClock();
    const app: App = new App({
      host,
      surface: "alternate",
      clock,
      ...ITERM2,
      view: {
        render(options: RenderOptions) {
          n += 1;
          if (n === 2) {
            suspended = app.suspend();
            afterPass(() => options.declare?.({ kind: "progress", share: { completed: 1, total: 4 } }));
          }
          return [new Segment(`FRAME ${n}`)];
        },
      },
    });
    const done = app.run();
    app.refresh();
    clock.advance(0);
    await nextTask();
    expect(host.suspends()).toBe(1);
    const handedBack = host.output().length;
    host.resume();
    await suspended;
    const resumed = host.output().slice(handedBack);
    expect(resumed).toContain("FRAME 3");
    expect(resumed).not.toContain(PROGRESS);
    app.stop();
    await done;
  });
});
