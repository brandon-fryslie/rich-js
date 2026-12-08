/**
 * Contract of `installTraceback` — the node-seam crash renderer.
 *
 * [LAW:behavior-not-structure] The assertions are what an operator observes: a
 * crash produces `Traceback`-shaped output on stderr rather than node's raw
 * stack dump, and the process exits 1. Dispatch is node's own — the tests
 * register through `process.on` and let the real `EventEmitter` deliver — so
 * what is stubbed is only the three edges (`stderr.write`, `writeReport`,
 * `exit`) that would otherwise write into the test runner or take it down.
 *
 * The tell that output went through `Traceback` and not the raw `error.stack`
 * is the frame shape: `Traceback` renders `"  fn file:line"`, where a raw
 * stack renders `"    at fn (file:line:col)"`. Every test asserts on
 * ANSI-stripped text so color depth cannot make them flap.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import stripAnsi from "strip-ansi";

import { installTraceback } from "../../src/node/traceback.js";
import { formatReport, writeReport } from "../../src/node/report.js";

// The report is written to fd 2 by `writeReport`, which would write into the
// test runner's own stderr; it is recorded instead. `formatReport` is real.
vi.mock("../../src/node/report.js", async (original) => ({
  ...(await original<typeof import("../../src/node/report.js")>()),
  writeReport: vi.fn(),
}));

/** The drain callbacks of the empty writes to `process.stderr`, held unfired so
 *  tests can observe what happens before and after the program's output lands. */
let drains: (() => void)[];
/** Each report written, with the exit code set when it was written. */
let reports: { text: string; exitCode: number | undefined }[];
let exitCode: number | undefined;
let savedListeners: {
  uncaughtException: NodeJS.UncaughtExceptionListener[];
  unhandledRejection: NodeJS.UnhandledRejectionListener[];
};
let savedColumns: string | undefined;

beforeEach(() => {
  drains = [];
  reports = [];
  exitCode = undefined;
  vi.mocked(writeReport).mockImplementation((text) => {
    reports.push({ text, exitCode });
  });

  // Pin the width the installer's Console reads, so a narrow terminal cannot
  // wrap a frame path mid-token and break the assertions.
  savedColumns = process.env["COLUMNS"];
  process.env["COLUMNS"] = "200";

  savedListeners = {
    uncaughtException: process.listeners("uncaughtException"),
    unhandledRejection: process.listeners("unhandledRejection"),
  };
  process.removeAllListeners("uncaughtException");
  process.removeAllListeners("unhandledRejection");

  vi.spyOn(process.stderr, "write").mockImplementation(
    ((text: string, flush: () => void) => {
      expect(text).toBe("");
      drains.push(flush);
      return true;
    }) as unknown as typeof process.stderr.write,
  );
  vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
    exitCode = code;
  }) as unknown as typeof process.exit);
});

afterEach(() => {
  vi.restoreAllMocks();
  process.removeAllListeners("uncaughtException");
  process.removeAllListeners("unhandledRejection");
  for (const listener of savedListeners.uncaughtException) {
    process.on("uncaughtException", listener);
  }
  for (const listener of savedListeners.unhandledRejection) {
    process.on("unhandledRejection", listener);
  }
  if (savedColumns === undefined) {
    delete process.env["COLUMNS"];
  } else {
    process.env["COLUMNS"] = savedColumns;
  }
});

/** The single report the installer wrote once stderr drained, ANSI stripped. */
function reported(): string {
  expect(drains).toHaveLength(1);
  drains[0]!();
  expect(reports).toHaveLength(1);
  return stripAnsi(reports[0]!.text);
}

describe("installTraceback", () => {
  it("renders an uncaught exception through Traceback", () => {
    installTraceback();
    const error = new Error("sync boom");

    process.emit("uncaughtException", error, "uncaughtException");

    const output = reported();
    expect(output).toContain("Error: sync boom");
    // Frames present, in Traceback's shape rather than the raw stack's.
    expect(output).toContain("traceback.test.ts");
    expect(output).not.toContain("    at ");
  });

  // Reported beside the uncaught channel, a rejection would skip the
  // `uncaughtExceptionMonitor` phase a terminal is handed back in, and draw
  // inside the alternate screen. Thrown into it, it reaches the one report
  // after that phase — test/node/crash-order.test.ts runs that in a real
  // process; here, what the listener does with the reason, and that it does
  // so after every other listener has heard the rejection.
  it("throws an unhandled rejection's reason into the uncaught channel, unwrapped, after its other listeners", () => {
    const deferred: (() => void)[] = [];
    vi.stubGlobal("queueMicrotask", (task: () => void) => deferred.push(task));
    installTraceback();
    const heard: unknown[] = [];
    process.on("unhandledRejection", (reason) => heard.push(reason));
    const reason = { code: 42 };

    process.emit("unhandledRejection", reason, Promise.resolve());
    vi.unstubAllGlobals();

    expect(heard).toEqual([reason]);
    expect(deferred).toHaveLength(1);
    let thrown: unknown;
    try {
      deferred[0]!();
    } catch (caught) {
      thrown = caught;
    }
    expect(thrown).toBe(reason);
    expect(drains).toHaveLength(0);
  });

  it("names a non-Error payload and shows no borrowed frames", () => {
    installTraceback();

    process.emit("uncaughtException", { code: 42 } as unknown as Error, "uncaughtException");

    const output = reported();
    expect(output).toContain("NonError");
    expect(output).toContain("code: 42");
    // A thrown plain object has no call site; rich-js's own frames would be
    // a lie about where the fault is.
    expect(output).not.toContain("src/node/traceback");
  });

  // `throw "boom"` is legal JS and node delivers the raw value, even though
  // `@types/node` annotates the payload as `Error`. Without a conversion the
  // renderable reads `.name`/`.message` off a string and reports an empty
  // "Error: ", discarding the one detail a crash report exists to carry.
  it("renders a non-Error uncaught payload rather than discarding it", () => {
    installTraceback();

    process.emit(
      "uncaughtException",
      "raw string boom" as unknown as Error,
      "uncaughtException",
    );

    const output = reported();
    expect(output).toContain("NonError");
    expect(output).toContain("raw string boom");
  });

  it("reports a native error whose message is not a string under its own name", () => {
    installTraceback();
    const error = new Error("replaced");
    (error as { message: unknown }).message = undefined;

    process.emit("uncaughtException", error, "uncaughtException");

    const output = reported();
    expect(output.startsWith("Error: undefined\n")).toBe(true);
    // Its frames are salvaged and parsed, not lost with the handler.
    expect(output).toMatch(/^  \S*traceback\.test\.ts:\d+$/m);
  });

  it("replaces the previous handler instead of accumulating listeners", () => {
    installTraceback();
    installTraceback();
    installTraceback({ maxFrames: 2 });

    expect(process.listenerCount("uncaughtException")).toBe(1);
    expect(process.listenerCount("unhandledRejection")).toBe(1);

    // Last call wins, options included — a re-install is not silently ignored.
    process.emit("uncaughtException", deepError(6), "uncaughtException");
    expect(reported()).toContain("frames omitted");
  });

  it("passes TracebackOptions through to the renderable", () => {
    installTraceback({ maxFrames: 2 });

    process.emit("uncaughtException", deepError(6), "uncaughtException");

    expect(reported()).toContain("frames omitted");
  });

  // An error a host's exit handler throws is reported by the same reporter,
  // so it reads as a crash would — the last call's options included.
  it("renders every report the process writes with its options, not only the crash's", () => {
    installTraceback({ maxFrames: 2 });
    expect(formatReport(deepError(6), "An exit handler threw")).toContain("frames omitted");

    installTraceback();
    expect(formatReport(deepError(6), "An exit handler threw")).not.toContain("frames omitted");
  });

  // An error from a `node:vm` context is a real error with real frames, but
  // its prototype comes from that realm, so `instanceof Error` says no. A
  // crash reporter that discarded its stack would drop the frames in the one
  // place they matter.
  it("keeps the frames of an error from another realm", async () => {
    const vm = await import("node:vm");
    let realmError: unknown;
    try {
      vm.runInNewContext("throw new Error('from another realm')");
    } catch (caught) {
      realmError = caught;
    }
    expect(realmError instanceof Error).toBe(false);

    installTraceback();
    process.emit("uncaughtException", realmError as Error, "uncaughtException");

    const output = reported();
    expect(output).toContain("Error: from another realm");
    expect(output).toContain("evalmachine");
    expect(output).not.toContain("NonError");
  });

  it("salvages the stack of a duck-typed thrower", () => {
    installTraceback();

    process.emit(
      "uncaughtException",
      { stack: "  at doWork (handmade.ts:99:1)" } as unknown as Error,
      "uncaughtException",
    );

    const output = reported();
    expect(output).toContain("NonError");
    // `inspect` puts the raw stack string in the message, so asserting on the
    // file name alone would pass with the stack discarded. Only a *parsed*
    // frame renders as "doWork handmade.ts:99" — no `at`, no parens, no column.
    expect(output).toContain("doWork handmade.ts:99");
  });

  // A cascade — cleanup rejecting a promise while the first report drains —
  // would otherwise start a second write and a second exit, and whichever
  // drained first would cut the other off mid-frame.
  it("reports only the first crash when a second lands mid-report", () => {
    installTraceback();

    process.emit("uncaughtException", new Error("the fault"), "uncaughtException");
    process.emit("uncaughtException", new Error("the wake"), "unhandledRejection");

    const output = reported();
    expect(output).toContain("the fault");
    expect(output).not.toContain("the wake");
  });

  it("writes the report and exits 1 only once the program's own stderr has drained", () => {
    installTraceback();

    process.emit("uncaughtException", new Error("boom"), "uncaughtException");

    // The program's output is outstanding: a report written now would land in
    // the middle of it, and exiting now would cut it off.
    expect(reports).toHaveLength(0);
    expect(exitCode).toBeUndefined();

    drains[0]!();
    expect(reports).toEqual([expect.objectContaining({ exitCode: undefined })]);
    expect(exitCode).toBe(1);
  });
});

/** An error with at least `depth` stack frames, for the maxFrames check. */
function deepError(depth: number): Error {
  if (depth === 0) return new Error("deep");
  return deepError(depth - 1);
}
