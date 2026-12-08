/**
 * Contract of a lasting change's record and of `ExitStack`: a change is
 * written and then held, its undo is the one decided with it, written once and
 * the last made first; a write that throws leaves the record `attempted` and
 * is logged as of unknown arrival; an attempted record's undo is written only
 * if it is idempotent, and otherwise withheld and logged once as not sent.
 *
 * [LAW:behavior-not-structure] Asserted on what reaches the output and the
 * send log, and on each record's state.
 */

import { describe, expect, it } from "vitest";

import { notSent, sender, type TerminalSend } from "../../src/core/terminal-capabilities.js";
import { ExitStack, makeLasting, type Lasting, type Undo } from "../../src/core/exit-stack.js";

const sent = (feature: string, bytes: string): TerminalSend => ({ feature, bytes, reason: "test", wrapped: false });
const pushed = (made: string, undo: string): Lasting => ({ made: sent("push", made), undo: { send: sent("pop", undo), idempotent: false } });
const raised = (made: string, undo: string): Lasting => ({ made: sent("raise", made), undo: { send: sent("close", undo), idempotent: true } });

// An output that records every write and every logged decision, and throws
// on the bytes it is told to while `throwing` holds them. A logged decision
// is its bytes; one whose write threw is its bytes and `?`; one not sent is
// `not sent <feature>`.
function output(throwing: Set<string> = new Set()) {
  const written: string[] = [];
  const logged: string[] = [];
  return {
    written,
    logged,
    send: sender(
      (bytes) => {
        if (throwing.has(bytes)) throw new Error(`write ${bytes}`);
        written.push(bytes);
      },
      (decided) => void logged.push(decided.bytes === undefined ? `not sent ${decided.feature}` : decided.arrival === "unknown" ? `${decided.bytes}?` : decided.bytes),
    ),
  };
}

const unwound = (stack: ExitStack): void => stack.unwind().forEach((step) => step());

describe("a lasting change's record", () => {
  it("is held once written, and its undo is written once and logged after its write", () => {
    const out = output();
    const record = makeLasting(out.send, pushed("P", "p"), () => {})!;
    expect(record.state).toBe("held");
    record.undo();
    record.undo();
    expect(record.state).toBe("undone");
    expect(out.written).toEqual(["P", "p"]);
    expect(out.logged).toEqual(["P", "p"]);
  });

  it("is not made where its decision sends nothing, and the decision is logged", () => {
    const out = output();
    let held: Undo | undefined;
    expect(makeLasting(out.send, { made: notSent("push", "refused"), undo: { send: sent("pop", "p"), idempotent: false } }, (record) => (held = record))).toBeUndefined();
    expect(held).toBeUndefined();
    expect(out.written).toEqual([]);
    expect(out.logged).toEqual(["not sent push"]);
  });

  it("is not made where its undo sends nothing, since it would stand after the program ends, and the send log says why", () => {
    const out = output();
    let held: Undo | undefined;
    expect(makeLasting(out.send, { made: sent("push", "P"), undo: { send: notSent("pop", "refused"), idempotent: false } }, (record) => (held = record))).toBeUndefined();
    expect(held).toBeUndefined();
    expect(out.written).toEqual([]);
    expect(out.logged).toEqual(["not sent push"]);
  });

  it("is handed to whoever holds it before the write, so a write that throws leaves it held by them, attempted", () => {
    const out = output(new Set(["P"]));
    let held: Undo | undefined;
    expect(() => makeLasting(out.send, pushed("P", "p"), (record) => (held = record))).toThrow("write P");
    expect(held?.state).toBe("attempted");
    expect(out.logged).toEqual(["P?"]);
  });

  describe("attempted, its write's outcome unknown", () => {
    // [LAW:behavior-not-structure] The same failures for each kind of undo:
    // what the terminal is written afterwards, and what the log says of it,
    // is the whole difference.
    it.each([
      ["a pop, which a second write would take off someone else's stack, is withheld and logged as not sent", pushed, [], ["not sent pop"], "withheld"],
      ["a close by id, which does nothing more when sent again, is written", raised, ["u"], ["u"], "undone"],
    ] as const)("%s, once", (_, lasting, afterwards, loggedAfterwards, settled) => {
      // The make's write throws.
      const failingMake = output(new Set(["M"]));
      let record: Undo | undefined;
      expect(() => makeLasting(failingMake.send, lasting("M", "u"), (held) => (record = held))).toThrow("write M");
      record!.undo();
      record!.undo();
      expect(record!.state).toBe(settled);
      expect(failingMake.written).toEqual(afterwards);
      expect(failingMake.logged).toEqual(["M?", ...loggedAfterwards]);

      // The undo's own write throws.
      const throwing = new Set(["u"]);
      const failingUndo = output(throwing);
      const made = makeLasting(failingUndo.send, lasting("M", "u"), () => {})!;
      expect(() => made.undo()).toThrow("write u");
      expect(made.state).toBe("attempted");
      throwing.clear();
      made.undo();
      made.undo();
      expect(made.state).toBe(settled);
      expect(failingUndo.written).toEqual(["M", ...afterwards]);
      expect(failingUndo.logged).toEqual(["M", "u?", ...loggedAfterwards]);
    });
  });
});

describe("a send whose write throws", () => {
  it("raises the write's error beside the send log's when recording it throws too, the write's first", () => {
    const write = new Error("EPIPE");
    const log = new Error("log");
    const throwing = sender(
      () => {
        throw write;
      },
      () => {
        throw log;
      },
    );
    let thrown: unknown;
    try {
      makeLasting(throwing, pushed("P", "p"), () => {});
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).errors).toEqual([write, log]);
  });
});

describe("an ExitStack", () => {
  it("unwinds every record still owed, the last made first, and one undone early is not written again", () => {
    const out = output();
    const stack = new ExitStack(out.send);
    stack.make(pushed("A", "a"));
    const b = stack.make(pushed("B", "b"))!;
    stack.make(pushed("C", "c"));
    b.undo();
    unwound(stack);
    expect(out.written).toEqual(["A", "B", "C", "b", "c", "a"]);
  });

  it("holds a change as its bytes are written, so an unwind its log starts undoes it", () => {
    const written: string[] = [];
    const stack: ExitStack = new ExitStack(
      sender(
        (bytes) => void written.push(bytes),
        // A send log that hands the terminal back as the push is logged.
        (decided) => {
          if (decided.bytes === "P") unwound(stack);
        },
      ),
    );
    const record = stack.make(pushed("P", "p"))!;
    expect(record.state).toBe("undone");
    expect(written).toEqual(["P", "p"]);
  });
});
