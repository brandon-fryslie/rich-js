/**
 * A program on the node host whose exit handler throws still ends the way it
 * would have without the handler, and its stderr carries the handler's error.
 *
 * [LAW:verifiable-goals] How a program ended — the signal it died by, its exit
 * code, which exit listeners ran — is node's ending sequence, which only a
 * real process runs. Each case runs `fixtures/app-ending.ts` with an undo that
 * throws, and compares the ending with the one the same fixture has with no
 * undo (test/node/crash-order.test.ts).
 */

import { text } from "node:stream/consumers";
import { describe, it, expect } from "vitest";
import { decodeAnsi } from "../../src/core/ansi.js";
import { launch, type Drive } from "./launch.js";

const ALT_OFF = "\x1b[?1049l";
const HEADING = "An exit handler threw as the program ended";
const LATER = "LATER-EXIT-LISTENER";

/** Send SIGTERM once the first frame is up. */
const terminate: Drive = (output, child) => {
  if (!output.includes("FRAME")) return false;
  process.kill(child.pid, "SIGTERM");
  return true;
};

const plain = (output: string): string => decodeAnsi(output).plain;

describe("a throwing exit handler on the node host", () => {
  it("is reported, and a terminating signal still terminates", async () => {
    const { code, signal, output } = await launch(["signal", "", "fails"], terminate).ended;

    expect(signal).toBe("SIGTERM");
    expect(code).toBeNull();
    expect(plain(output)).toContain(HEADING);
    expect(plain(output)).toContain("Error: UNDO-FAILED");
  });

  it("is reported, and process.exit keeps its code and the exit listeners after it", async () => {
    const { code, output } = await launch(["exit", "", "fails"]).ended;

    expect(code).toBe(3);
    expect(plain(output)).toContain("Error: UNDO-FAILED");
    expect(output).toContain(LATER);
  });

  it("is reported, and a program that runs out of work still exits 0", async () => {
    const { code, output } = await launch(["stop", "", "fails"]).ended;

    expect(code).toBe(0);
    expect(plain(output)).toContain("Error: UNDO-FAILED");
    expect(output).toContain(LATER);
  });

  it.each(["", "traceback"])(
    "is reported after the terminal is handed back, and a crash (reporter %j) is still reported and exits 1",
    async (reporter) => {
      const { code, output } = await launch(["throw", reporter, "fails"]).ended;

      expect(code).toBe(1);
      const undoReport = output.indexOf("UNDO-FAILED");
      const crashReport = output.indexOf("thrown after the first frame");
      expect(undoReport).toBeGreaterThan(output.indexOf(ALT_OFF));
      // Node emits `uncaughtExceptionMonitor`, where the handler runs, ahead of
      // any crash report.
      expect(crashReport).toBeGreaterThan(undoReport);
    },
  );

  it("reports every member of an AggregateError it throws", async () => {
    const { code, output } = await launch(["exit", "", "aggregate"]).ended;

    expect(code).toBe(3);
    const report = plain(output);
    expect(report).toContain("AggregateError: UNDOS-FAILED");
    expect(report).toContain("errors[0]:");
    expect(report).toContain("Error: MEMBER-A");
    expect(report).toContain("errors[1]:");
    expect(report).toContain("Error: MEMBER-B");
    expect(output).toContain(LATER);
  });

  // The report is larger than the pipe, so the child fills it and waits on
  // the reader however soon the reader starts. How the writer waits and
  // resumes is forced step by step in test/node/report.test.ts; this is that
  // writer on a real pipe, ended by a real signal.
  it("delivers a report larger than a pipe holds whole, and still ends by its signal", async () => {
    const app = launch(["signal", "", "huge"], terminate, "pipe");

    const report = plain(await text(app.stderr));
    const { signal } = await app.ended;

    expect(signal).toBe("SIGTERM");
    expect(report.split("PART")).toHaveLength(40_001);
    expect(report).toContain("HUGE-END");
  });

  it("still ends by its signal when stderr's reader has gone", async () => {
    let sent = false;
    const app = launch(
      ["signal", "", "fails"],
      (output, child) => {
        if (!output.includes("FRAME")) return false;
        // The pipe is closed before the signal is sent, so the report's
        // write finds no reader.
        app.stderr.once("close", () => {
          sent = true;
          process.kill(child.pid, "SIGTERM");
        });
        app.stderr.destroy();
        return true;
      },
      "pipe",
    );

    const { signal } = await app.ended;

    expect(sent).toBe(true);
    expect(signal).toBe("SIGTERM");
  });
});
