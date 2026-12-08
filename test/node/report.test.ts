/**
 * The reporter `installTraceback` and the node host's exit containment share
 * (`src/node/report.ts`): how a report reads, and how it is written to a
 * stderr that takes it in pieces, makes the writer wait, or is gone.
 *
 * [LAW:effects-at-boundaries] `writeAll` takes its one write as an argument,
 * so a full pipe and a reader that has left are written here as fakes that
 * answer the way the fd does — a forced interleaving, not a race in a real
 * pipe. test/node/exit-failure.test.ts runs the same writer on a real one.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import stripAnsi from "strip-ansi";
import { formatReport, setReportOptions, writeAll, type WriteFrom } from "../../src/node/report.js";

const BYTES = Buffer.from("a report written in pieces", "utf8");

/** An errno failure, as `fs.writeSync` throws one. */
function errno(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(code), { code });
}

/** A fake fd that takes at most `chunk` bytes a write, answering each write from `answers` first. */
function fd(chunk: number, answers: ("take" | NodeJS.ErrnoException | null)[] = []) {
  const taken: number[] = [];
  const write: WriteFrom = (bytes, offset) => {
    const answer = answers.length > 0 ? answers.shift() : "take";
    if (answer !== "take") throw answer;
    const end = Math.min(bytes.length, offset + chunk);
    taken.push(...bytes.subarray(offset, end));
    return end - offset;
  };
  return { write, taken: () => Buffer.from(taken).toString("utf8") };
}

describe("writeAll", () => {
  it("carries on from where a partial write stopped", () => {
    const sink = fd(3);
    writeAll(BYTES, sink.write);
    expect(sink.taken()).toBe(BYTES.toString("utf8"));
  });

  it("waits out a full pipe and resumes where it stopped", () => {
    const sink = fd(5, ["take", errno("EAGAIN"), errno("EAGAIN"), "take", errno("EAGAIN")]);
    writeAll(BYTES, sink.write);
    expect(sink.taken()).toBe(BYTES.toString("utf8"));
  });

  it.each([errno("EPIPE"), errno("EBADF"), errno("ENOSPC"), null])("drops the rest on %s and returns rather than throwing", (thrown) => {
    const sink = fd(5, ["take", thrown]);
    expect(() => writeAll(BYTES, sink.write)).not.toThrow();
    expect(sink.taken()).toBe(BYTES.subarray(0, 5).toString("utf8"));
  });
});

describe("formatReport", () => {
  afterEach(() => setReportOptions({}));

  function framed(): Error {
    const error = new Error("UNDO-FAILED");
    error.stack = ["Error: UNDO-FAILED", "    at undo (/app/a.ts:1:1)", "    at end (/app/b.ts:2:2)", "    at run (/app/c.ts:3:3)"].join("\n");
    return error;
  }

  it("puts the heading over the traceback", () => {
    const text = stripAnsi(formatReport(framed(), "An exit handler threw"));
    expect(text.indexOf("An exit handler threw")).toBeLessThan(text.indexOf("Error: UNDO-FAILED"));
    expect(text).toContain("undo /app/a.ts:1");
  });

  it("renders with the options installTraceback was last given", () => {
    setReportOptions({ maxFrames: 2 });
    expect(stripAnsi(formatReport(framed()))).toContain("... 1 frames omitted ...");
  });

  // A `Traceback` that renders is hard to come by on purpose — it reads every
  // caught value through guards — so the failure is a stand-in at that seam.
  it("gives the error as plain text when its report cannot be rendered", async () => {
    vi.resetModules();
    vi.doMock("../../src/renderables/traceback.js", () => ({
      Traceback: class {
        render(): never {
          throw new Error("RENDER-FAILED");
        }
      },
    }));
    const isolated = await import("../../src/node/report.js");
    const error = new Error("UNDO-FAILED");
    error.stack = "Error: UNDO-FAILED\n    at undo (/app/a.ts:1:1)";
    const text = isolated.formatReport(error, "An exit handler threw");
    vi.doUnmock("../../src/renderables/traceback.js");

    const lines = text.split("\n");
    expect(lines[0]).toBe("An exit handler threw");
    expect(lines[1]).toBe("Its report could not be rendered:");
    expect(lines[2]).toBe("Error: RENDER-FAILED");
    expect(text.endsWith("The error:\nError: UNDO-FAILED\n    at undo (/app/a.ts:1:1)\n")).toBe(true);
  });
});
