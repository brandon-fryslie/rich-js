/**
 * Contract of the palette an app pushes onto its terminal (`App.setPalette`):
 * what the terminal receives and when, what the send log says where it is
 * refused, and that the palette the app reports and draws against is the
 * one the terminal holds, beside the program's own word about its terminal. Every way out pops it: that is
 * a row of test/host/undo-rows.test.ts, which runs each row through each exit.
 *
 * [LAW:behavior-not-structure] Driven through an `App` on a scripted or
 * replayed host: asserted on the bytes written and the decisions logged.
 */

import { describe, expect, it } from "vitest";

import { App, type AppOptions } from "../../src/host/app.js";
import { askTerminalIdentity } from "../../src/host/terminal-version.js";
import { terminalColors } from "../../src/host/terminal-colors.js";
import { ColorRgba, STANDARD_TABLE, TerminalColors } from "../../src/core/color.js";
import { RichText } from "../../src/core/text.js";
import { declareCapabilities, type TerminalFeatures, type TerminalSend } from "../../src/core/terminal-capabilities.js";
import { PALETTE, PALETTE_POP } from "../../src/core/terminal-requests.js";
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
    if (send.feature === PALETTE.name || send.feature === PALETTE_POP.name) decided.push(send);
  };
  const terminalFeatures = { ...kitty, ...options.terminalFeatures, onSend };
  const app = new App({ host, surface: "alternate", clock: fakeClock(0), view, terminal: PROGRAMS, ...options, terminalFeatures });
  return { app, decided, run: () => app.run() };
}

describe("a palette an app pushes onto its terminal", () => {
  it("puts nothing back on a second let-go: a cursor color set after the pop is still reset once cleared", async () => {
    const host = scriptedHost();
    let cursor: ColorRgba | undefined;
    const view: Renderable = {
      render(options) {
        if (cursor !== undefined) options.declare?.({ kind: "cursor", color: cursor });
        return new RichText("hi").render(options);
      },
    };
    const { app, run } = start(host, {}, view);
    const done = run();
    const letGo = app.setPalette(DUSK);
    letGo();
    cursor = new ColorRgba(255, 136, 0);
    app.refresh();
    await tick();
    const orange = host.output().indexOf(`${ESC}]12;#ff8800${ST}`);
    expect(orange).toBeGreaterThan(-1);
    cursor = undefined;
    letGo();
    await tick();
    app.stop();
    await done;
    expect(host.output().slice(orange)).toContain(`${ESC}]112${ST}`);
  });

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
    expect(() => app.setPalette(DAWN)).toThrow("App.setPalette: kitty's color stack already holds a push the app keeps; let it go first");
    expect(host.output()).toBe(before);
    letGo();
    app.setPalette(DAWN);
    expect(count(host.output(), PUSH)).toBe(2);
    expect(app.palette).toBe(DAWN);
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
    expect(app.palette).toBeUndefined();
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
    expect(app.palette).toBe(DUSK);
    app.stop();
    await done;
    expect(count(host.output(), POP)).toBe(1);
  });

  it("is the palette the app reports exactly while the terminal holds it, beside the program's own word about its terminal", async () => {
    const host = scriptedHost();
    const { app, run } = start(host);
    const done = run();
    const letGo = app.setPalette(DUSK);
    expect(app.palette).toBe(DUSK);
    // The program's word is its own: read and set back, it is still the program's.
    app.terminal = app.terminal;
    expect(app.terminal).toBe(PROGRAMS);
    void app.suspend();
    await tick();
    expect(app.palette).toBeUndefined();
    host.resume();
    await tick();
    expect(app.palette).toBe(DUSK);
    letGo();
    expect(app.palette).toBeUndefined();
    expect(app.terminal).toBe(PROGRAMS);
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
    const letGo = app.setPalette(DUSK);
    await tick();
    expect(painted.at(-1)).toEqual([DUSK]);
    letGo();
    await tick();
    expect(painted.at(-1)).toEqual([PROGRAMS]);
    app.stop();
    await done;
  });

  it("gives the cursor color its push saved back when popped, so the app sends its own again", async () => {
    const host = scriptedHost();
    const orange = `${ESC}]12;#ff8800${ST}`;
    const view: Renderable = {
      render(options) {
        options.declare?.({ kind: "cursor", color: new ColorRgba(255, 136, 0) });
        return new RichText("hi").render(options);
      },
    };
    const { app, run } = start(host, {}, view);
    // Pushed as the app takes the terminal, before any frame gives the cursor its color.
    const letGo = app.setPalette(DUSK);
    const done = run();
    await tick();
    expect(count(host.output(), orange)).toBe(1);
    letGo();
    await tick();
    expect(host.output().lastIndexOf(orange)).toBeGreaterThan(host.output().lastIndexOf(POP));
    expect(count(host.output(), orange)).toBe(2);
    app.stop();
    await done;
  });

  it("sends no cursor color when let go where the app never gave the cursor one: kitty's pop put back the terminal's own", async () => {
    const host = scriptedHost();
    const { app, run } = start(host);
    const done = run();
    await tick();
    const letGo = app.setPalette(DUSK);
    await tick();
    letGo();
    await tick();
    app.stop();
    await done;
    expect(host.output()).toContain(POP);
    expect(host.output()).not.toContain(`${ESC}]112`);
    expect(host.output()).not.toContain(`${ESC}]12;`);
  });

  it("resets at exit a cursor color its pop put back there, though the app had cleared it", async () => {
    const host = scriptedHost();
    let cursor: ColorRgba | undefined = new ColorRgba(255, 136, 0);
    const view: Renderable = {
      render(options) {
        // A frame that gives the cursor no color declares none.
        if (cursor !== undefined) options.declare?.({ kind: "cursor", color: cursor });
        return new RichText("hi").render(options);
      },
    };
    const { app, run } = start(host, {}, view);
    const done = run();
    await tick();
    // Pushed while the cursor is orange, so kitty's stack saves orange with it.
    app.setPalette(DUSK);
    cursor = undefined;
    app.refresh();
    await tick();
    const cleared = host.output().length;
    app.stop();
    await done;
    const exit = host.output().slice(cleared);
    expect(exit.indexOf(`${ESC}]112${ST}`)).toBeGreaterThan(exit.indexOf(POP));
  });

  it("is never asked about by terminalColors while the terminal holds it, which would answer with its colors", async () => {
    const host = scriptedHost();
    const { app, run } = start(host);
    const done = run();
    const letGo = app.setPalette(DUSK);
    const before = host.output();
    await expect(terminalColors(app)).rejects.toThrow("the terminal holds the app's palette");
    expect(host.output()).toBe(before);
    letGo();
    app.stop();
    await done;
  });

  it("is refused from inside a frame, set or let go: nothing is written and it is still held", async () => {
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
    expect(app.palette).toBe(DUSK);
    app.stop();
    await done;
    expect(count(host.output(), POP)).toBe(1);
  });

  it("whose push write threw is not set: its pop is withheld at once and logged, and another is taken", async () => {
    const base = scriptedHost();
    let failing = true;
    const host: ScriptedHost = { ...base, write: (data) => (failing && String(data).includes(PUSH) ? (failing = false, (() => { throw new Error("EPIPE"); })()) : base.write(data)) };
    const { app, decided, run } = start(host);
    const done = run();
    expect(() => app.setPalette(DUSK)).toThrow("EPIPE");
    expect(app.palette).toBeUndefined();
    expect(decided.at(-1)!.reason).toContain("did not finish");
    app.setPalette(DAWN);
    expect(app.palette).toBe(DAWN);
    app.stop();
    await done;
    expect(count(base.output(), POP)).toBe(1);
  });

  it("whose log handler threw on the push is not set: it is popped at once, and another is taken", async () => {
    const host = scriptedHost();
    let failing = true;
    const onSend = (send: TerminalSend): void => {
      if (failing && send.feature === PALETTE.name) {
        failing = false;
        throw new Error("log down");
      }
    };
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi"), terminal: PROGRAMS, terminalFeatures: { ...kitty, onSend } });
    const done = app.run();
    expect(() => app.setPalette(DUSK)).toThrow("log down");
    expect(count(host.output(), POP)).toBe(1);
    expect(app.palette).toBeUndefined();
    app.setPalette(DAWN);
    app.stop();
    await done;
    expect(count(host.output(), POP)).toBe(2);
  });
});
