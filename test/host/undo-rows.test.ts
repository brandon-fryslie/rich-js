/**
 * Contract of what an app owes the terminal for the lasting changes it made:
 * every change is undone as it was decided when it was made — on a stop, a
 * failure and a suspend alike — and a change of any kind is one more row of
 * the table below, with no edit to the exit path.
 *
 * [LAW:behavior-not-structure] Driven through an `App` on a scripted host:
 * what is asserted is the bytes the terminal receives.
 */

import { describe, expect, it } from "vitest";

import { App, type AppOptions } from "../../src/host/app.js";
import { askTerminalIdentity } from "../../src/host/terminal-version.js";
import { RichText } from "../../src/core/text.js";
import { declareCapabilities, type TerminalSend } from "../../src/core/terminal-capabilities.js";
import type { TerminalHost } from "../../src/host/terminal-host.js";
import type { Undo } from "../../src/core/undo-stack.js";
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
const DA1_REPLY = `${ESC}[?62;22c`;
const kitty = { capabilities: declareCapabilities([], "kitty") };
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const count = (text: string, part: string): number => text.split(part).length - 1;

const sent = (bytes: string): TerminalSend => ({ feature: "test change", bytes, reason: "test", wrapped: false });

// An app with one more kind of lasting change than the library makes: the
// fourth row, made through the one door every change goes through.
class TestApp extends App {
  lastingChange(): Undo | undefined {
    return this.change(sent(`${ESC}[T+`), { send: sent(`${ESC}[T-`), idempotent: false });
  }
}

function start(host: TerminalHost & { output(): string }, options: Partial<AppOptions> = {}): { app: TestApp; done: Promise<void> } {
  const app = new TestApp({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi"), terminalFeatures: kitty, ...options });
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
});

describe("the title saved under the app's", () => {
  // Each case: the app on a replayed terminal, the title set, then what the
  // terminal says of itself learned, then the stop.
  async function learning(session: (typeof SESSIONS)[keyof typeof SESSIONS], between: (app: App) => Promise<void> = async () => {}) {
    const host = replayHost(session);
    const refused: string[] = [];
    const onSend = (send: TerminalSend): void => {
      if (send.feature === "title stack" && send.bytes === undefined) refused.push(send.reason);
    };
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    const done = app.run();
    app.terminalFeatures = { ...app.terminalFeatures, onSend };
    app.chrome = { title: "build" };
    await tick();
    await between(app);
    const learned = await askTerminalIdentity(app);
    app.terminalFeatures = { ...learned!, onSend };
    await tick();
    const beforeStop = host.output().length;
    app.stop();
    await done;
    return { written: host.output(), atExit: host.output().slice(beforeStop), refused };
  }

  it("is given back by the pop decided with its push, though a tmux layer is learned after it", async () => {
    // tmux running with TMUX stripped from the environment, as under sudo.
    const { written, atExit, refused } = await learning({ ...SESSIONS.tmuxInIterm2, env: { TERM: "xterm-256color", LC_TERMINAL: "iTerm2" } });
    expect(count(written, TITLE_PUSH)).toBe(1);
    expect(count(atExit, TITLE_POP)).toBe(1);
    expect(refused).toEqual([]);
  });

  it("is not saved late where the push was refused, though the layer that refused it is dropped", async () => {
    const { written, refused } = await learning(SESSIONS.kittyFromTmux);
    expect(written).not.toContain(TITLE_PUSH);
    expect(written).not.toContain(TITLE_POP);
    // The push refused, then the pop not sent as the title is taken away at the stop.
    expect(refused).toHaveLength(2);
    expect(refused[1]).toContain("was refused");
  });

  it("is not saved late by a title set again after the refused one was taken away", async () => {
    const { written, refused } = await learning(SESSIONS.kittyFromTmux, async (app) => {
      app.chrome = {};
      await tick();
      app.chrome = { title: "again" };
      await tick();
    });
    expect(written).not.toContain(TITLE_PUSH);
    expect(written).not.toContain(TITLE_POP);
    // One push refused; a pop not sent each time a title is taken away.
    expect(refused).toHaveLength(3);
    expect(refused.slice(1).every((reason) => reason.includes("was refused"))).toBe(true);
  });

  it("is not saved late after a suspend, though the layer that refused the push was dropped before it", async () => {
    const host = replayHost(SESSIONS.kittyFromTmux);
    const pushes: string[] = [];
    const onSend = (send: TerminalSend): void => {
      if (send.feature === "title stack") pushes.push(send.bytes ?? "not sent");
    };
    const app = new App({ host, surface: "alternate", clock: fakeClock(0), view: new RichText("hi") });
    const done = app.run();
    app.terminalFeatures = { ...app.terminalFeatures, onSend };
    app.chrome = { title: "build" };
    await tick();
    app.terminalFeatures = { ...(await askTerminalIdentity(app))!, onSend };
    await tick();
    // The suspend leaves the app's title shown, so a push on the resume would save the app's own.
    const suspended = app.suspend();
    await tick();
    host.resume();
    await suspended;
    app.chrome = { title: "again" };
    await tick();
    app.stop();
    await done;
    expect(host.output()).not.toContain(TITLE_PUSH);
    expect(host.output()).not.toContain(TITLE_POP);
    expect(pushes.every((sent) => sent === "not sent")).toBe(true);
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
  it("is not saved a second time after a push whose write threw, and its pop is withheld and logged", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    let failing = true;
    const failingHost: ScriptedHost = { ...host, write: (data) => (failing && String(data) === TITLE_PUSH ? (failing = false, (() => { throw new Error("EPIPE"); })()) : host.write(data)) };
    const withheld: string[] = [];
    const { app, done } = start(failingHost, { terminalFeatures: { ...kitty, onSend: (send) => void (send.feature === "title stack" && send.bytes === undefined && withheld.push(send.reason)) } });
    expect(() => (app.chrome = { title: "build" })).toThrow("EPIPE");
    app.chrome = { title: "test" };
    await tick();
    app.stop();
    await done;
    const written = host.output();
    expect(written).not.toContain(TITLE_PUSH);
    expect(written).toContain(`${ESC}]2;test${ST}`);
    expect(written).not.toContain(TITLE_POP);
    // At the stop: withheld by the take's record, then not sent as the painter takes the title away.
    expect(withheld).toHaveLength(2);
    expect(withheld[0]).toContain("did not finish");
    expect(withheld[1]).toContain("was unfinished");
  });
});

describe("a notification's click report", () => {
  const close = (id: string): string => `${ESC}]99;i=${id}:p=close;${ST}`;

  // Each replaces the console the app draws on, which once decided the close at the stop.
  const changes: readonly (readonly [string, (app: App) => void])[] = [
    ["features that send no close", (app) => void (app.terminalFeatures = { ...app.terminalFeatures, capabilities: declareCapabilities([], "iterm2") })],
    ["a terminal set again", (app) => void (app.terminal = app.terminal)],
  ];
  it.each(changes)("is withdrawn as its raise decided, though the app is given %s before it stops", async (_, change) => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    const { app, done } = start(host);
    const id = app.notify("Done", undefined, { reportClicks: true });
    change(app);
    app.stop();
    await done;
    expect(count(host.output(), close(id))).toBe(1);
  });

  it("is not withdrawn where its raise owed no close, though kitty is learned before the app stops", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    const { app, done } = start(host, { terminalFeatures: { capabilities: declareCapabilities([], "iterm2") } });
    const id = app.notify("Done", undefined, { reportClicks: true });
    app.terminalFeatures = { ...app.terminalFeatures, capabilities: declareCapabilities([], "kitty") };
    app.stop();
    await done;
    expect(host.output()).not.toContain(close(id));
  });

  it("is withdrawn though the write that raised it threw, since a close by id does nothing to one that never arrived", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    let failing = true;
    const failingHost: ScriptedHost = { ...host, write: (data) => (failing && String(data).includes(";Done") ? (failing = false, (() => { throw new Error("EPIPE"); })()) : host.write(data)) };
    const { app, done } = start(failingHost);
    expect(() => app.notify("Done", undefined, { reportClicks: true })).toThrow("EPIPE");
    app.stop();
    await done;
    expect(host.output()).toMatch(/\x1b\]99;i=\w+:p=close;\x1b\\/);
  });
});

describe("an undo whose write throws", () => {
  it("leaves its change attempted, and the stop rejects with what the write threw", async () => {
    const host = scriptedHost({ cols: 20, rows: 4 });
    const failingHost: ScriptedHost = { ...host, write: (data) => (String(data) === `${ESC}[T-` ? (() => { throw new Error("EPIPE"); })() : host.write(data)) };
    const { app, done } = start(failingHost);
    const change = app.lastingChange()!;
    app.stop();
    await expect(done).rejects.toThrow("EPIPE");
    expect(change.state).toBe("attempted");
  });
});
