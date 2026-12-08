/**
 * An `App` in a real node process hands the terminal back on every path the
 * program can end by, and before any crash report prints.
 *
 * [LAW:verifiable-goals] The order that matters — the alternate screen left
 * before a report is written — is decided by node's crash sequence, which
 * `process.emit` in a unit test does not run. So each case runs
 * `fixtures/app-ending.ts` in a child `node` (`launch.ts`) with stdout and
 * stderr on one file, and a report drawn inside the alternate screen shows up
 * ahead of the byte that leaves it.
 *
 * The child's stdout is a file, not a terminal, so raw mode is a no-op there
 * and only the bytes are checked; raw mode's restoration is the unit suite's
 * (test/host/app.test.ts).
 */

import { existsSync } from "node:fs";
import { text } from "node:stream/consumers";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, it, expect } from "vitest";
import { decodeAnsi } from "../../src/core/ansi.js";
import { FIXTURES, launch } from "./launch.js";

const ALT_ON = "\x1b[?1049h";
const ALT_OFF = "\x1b[?1049l";

const count = (haystack: string, needle: string): number => haystack.split(needle).length - 1;

/** Output from the first frame on, with the frame on the alternate screen. */
function expectFrameThenRestore(output: string): void {
  expect(output.indexOf(ALT_ON)).toBeGreaterThanOrEqual(0);
  expect(output.indexOf("FRAME")).toBeGreaterThan(output.indexOf(ALT_ON));
  expect(output.indexOf(ALT_OFF)).toBeGreaterThan(output.indexOf("FRAME"));
  expect(count(output, ALT_OFF)).toBe(1);
}

describe("App in a real node process", () => {
  it.each([
    ["throw", "", "thrown after the first frame"],
    ["throw", "traceback", "thrown after the first frame"],
    ["reject", "", "rejected after the first frame"],
    ["reject", "traceback", "rejected after the first frame"],
  ])("a crash (%s, reporter %j) leaves the alternate screen before the report prints", async (ending, reporter, message) => {
    const { code, output } = await launch([ending, reporter]).ended;

    expect(code).toBe(1);
    expectFrameThenRestore(output);
    const report = output.indexOf(message);
    expect(report).toBeGreaterThan(output.indexOf(ALT_OFF));
  });

  it("the rich reporter reports a rejection in Traceback's shape", async () => {
    const { output } = await launch(["reject", "traceback"]).ended;
    const report = output.slice(output.indexOf(ALT_OFF));

    // The location is as long as the checkout's path, so it may fold across
    // lines, each continuing under its frame's indent, and it is colored when
    // the child's environment asks for color. All of it is there either way.
    const plain = decodeAnsi(report).plain;
    expect(plain.replaceAll("\n  ", "")).toContain(pathToFileURL(join(FIXTURES, "app-ending.ts")).href);
    expect(plain).not.toContain("    at ");
  });

  // On a pipe the program's own stderr writes are asynchronous, and a crash
  // can come while they are still queued. The rich reporter waits for them,
  // so its report follows all of the program's output, never lands inside it.
  it("the rich reporter writes its report after the program's own stderr, on a pipe", async () => {
    const app = launch(["flood", "traceback"], () => true, "pipe");
    const stderr = decodeAnsi(await text(app.stderr)).plain;
    const { code } = await app.ended;

    expect(code).toBe(1);
    expect(count(stderr, "NOISE ")).toBe(40_000);
    expect(stderr.indexOf("thrown after the flood")).toBeGreaterThan(stderr.indexOf("NOISE-END"));
  });

  it("a terminating signal hands the terminal back and still terminates", async () => {
    const { code, signal, output } = await launch(["signal"], (sofar, child) => {
      if (!sofar.includes("FRAME")) return false;
      process.kill(child.pid, "SIGTERM");
      return true;
    }).ended;

    expect(signal).toBe("SIGTERM");
    expect(code).toBeNull();
    expectFrameThenRestore(output);
  });

  it("process.exit hands the terminal back and keeps its code", async () => {
    const { code, output } = await launch(["exit"]).ended;

    expect(code).toBe(3);
    expectFrameThenRestore(output);
  });

  // The program ends while a render pass is in progress: the hand-back runs
  // there and then, between passes, before node's exit completes.
  it("process.exit from inside a view hands the terminal back and keeps its code", async () => {
    const { code, output } = await launch(["exit-in-view"]).ended;

    expect(code).toBe(3);
    expectFrameThenRestore(output);
    expect(count(output, "FRAME")).toBe(1);
  });

  it("stopping hands the terminal back and lets the program end", async () => {
    const { code, output } = await launch(["stop"]).ended;

    expect(code).toBe(0);
    expectFrameThenRestore(output);
  });

  // The child's group has no shell above it, so the kernel discards the
  // SIGTSTP, as it discards Ctrl+Z's in a job no shell controls: the program
  // goes on at once. Being stopped and continued is the same return from
  // `kill`, later, and is checked by hand under a pty.
  it("suspending hands the terminal back, then takes it back and repaints", async () => {
    const { code, output } = await launch(["suspend"]).ended;

    expect(code).toBe(0);
    const phases = output.split(ALT_OFF);
    expect(phases).toHaveLength(3);
    expect(phases[0]).toContain(ALT_ON);
    expect(phases[0]).toContain("FRAME");
    expect(phases[1]).toContain(ALT_ON);
    expect(phases[1]).toContain("FRAME");
  });

  it("a fixture still running when its test ends leaves no process and no directory", async () => {
    let framed!: () => void;
    const painted = new Promise<void>((resolve) => (framed = resolve));
    const app = launch(["signal"], (sofar) => {
      if (!sofar.includes("FRAME")) return false;
      framed();
      return true;
    });
    // A fixture that ends before it paints is that failure, shown with its output.
    expect(await Promise.race([painted, app.ended])).toBeUndefined();

    await app.stop();

    expect((await app.ended).signal).toBe("SIGKILL");
    expect(() => process.kill(-app.pid, 0)).toThrow(expect.objectContaining({ code: "ESRCH" }));
    expect(existsSync(app.dir)).toBe(false);
  });
});
