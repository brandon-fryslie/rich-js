/**
 * Contract of what an app owes the terminal for the lasting changes it made:
 * every change is undone once, as it was decided when it was made, on a
 * stop, a stop asked from inside the view, a failure and a suspend alike; and
 * a change of a new kind is one more row of the table below, with no edit to
 * the exit path.
 *
 * [LAW:behavior-not-structure] Driven through an `App` on a scripted or
 * replayed host: what is asserted is the bytes the terminal receives and the
 * decisions the send log records.
 */

import { describe, expect, it } from "vitest";

import { App, type AppOptions } from "../../src/host/app.js";
import { askTerminalIdentity } from "../../src/host/terminal-version.js";
import { RichText } from "../../src/core/text.js";
import { ColorRgba, STANDARD_TABLE, TerminalColors } from "../../src/core/color.js";
import { declareCapabilities, type TerminalFeature, type TerminalSend, type TerminalStack } from "../../src/core/terminal-capabilities.js";
import { RenderWriteError } from "../../src/core/state.js";
import type { Renderable } from "../../src/core/protocol.js";
import { fakeClock } from "../core/fake-clock.js";
import { replayHost } from "./replay-host.js";
import { SESSIONS } from "./probe-sessions.js";
import { scriptedHost, type ScriptedHost } from "./scripted-host.js";

const ESC = "\x1b";
const ST = `${ESC}\\`;
const TITLE_PUSH = `${ESC}[22;0t`;
const TITLE_POP = `${ESC}[23;0t`;
const KEYBOARD_PUSH = `${ESC}[>5u`;
const KEYBOARD_POP = `${ESC}[<u`;
const LEAVE_ALTERNATE = `${ESC}[?1049l`;
const DA1_REPLY = `${ESC}[?62;22c`;
const kitty = { capabilities: declareCapabilities([], "kitty") };
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const count = (text: string, part: string): number => text.split(part).length - 1;

const PALETTE_COLORS = new TerminalColors(new ColorRgba(0, 0, 0), new ColorRgba(255, 255, 255), STANDARD_TABLE);

const TEST_STACK: TerminalStack = { name: "the test stack" };

// A push any terminal takes, through any layer.
const ANY_CHANGE: TerminalFeature<string> = {
  name: "test change",
  pushes: TEST_STACK,
  encodings: [{ name: "T", terminals: "any", failure: "ignored", routes: { tmux: "native", screen: "native", zellij: "native", editor: "native" }, encode: (sign) => `${ESC}[T${sign}` }],
};

// A push any terminal takes, onto its own stack, whose pop puts back the cursor color.
const CURSOR_SAVING: TerminalFeature<string> = {
  name: "cursor-saving change",
  pushes: { name: "the cursor test stack" },
  encodings: [{ name: "C", terminals: "any", failure: "ignored", routes: { tmux: "native", screen: "native", zellij: "native", editor: "native" }, encode: (sign) => `${ESC}[C${sign}` }],
};

// A change only kitty takes, and only with nothing between.
const KITTY_ONLY: TerminalFeature<string> = {
  name: "kitty change",
  encodings: [{ name: "K", terminals: ["kitty"], failure: "ignored", routes: { tmux: "impossible", screen: "impossible", zellij: "impossible", editor: "impossible" }, encode: (sign) => `${ESC}[K${sign}` }],
};

// An app with one more kind of lasting change than the library makes: the
// fourth row, made through the one door a new kind goes through, and a view
// that can stop the app from inside a frame.
class TestApp extends App {
  stopInView = false;
  // A kept change's undo, which the view asks for while it is drawn.
  undoInView: (() => void) | undefined;

  lastingChange(): () => void {
    return this.change({ made: { feature: ANY_CHANGE, value: "+" }, undo: { feature: ANY_CHANGE, value: "-" }, idempotent: false, restores: [] });
  }

  cursorSavingChange(): () => void {
    return this.change({ made: { feature: CURSOR_SAVING, value: "+" }, undo: { feature: CURSOR_SAVING, value: "-" }, idempotent: false, restores: ["cursorColor"] });
  }

  kittyChange(): () => void {
    return this.change({ made: { feature: KITTY_ONLY, value: "+" }, undo: { feature: KITTY_ONLY, value: "-" }, idempotent: false, restores: [] });
  }
}

function start(host: ScriptedHost, options: Partial<AppOptions> = {}): { app: TestApp; done: Promise<void> } {
  const view: Renderable = {
    render(renderOptions) {
      if (app.stopInView) app.stop();
      app.undoInView?.();
      return new RichText("hi").render(renderOptions);
    },
  };
  const app: TestApp = new TestApp({ host, surface: "alternate", view, terminalFeatures: kitty, ...options });
  const done = app.run();
  return { app, done };
}

interface Row {
  readonly options?: Partial<AppOptions>;
  /** Makes the change; resolves with the bytes that made it and the bytes that undo it. */
  make(app: TestApp, host: ScriptedHost): Promise<{ made: string; undone: string }>;
}

const ROWS: Record<string, Row> = {
  "the kitty keyboard": {
    options: { keyboard: "kitty" },
    async make(_, host) {
      await tick();
      host.type(`${ESC}[?0u${DA1_REPLY}`);
      await tick();
      return { made: KEYBOARD_PUSH, undone: KEYBOARD_POP };
    },
  },
  "the title saved under the app's": {
    async make(app) {
      app.chrome = { title: "build" };
      await tick();
      return { made: TITLE_PUSH, undone: TITLE_POP };
    },
  },
  "a notification's click report": {
    async make(app) {
      const id = app.notify("Done", undefined, { reportClicks: true });
      return { made: `${ESC}]99;i=${id}:a=focus,report;Done${ST}`, undone: `${ESC}]99;i=${id}:p=close;${ST}` };
    },
  },
  "the palette pushed onto the terminal's": {
    async make(app) {
      app.setPalette(PALETTE_COLORS);
      return { made: `${ESC}]30001${ST}`, undone: `${ESC}]30101${ST}` };
    },
  },
  "a change the library does not make": {
    async make(app) {
      app.lastingChange();
      return { made: `${ESC}[T+`, undone: `${ESC}[T-` };
    },
  },
};

// Each way the app hands the terminal back, and when what it wrote is all written.
const EXITS: Record<string, (app: TestApp, host: ScriptedHost, done: Promise<void>) => Promise<void>> = {
  "a stop": async (app, _, done) => {
    app.stop();
    await done;
  },
  "a stop asked from inside the view": async (app, _, done) => {
    app.stopInView = true;
    app.refresh();
    await expect(done).rejects.toBeInstanceOf(RenderWriteError);
  },
  "a failure": async (app, _, done) => {
    app.fail(new Error("boom"));
    await expect(done).rejects.toThrow("boom");
  },
  "a suspend": async (app) => {
    void app.suspend();
    await tick();
  },
};

describe("every lasting change an app makes", () => {
  const cases = Object.entries(ROWS).flatMap(([row, spec]) => Object.keys(EXITS).map((exit) => [row, exit, spec] as const));

  it.each(cases)("%s is undone once, after it was made, on %s", async (_, exit, row) => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    const { app, done } = start(host, row.options);
    const { made, undone } = await row.make(app, host);
    const before = host.output();
    expect(count(before, made)).toBe(1);
    expect(before).not.toContain(undone);
    await EXITS[exit]!(app, host, done);
    expect(count(host.output().slice(before.length), undone)).toBe(1);
  });

  it("keeps a change asked for before the app runs for its first take, and refuses one once it has stopped", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    const app = new TestApp({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    app.lastingChange();
    expect(host.output()).toBe("");
    const done = app.run();
    expect(count(host.output(), `${ESC}[T+`)).toBe(1);
    app.stop();
    await done;
    expect(count(host.output(), `${ESC}[T-`)).toBe(1);
    const before = host.output();
    expect(() => app.lastingChange()).toThrow("App.change: a stopped app has handed its terminal back for good");
    expect(host.output()).toBe(before);
  });

  it("decides a kept change through the app's console, which sends nothing where no one is at a terminal", async () => {
    const host = { ...scriptedHost({ cols: 20, rows: 4 }), writesToTerminal: false } as ScriptedHost;
    const { app, done } = start(host);
    app.kittyChange();
    app.stop();
    await done;
    expect(host.output()).not.toContain(`${ESC}[K`);
  });

  it("refuses a second push onto the stack a kept change pushes onto, until the first is let go", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    const { app, done } = start(host);
    const letGo = app.lastingChange();
    expect(() => app.lastingChange()).toThrow("App.change: the test stack already holds a push the app keeps; let it go first");
    letGo();
    app.lastingChange();
    app.stop();
    await done;
    expect(count(host.output(), `${ESC}[T+`)).toBe(2);
    expect(count(host.output(), `${ESC}[T-`)).toBe(2);
  });

  it("puts back what each undo restores in the order the undos are sent, a change decided again after another included", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    let cursor: ColorRgba | undefined;
    const view: Renderable = {
      render(options) {
        if (cursor !== undefined) options.declare?.({ kind: "cursor", color: cursor });
        return new RichText("hi").render(options);
      },
    };
    const app = new TestApp({ host, surface: "alternate", view, terminalFeatures: { capabilities: declareCapabilities([], "iterm2") } });
    const done = app.run();
    // Refused on iTerm2, so decided again below, after the change made next.
    app.setPalette(PALETTE_COLORS);
    cursor = new ColorRgba(255, 136, 0);
    app.refresh();
    await tick();
    // Saves orange, which its pop puts back.
    app.cursorSavingChange();
    cursor = undefined;
    app.refresh();
    await tick();
    // The palette, made now, saves no cursor color.
    app.terminalFeatures = { ...app.terminalFeatures, ...kitty };
    await tick();
    app.stop();
    await done;
    // The unwind pops the palette, then the change, which puts orange back: the hand-back resets it.
    const output = host.output();
    expect(output.indexOf(`${ESC}]30101${ST}`)).toBeLessThan(output.indexOf(`${ESC}[C-`));
    expect(output.slice(output.indexOf(`${ESC}[C-`))).toContain(`${ESC}]112${ST}`);
  });

  it("makes a kept change the features refused once features that take it are learned, and undoes it once", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    const { app, done } = start(host, { terminalFeatures: { capabilities: declareCapabilities([], "iterm2") } });
    app.kittyChange();
    expect(host.output()).not.toContain(`${ESC}[K+`);
    app.terminalFeatures = { ...app.terminalFeatures, ...kitty };
    expect(count(host.output(), `${ESC}[K+`)).toBe(1);
    // Learned again, the change already made stands: it is not made twice.
    app.terminalFeatures = { ...app.terminalFeatures, ...kitty };
    expect(count(host.output(), `${ESC}[K+`)).toBe(1);
    app.stop();
    await done;
    expect(count(host.output(), `${ESC}[K-`)).toBe(1);
  });
});

describe("the title saved under the app's", () => {
  // The app on a replayed terminal, the title set, then what the terminal
  // says of itself learned, `between` run, and the stop. Every title-stack
  // decision is collected: its bytes, or `not sent` and its reason.
  async function learning(session: (typeof SESSIONS)[keyof typeof SESSIONS], between: (app: App, host: ScriptedHost) => Promise<void> = async () => {}) {
    const host = replayHost(session);
    const decided: string[] = [];
    const onSend = (send: TerminalSend): void => {
      if (send.feature === "title stack") decided.push(send.bytes ?? `not sent: ${send.reason}`);
    };
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    const done = app.run();
    app.terminalFeatures = { ...app.terminalFeatures, onSend };
    app.chrome = { title: "build" };
    await tick();
    app.terminalFeatures = { ...(await askTerminalIdentity(app))!, onSend };
    await tick();
    await between(app, host);
    const beforeStop = host.output().length;
    app.stop();
    await done;
    return { written: host.output(), atExit: host.output().slice(beforeStop), decided };
  }

  it("is given back by the pop decided with its push, though a tmux layer is learned after it", async () => {
    // tmux running with TMUX stripped from the environment, as under sudo.
    const { written, atExit, decided } = await learning({ ...SESSIONS.tmuxInIterm2, env: { TERM: "xterm-256color", LC_TERMINAL: "iTerm2" } });
    expect(count(written, TITLE_PUSH)).toBe(1);
    expect(count(atExit, TITLE_POP)).toBe(1);
    expect(decided).toEqual([TITLE_PUSH, TITLE_POP]);
  });

  describe("where its push was refused, though the layer that refused it is then dropped", () => {
    // Each leaves the app's title shown with nothing saved under it: a push
    // would save the app's own title, and its pop would put that back.
    const afterwards: Record<string, (app: App, host: ScriptedHost) => Promise<void>> = {
      "nothing more": async () => {},
      "the title taken away and set again": async (app) => {
        app.chrome = {};
        await tick();
        app.chrome = { title: "again" };
        await tick();
      },
      "a suspend and a resume with a title": async (app, host) => {
        const suspended = app.suspend();
        await tick();
        host.resume();
        await suspended;
        app.chrome = { title: "again" };
        await tick();
      },
    };

    it.each(Object.entries(afterwards))("is neither pushed nor popped after %s, and each refusal is logged", async (_, between) => {
      const { written, decided } = await learning(SESSIONS.kittyFromTmux, between);
      expect(written).not.toContain(TITLE_PUSH);
      expect(written).not.toContain(TITLE_POP);
      expect(decided.length).toBeGreaterThan(0);
      expect(decided.every((entry) => entry.startsWith("not sent:"))).toBe(true);
      expect(decided[0]).toContain("tmux");
    });
  });

  it("is given back when the app's title is taken away, and saved again under the next", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    const { app, done } = start(host);
    app.chrome = { title: "build" };
    await tick();
    app.chrome = {};
    await tick();
    app.chrome = { title: "test" };
    await tick();
    app.stop();
    await done;
    const written = host.output();
    expect([count(written, TITLE_PUSH), count(written, TITLE_POP)]).toEqual([2, 2]);
    expect(written.indexOf(TITLE_POP)).toBeLessThan(written.lastIndexOf(TITLE_PUSH));
  });

  it("is given back after the alternate screen is left", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    const { app, done } = start(host);
    app.chrome = { title: "build" };
    await tick();
    app.stop();
    await done;
    const written = host.output();
    expect(written.lastIndexOf(LEAVE_ALTERNATE)).toBeLessThan(written.lastIndexOf(TITLE_POP));
  });

  it("is given back though the write that leaves the alternate screen throws, and the stop rejects with what it threw", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    const failingHost: ScriptedHost = { ...host, write: (data) => (String(data).includes(LEAVE_ALTERNATE) ? (() => { throw new Error("EPIPE"); })() : host.write(data)) };
    const { app, done } = start(failingHost);
    app.chrome = { title: "build" };
    await tick();
    app.stop();
    await expect(done).rejects.toThrow("EPIPE");
    expect(count(host.output(), TITLE_POP)).toBe(1);
  });

  it("does not keep the rest of what the app showed from being taken away and logged when its pop's write throws", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    const failingHost: ScriptedHost = { ...host, write: (data) => (String(data) === TITLE_POP ? (() => { throw new Error("EPIPE"); })() : host.write(data)) };
    const decided: string[] = [];
    const onSend = (send: TerminalSend): void => void decided.push(`${send.feature} ${send.arrival === "unknown" ? "?" : (send.bytes ?? "not sent")}`);
    const { app, done } = start(failingHost, { terminalFeatures: { ...kitty, onSend } });
    app.chrome = { title: "build" };
    app.pointerShape = "pointer";
    await tick();
    const handedBack = decided.length;
    app.stop();
    await expect(done).rejects.toThrow("EPIPE");
    const pointerReset = `${ESC}]22;default${ST}`;
    expect(host.output().slice(host.output().lastIndexOf(LEAVE_ALTERNATE))).toContain(pointerReset);
    expect(decided.slice(handedBack)).toEqual(["title stack ?", `pointer ${pointerReset}`]);
  });

  it("is not pushed again after the write carrying its push threw, and its pop is withheld and logged once", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    let failing = true;
    const failingHost: ScriptedHost = { ...host, write: (data) => (failing && String(data).includes(TITLE_PUSH) ? (failing = false, (() => { throw new Error("EPIPE"); })()) : host.write(data)) };
    const decided: string[] = [];
    const onSend = (send: TerminalSend): void => {
      if (send.feature === "title stack") decided.push(send.bytes === undefined ? `not sent: ${send.reason}` : send.arrival === "unknown" ? "push?" : send.bytes);
    };
    const { app, done } = start(failingHost, { terminalFeatures: { ...kitty, onSend } });
    expect(() => (app.chrome = { title: "build" })).toThrow("EPIPE");
    app.chrome = { title: "test" };
    await tick();
    app.stop();
    await done;
    const written = host.output();
    expect(written).not.toContain(TITLE_PUSH);
    expect(written).toContain(`${ESC}]2;test${ST}`);
    expect(written).not.toContain(TITLE_POP);
    expect(decided).toHaveLength(2);
    expect(decided[0]).toBe("push?");
    expect(decided[1]).toContain("did not finish");
  });

  it("is not pushed again after the write carrying its pop threw, the push not made is logged, and the pop owed is withheld and logged once", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    let failing = false;
    const failingHost: ScriptedHost = { ...host, write: (data) => (failing && String(data).includes(TITLE_POP) ? (failing = false, (() => { throw new Error("EPIPE"); })()) : host.write(data)) };
    const decided: string[] = [];
    const onSend = (send: TerminalSend): void => {
      if (send.feature === "title stack") decided.push(send.bytes === undefined ? `not sent: ${send.reason}` : send.arrival === "unknown" ? `${send.bytes}?` : send.bytes);
    };
    const { app, done } = start(failingHost, { terminalFeatures: { ...kitty, onSend } });
    app.chrome = { title: "build" };
    failing = true;
    expect(() => (app.chrome = {})).toThrow("EPIPE");
    app.chrome = { title: "test" };
    await tick();
    app.stop();
    await done;
    const written = host.output();
    expect(count(written, TITLE_PUSH)).toBe(1);
    expect(written).toContain(`${ESC}]2;test${ST}`);
    expect(written).not.toContain(TITLE_POP);
    expect(decided).toHaveLength(4);
    expect(decided.slice(0, 2)).toEqual([TITLE_PUSH, `${TITLE_POP}?`]);
    expect(decided[2]).toContain("a push now might save the program's own");
    expect(decided[3]).toContain("did not finish");
  });
});

describe("a change the app keeps", () => {
  const MADE = `${ESC}[T+`;
  const UNDONE = `${ESC}[T-`;

  it("is made again when the app resumes after a suspend, and undone at each hand-back", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    const { app, done } = start(host);
    app.lastingChange();
    const suspended = app.suspend();
    expect([count(host.output(), MADE), count(host.output(), UNDONE)]).toEqual([1, 1]);
    host.resume();
    await suspended;
    expect([count(host.output(), MADE), count(host.output(), UNDONE)]).toEqual([2, 1]);
    app.stop();
    await done;
    expect(count(host.output(), UNDONE)).toBe(2);
    expect(host.output().lastIndexOf(UNDONE)).toBeGreaterThan(host.output().lastIndexOf(MADE));
  });

  it("is not kept when its write throws, and its pop is withheld at exit rather than sent", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    let failing = true;
    const failingHost: ScriptedHost = { ...host, write: (data) => (failing && String(data) === MADE ? (failing = false, (() => { throw new Error("EPIPE"); })()) : host.write(data)) };
    const { app, done } = start(failingHost);
    expect(() => app.lastingChange()).toThrow("EPIPE");
    const suspended = app.suspend();
    host.resume();
    await suspended;
    app.stop();
    await done;
    expect([count(host.output(), MADE), count(host.output(), UNDONE)]).toEqual([0, 0]);
  });

  it("let go, is undone then and not made again on a resume", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    const { app, done } = start(host);
    const letGo = app.lastingChange();
    letGo();
    expect(count(host.output(), UNDONE)).toBe(1);
    const suspended = app.suspend();
    host.resume();
    await suspended;
    app.stop();
    await done;
    expect([count(host.output(), MADE), count(host.output(), UNDONE)]).toEqual([1, 1]);
  });

  it("is refused its undo while a frame is drawn, and still undone once at exit", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    const { app, done } = start(host);
    app.undoInView = app.lastingChange();
    app.refresh();
    await expect(done).rejects.toBeInstanceOf(RenderWriteError);
    expect(count(host.output(), UNDONE)).toBe(1);
  });
});

describe("the title on an output that is not a terminal", () => {
  it("is neither saved nor given back, and the send log says not a terminal each time", async () => {
    const decided: TerminalSend[] = [];
    const onSend = (send: TerminalSend): void => void (send.feature === "title stack" && decided.push(send));
    const { app, done } = start({ ...scriptedHost({ cols: 20, rows: 4 }), writesToTerminal: false }, { terminalFeatures: { ...kitty, onSend } });
    app.chrome = { title: "build" };
    await tick();
    app.chrome = {};
    await tick();
    app.stop();
    await done;
    expect(decided).toHaveLength(2);
    expect(decided.every((send) => send.bytes === undefined && send.reason.includes("not a terminal"))).toBe(true);
    expect(decided.some((send) => send.reason.includes("stays shown"))).toBe(false);
  });
});

describe("a notification's click report", () => {
  const close = (id: string): string => `${ESC}]99;i=${id}:p=close;${ST}`;

  // Each replaces the console the app draws on between the raise and the stop.
  const changes: readonly (readonly [string, (app: App) => void])[] = [
    ["features that send no close", (app) => void (app.terminalFeatures = { ...app.terminalFeatures, capabilities: declareCapabilities([], "iterm2") })],
    ["a terminal set again", (app) => void (app.terminal = app.terminal)],
  ];
  it.each(changes)("is closed as its raise decided, though the app is given %s before it stops", async (_, change) => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    const { app, done } = start(host);
    const id = app.notify("Done", undefined, { reportClicks: true });
    change(app);
    app.stop();
    await done;
    expect(count(host.output(), close(id))).toBe(1);
  });

  it("is not closed where its raise owed no close, though kitty is learned before the app stops", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    const { app, done } = start(host, { terminalFeatures: { capabilities: declareCapabilities([], "iterm2") } });
    app.notify("Done", undefined, { reportClicks: true });
    app.terminalFeatures = { ...app.terminalFeatures, ...kitty };
    app.stop();
    await done;
    expect(host.output()).toContain("Done");
    expect(host.output()).not.toContain("p=close");
  });

  it("is closed though the write that raised it threw, since a close by id does nothing to one that never arrived", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    let failing = true;
    const failingHost: ScriptedHost = { ...host, write: (data) => (failing && String(data).includes(";Done") ? (failing = false, (() => { throw new Error("EPIPE"); })()) : host.write(data)) };
    const { app, done } = start(failingHost);
    expect(() => app.notify("Done", undefined, { reportClicks: true })).toThrow("EPIPE");
    app.stop();
    await done;
    expect(host.output()).toContain("p=close");
  });
});
