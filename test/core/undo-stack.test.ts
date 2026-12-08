/**
 * Contract of a take's `UndoStack`: a lasting change is written and then
 * held, its undo is the one decided with it, written once and the last change
 * first, a write that throws leaves the change `attempted`, and only an
 * idempotent undo is written for an attempted change: any other is withheld,
 * and the log says so.
 *
 * [LAW:behavior-not-structure] Asserted on what reaches the output and the
 * send log, and on each handle's state.
 */

import { describe, expect, it } from "vitest";

import { notSent, type TerminalSend } from "../../src/core/terminal-capabilities.js";
import { UndoStack, type UndoSend } from "../../src/core/undo-stack.js";

const sent = (feature: string, bytes: string): TerminalSend => ({ feature, bytes, reason: "test", wrapped: false });
const pop = (bytes: string): UndoSend => ({ send: sent("pop", bytes), idempotent: false });
const close = (bytes: string): UndoSend => ({ send: sent("close", bytes), idempotent: true });

// A stack over an output that records every write and every logged decision,
// and throws on the bytes it is told to, while `throwing` holds them.
function stack(throwing: Set<string> = new Set()): { undos: UndoStack; written: string[]; logged: string[] } {
  const written: string[] = [];
  const logged: string[] = [];
  const undos = new UndoStack({
    write: (bytes) => {
      if (throwing.has(bytes)) throw new Error(`write ${bytes}`);
      written.push(bytes);
    },
    // A decision whose write threw is logged with a `?`: its arrival is unknown.
    log: (decided) => logged.push(decided.bytes === undefined ? `refused ${decided.feature}` : decided.reason.includes("whether it arrived is unknown") ? `${decided.bytes}?` : decided.bytes),
  });
  return { undos, written, logged };
}

const releaseAll = (undos: UndoStack): void => undos.release().forEach((step) => step());

describe("an UndoStack", () => {
  it("writes a change, holds its undo, writes the undo once, and logs each after its write", () => {
    const { undos, written, logged } = stack();
    const change = undos.make(sent("push", "P"), pop("p"))!;
    expect(change.state).toBe("held");
    change.undo();
    change.undo();
    releaseAll(undos);
    expect(change.state).toBe("undone");
    expect(written).toEqual(["P", "p"]);
    expect(logged).toEqual(["P", "p"]);
  });

  it("holds nothing for a change its decision does not send, and logs the decision", () => {
    const { undos, written, logged } = stack();
    expect(undos.make(notSent("push", "refused"), pop("p"))).toBeUndefined();
    releaseAll(undos);
    expect(written).toEqual([]);
    expect(logged).toEqual(["refused push"]);
  });

  it("logs an undo its decision does not send, and writes nothing for it", () => {
    const { undos, written, logged } = stack();
    const change = undos.make(sent("raise", "R"), { send: notSent("close", "refused"), idempotent: true })!;
    releaseAll(undos);
    expect(change.state).toBe("undone");
    expect(written).toEqual(["R"]);
    expect(logged).toEqual(["R", "refused close"]);
  });

  it("releases every change still owed, the last made first", () => {
    const { undos, written } = stack();
    undos.make(sent("a", "A"), pop("a"));
    const b = undos.make(sent("b", "B"), pop("b"))!;
    undos.make(sent("c", "C"), pop("c"));
    b.undo();
    releaseAll(undos);
    expect(written).toEqual(["A", "B", "C", "b", "c", "a"]);
  });

  it("holds a change as its bytes are written, so a release the log starts undoes it", () => {
    const written: string[] = [];
    const undos: UndoStack = new UndoStack({
      write: (bytes) => written.push(bytes),
      // A send log that hands the terminal back as the push is logged.
      log: (decided) => {
        if (decided.bytes === "P") releaseAll(undos);
      },
    });
    const change = undos.make(sent("push", "P"), pop("p"))!;
    expect(change.state).toBe("undone");
    expect(written).toEqual(["P", "p"]);
  });

  it("makes no change once it is released, since nothing would undo it", () => {
    const { undos, written } = stack();
    releaseAll(undos);
    expect(() => undos.make(sent("push", "P"), pop("p"))).toThrow("a take handed back makes no lasting change (push)");
    expect(written).toEqual([]);
  });

  describe("a write that throws", () => {
    // [LAW:behavior-not-structure] The same two failures for each kind of
    // undo: what the terminal is written afterwards, and what the log says of
    // it, is the whole difference.
    it.each([
      ["a pop, which a second write would take off someone else's stack, is withheld and logged as not sent", pop, [], ["refused pop"], "withheld"],
      ["a close by id, which does nothing more when sent again, is written", close, ["u"], ["u"], "undone"],
    ] as const)("leaves the change attempted, and afterwards %s, once", (_, undo, afterwards, loggedAfterwards, settled) => {
      const failingMake = stack(new Set(["M"]));
      expect(() => failingMake.undos.make(sent("make", "M"), undo("u"))).toThrow("write M");
      releaseAll(failingMake.undos);
      releaseAll(failingMake.undos);
      expect(failingMake.written).toEqual(afterwards);
      expect(failingMake.logged).toEqual(["M?", ...loggedAfterwards]);

      const throwing = new Set(["u"]);
      const failingUndo = stack(throwing);
      const change = failingUndo.undos.make(sent("make", "M"), undo("u"))!;
      expect(() => change.undo()).toThrow("write u");
      expect(change.state).toBe("attempted");
      throwing.clear();
      releaseAll(failingUndo.undos);
      releaseAll(failingUndo.undos);
      expect(change.state).toBe(settled);
      expect(failingUndo.written).toEqual(["M", ...afterwards]);
      expect(failingUndo.logged).toEqual(["M", "u?", ...loggedAfterwards]);
    });
  });
});
