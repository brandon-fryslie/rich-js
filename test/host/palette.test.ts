/**
 * Contract of the palette an app pushes onto its terminal (`App.setPalette`):
 * what the terminal receives and when, what the send log says where it is
 * refused, and that the colors the app reports and draws against are the
 * palette exactly while the terminal holds it. Every way out pops it: that is
 * a row of test/host/undo-rows.test.ts, which runs each row through each exit.
 *
 * [LAW:behavior-not-structure] Driven through an `App` on a scripted or
 * replayed host: asserted on the bytes written and the decisions logged.
 */

import { describe, expect, it } from "vitest";

import { App, type AppOptions } from "../../src/host/app.js";
import { askTerminalIdentity } from "../../src/host/terminal-version.js";
import { ColorRgba, STANDARD_TABLE, TerminalColors } from "../../src/core/color.js";
import { RichText } from "../../src/core/text.js";
import { declareCapabilities, type TerminalFeatures, type TerminalSend } from "../../src/core/terminal-capabilities.js";
import { RenderWriteError } from "../../src/core/state.js";
import type { Renderable } from "../../src/core/protocol.js";
import { fakeClock } from "../core/fake-clock.js";
import { replayHost } from "./replay-host.js";
import { SESSIONS } from "./probe-sessions.js";
import { scriptedHost, type ScriptedHost } from "./scripted-host.js";

const ESC = "\x1b";
const ST = `${ESC}\\`;
const PUSH = `${ESC}]30001${ST}`;
const POP = `${ESC}]30101${ST}`;
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const count = (text: string, part: string): number => text.split(part).length - 1;

const DUSK = new TerminalColors(new ColorRgba(0x10, 0x10, 0x20), new ColorRgba(0xe0, 0xe0, 0xf0), STANDARD_TABLE);
const DAWN = new TerminalColors(new ColorRgba(0xf0, 0xf0, 0xe0), new ColorRgba(0x20, 0x20, 0x10), STANDARD_TABLE);
const PROGRAMS = new TerminalColors(new ColorRgba(0, 0, 0), new ColorRgba(255, 255, 255), STANDARD_TABLE);

const kitty: Partial<TerminalFeatures> = { capabilities: declareCapabilities([], "kitty") };

// The app on `host`, with the palette decisions the send log hears.
function start(host: ScriptedHost, options: Partial<AppOptions> = {}, view: Renderable = new RichText("hi")) {
  const decided: TerminalSend[] = [];
  const onSend = (send: TerminalSend): void => {
    if (send.feature.startsWith("palette")) decided.push(send);
  };
  const terminalFeatures = { ...kitty, ...options.terminalFeatures, onSend };
  const app = new App({ host, surface: "alternate", clock: fakeClock(0), view, terminal: PROGRAMS, ...options, terminalFeatures });
  return { app, decided, run: () => app.run() };
}

describe("a palette an app pushes onto its terminal", () => {
  it("is pushed once with its colors, popped once when let go, and a second let-go sends nothing", async () => {
    const host = scriptedHost();
    const { app, run } = start(host);
    const done = run();
    const letGo = app.setPalette(DUSK);
    expect(count(host.output(), PUSH)).toBe(1);
    expect(host.output()).toContain(`${ESC}]11;#101020${ST}`);
    letGo();
    letGo();
    expect(count(host.output(), POP)).toBe(1);
    app.stop();
    await done;
    expect(count(host.output(), POP)).toBe(1);
  });

  it("sends nothing when let go after the app stopped, which popped it", async () => {
    const host = scriptedHost();
    const { app, run } = start(host);
    const done = run();
    const letGo = app.setPalette(DUSK);
    app.stop();
    await done;
    letGo();
    expect(count(host.output(), POP)).toBe(1);
  });

  it("is pushed when the app takes the terminal, when set before it runs", async () => {
    const host = scriptedHost();
    const { app, run } = start(host);
    app.setPalette(DUSK);
    expect(host.output()).toBe("");
    const done = run();
    expect(count(host.output(), PUSH)).toBe(1);
    app.stop();
    await done;
  });

  it("is popped on suspend and pushed again on resume, unless it was let go meanwhile", async () => {
    const host = scriptedHost();
    const { app, run } = start(host);
    const done = run();
    app.setPalette(DUSK);
    void app.suspend();
    await tick();
    expect(count(host.output(), POP)).toBe(1);
    host.resume();
    await tick();
    expect(count(host.output(), PUSH)).toBe(2);
    app.stop();
    await done;
  });

  it("is not pushed on resume when let go while suspended", async () => {
    const host = scriptedHost();
    const { app, run } = start(host);
    const done = run();
    const letGo = app.setPalette(DUSK);
    void app.suspend();
    await tick();
    letGo();
    host.resume();
    await tick();
    expect(count(host.output(), PUSH)).toBe(1);
    expect(count(host.output(), POP)).toBe(1);
    app.stop();
    await done;
  });

  it("is one at a time: a second is refused before anything is written, and taken once the first is let go", async () => {
    const host = scriptedHost();
    const { app, run } = start(host);
    const done = run();
    const letGo = app.setPalette(DUSK);
    const before = host.output();
    expect(() => app.setPalette(DAWN)).toThrow("a palette is already set; let it go first");
    expect(host.output()).toBe(before);
    letGo();
    app.setPalette(DAWN);
    expect(count(host.output(), PUSH)).toBe(2);
    expect(app.terminal).toBe(DAWN);
    app.stop();
    await done;
  });

  it.each([
    ["an inferred kitty, strict", { env: { TERM: "xterm-kitty" } }, { capabilities: undefined }, "kept where unsupported"],
    ["an inferred kitty, bestGuess", { env: { TERM: "xterm-kitty" } }, { capabilities: undefined, policy: "bestGuess" as const }, "kept where unsupported"],
    ["iTerm2", {}, { capabilities: declareCapabilities([], "iterm2") }, "OSC 30001 palette"],
    ["kitty under tmux", {}, { layers: [{ kind: "tmux" as const, evidence: "declared" as const, passthrough: "declared" as const }] }, "tmux"],
    ["no one at a terminal", { writesToTerminal: false }, {}, "no one is at a terminal"],
  ])("is refused on %s: nothing written, the colors unchanged, and the log says why", async (_, hostChange, features, why) => {
    const host = { ...scriptedHost(), ...hostChange } as ScriptedHost;
    const { app, decided, run } = start(host, { terminalFeatures: features as Partial<TerminalFeatures> as TerminalFeatures });
    const done = run();
    app.setPalette(DUSK);
    expect(host.output()).not.toContain("30001");
    expect(app.terminal).toBe(PROGRAMS);
    expect(decided.map((send) => send.bytes)).toEqual([undefined]);
    expect(decided[0]!.reason).toContain(why);
    app.stop();
    await done;
  });

  it("is pushed once the terminal names itself kitty, when the environment's word alone refused it", async () => {
    const host = replayHost(SESSIONS.kitty);
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi"), terminal: PROGRAMS });
    app.setPalette(DUSK);
    const done = app.run();
    expect(host.output()).not.toContain(PUSH);
    app.terminalFeatures = (await askTerminalIdentity(app))!;
    expect(count(host.output(), PUSH)).toBe(1);
    expect(app.terminal).toBe(DUSK);
    app.stop();
    await done;
    expect(count(host.output(), POP)).toBe(1);
  });

  it("is the colors the app reports while the terminal holds it, and the program's otherwise", async () => {
    const host = scriptedHost();
    const { app, run } = start(host);
    const done = run();
    const letGo = app.setPalette(DUSK);
    expect(app.terminal).toBe(DUSK);
    // The program's word about its terminal changes nothing shown while the palette is.
    const later = new TerminalColors(new ColorRgba(1, 2, 3), new ColorRgba(4, 5, 6), STANDARD_TABLE);
    app.terminal = later;
    expect(app.terminal).toBe(DUSK);
    void app.suspend();
    await tick();
    expect(app.terminal).toBe(later);
    host.resume();
    await tick();
    expect(app.terminal).toBe(DUSK);
    letGo();
    expect(app.terminal).toBe(later);
    app.stop();
    await done;
  });

  it("draws its frames against the palette while the terminal holds it", async () => {
    const host = scriptedHost();
    const painted: (readonly unknown[])[] = [];
    // A view that reports the colors the frame is drawn against.
    const view: Renderable = {
      render(options) {
        painted.push([options.terminal]);
        return new RichText("hi").render(options);
      },
    };
    const { app, run } = start(host, {}, view);
    const done = run();
    await tick();
    app.setPalette(DUSK);
    await tick();
    expect(painted.at(-1)).toEqual([DUSK]);
    app.stop();
    await done;
  });

  it("is refused from inside a frame, set or let go, and nothing is written", async () => {
    const host = scriptedHost();
    let inView: (() => void) | undefined;
    const thrown: unknown[] = [];
    const view: Renderable = {
      render(options) {
        try {
          inView?.();
        } catch (error) {
          thrown.push(error);
        }
        return new RichText("hi").render(options);
      },
    };
    const { app, run } = start(host, {}, view);
    const done = run();
    const letGo = app.setPalette(DUSK);
    inView = () => app.setPalette(DAWN);
    app.refresh();
    await tick();
    inView = letGo;
    app.refresh();
    await tick();
    inView = undefined;
    expect(thrown).toHaveLength(2);
    expect(thrown.every((error) => error instanceof RenderWriteError)).toBe(true);
    expect(count(host.output(), PUSH)).toBe(1);
    expect(host.output()).not.toContain(POP);
    app.stop();
    await done;
    expect(count(host.output(), POP)).toBe(1);
  });

  it("whose push write threw is not set: another is taken, and the first's pop is withheld at exit and logged", async () => {
    const base = scriptedHost();
    let failing = true;
    const host: ScriptedHost = { ...base, write: (data) => (failing && String(data).includes(PUSH) ? (failing = false, (() => { throw new Error("EPIPE"); })()) : base.write(data)) };
    const { app, decided, run } = start(host);
    const done = run();
    expect(() => app.setPalette(DUSK)).toThrow("EPIPE");
    expect(app.terminal).toBe(PROGRAMS);
    app.setPalette(DAWN);
    expect(app.terminal).toBe(DAWN);
    app.stop();
    await done;
    expect(count(base.output(), POP)).toBe(1);
    expect(decided.at(-1)!.reason).toContain("did not finish");
  });

  it("whose log handler threw on the push is still held: the app reports it, refuses another, and pops it at exit", async () => {
    const host = scriptedHost();
    let failing = true;
    const onSend = (send: TerminalSend): void => {
      if (failing && send.feature === "palette") {
        failing = false;
        throw new Error("log down");
      }
    };
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi"), terminal: PROGRAMS, terminalFeatures: { ...kitty, onSend } });
    const done = app.run();
    expect(() => app.setPalette(DUSK)).toThrow("log down");
    expect(app.terminal).toBe(DUSK);
    expect(() => app.setPalette(DAWN)).toThrow("a palette is already set");
    app.stop();
    await done;
    expect(count(host.output(), POP)).toBe(1);
  });
});
