/**
 * Contract of a lasting change's record, of `ExitStack`, and of the road
 * their writes take to the send log: a change is written and then held, its undo is the one decided with it, written once and
 * the last made first; a write that throws leaves the record `attempted` and
 * is logged as of unknown arrival; an attempted record's undo is written only
 * if it is idempotent, and otherwise withheld and logged once as not sent.
 *
 * [LAW:behavior-not-structure] Asserted on what reaches the output and the
 * send log, and on each record's state.
 */

import { describe, expect, it } from "vitest";

import { declareCapabilities, decisionWrite, joined, notSent, sendLog, sender, type TerminalFeatures, type TerminalSend, type TerminalWrite } from "../../src/core/terminal-capabilities.js";
import { ExitStack, SAVES_NOTHING, makeLasting, type Lasting, type Made, type Save, type Undo } from "../../src/core/exit-stack.js";

const sent = (feature: string, bytes: string): TerminalSend => ({ feature, bytes, reason: "test", wrapped: false });
const pushed = (made: string, undo: string): Lasting => ({ made: sent("push", made), undo: { send: sent("pop", undo), idempotent: false, save: SAVES_NOTHING } });
const raised = (made: string, undo: string): Lasting => ({ made: sent("raise", made), undo: { send: sent("close", undo), idempotent: true, save: SAVES_NOTHING } });

// A send log that hands each decision to `onSend`.
const logTo = (onSend: (decided: TerminalSend) => void) => sendLog((): TerminalFeatures => ({ capabilities: declareCapabilities([], "other"), policy: "strict", layers: [], onSend }));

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
      logTo((decided) => void logged.push(decided.bytes === undefined ? `not sent ${decided.feature}` : decided.arrival === "unknown" ? `${decided.bytes}?` : decided.bytes)),
    ),
  };
}

// What `lasting` made through `out` came to, if its write was completed.
function made(out: ReturnType<typeof output>, lasting: Lasting): Made | undefined {
  let came: Made | undefined;
  out.send(() => makeLasting(lasting, (outcome) => (came = outcome)));
  return came;
}

// The record of a change that was made.
function recordOf(outcome: Made | undefined): Undo {
  if (outcome?.kind !== "made") throw new Error(`no record: the change came to ${JSON.stringify(outcome)}`);
  return outcome.record;
}

const unwound = (stack: ExitStack): void => stack.unwind().forEach((step) => step());

describe("a lasting change's record", () => {
  it("is held once written, and its undo is written once and logged after its write", () => {
    const out = output();
    const record = recordOf(made(out, pushed("P", "p")));
    expect(record.state).toBe("held");
    out.send(() => record.undo());
    out.send(() => record.undo());
    expect(record.state).toBe("undone");
    expect(out.written).toEqual(["P", "p"]);
    expect(out.logged).toEqual(["P", "p"]);
  });

  it("does not exist until the write that makes it is sent, and an undo never sent leaves it owed", () => {
    const out = output();
    let held: Undo | undefined;
    const write = makeLasting(pushed("P", "p"), (outcome) => (held = recordOf(outcome)));
    expect(held).toBeUndefined();
    out.send(() => write);
    held!.undo();
    expect(held!.state).toBe("held");
    expect(out.written).toEqual(["P"]);
  });

  it("is not made where its decision sends nothing, and the decision is logged", () => {
    const out = output();
    expect(made(out, { made: notSent("push", "refused"), undo: { send: sent("pop", "p"), idempotent: false, save: SAVES_NOTHING } })).toEqual({ kind: "refused", refused: notSent("push", "refused") });
    expect(out.written).toEqual([]);
    expect(out.logged).toEqual(["not sent push"]);
  });

  it("is not made where its undo sends nothing, since it would stand after the program ends, and the send log says why", () => {
    const out = output();
    expect(made(out, { made: sent("push", "P"), undo: { send: notSent("pop", "refused"), idempotent: false, save: SAVES_NOTHING } })).toMatchObject({ kind: "refused", refused: { feature: "push", bytes: undefined, reason: expect.stringContaining("its undo would not be (refused)") } });
    expect(out.written).toEqual([]);
    expect(out.logged).toEqual(["not sent push"]);
  });

  it("is handed to whoever holds it as the write ends, so a write that throws leaves it held by them, attempted", () => {
    const out = output(new Set(["P"]));
    let held: Undo | undefined;
    expect(() => out.send(() => makeLasting(pushed("P", "p"), (outcome) => (held = recordOf(outcome))))).toThrow("write P");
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
      expect(() => failingMake.send(() => makeLasting(lasting("M", "u"), (outcome) => (record = recordOf(outcome))))).toThrow("write M");
      failingMake.send(() => record!.undo());
      failingMake.send(() => record!.undo());
      expect(record!.state).toBe(settled);
      expect(failingMake.written).toEqual(afterwards);
      expect(failingMake.logged).toEqual(["M?", ...loggedAfterwards]);

      // The undo's own write throws.
      const throwing = new Set(["u"]);
      const failingUndo = output(throwing);
      const kept = recordOf(made(failingUndo, lasting("M", "u")));
      expect(() => failingUndo.send(() => kept.undo())).toThrow("write u");
      expect(kept.state).toBe("attempted");
      throwing.clear();
      failingUndo.send(() => kept.undo());
      failingUndo.send(() => kept.undo());
      expect(kept.state).toBe(settled);
      expect(failingUndo.written).toEqual(["M", ...afterwards]);
      expect(failingUndo.logged).toEqual(["M", "u?", ...loggedAfterwards]);
    });
  });
});

describe("a write", () => {
  it("is built only by the library's constructors, so the send log never hears a decision its bytes do not carry", () => {
    const pop = sent("pop", "p");
    // @ts-expect-error a decision whose bytes are not the write's: logged as sent, never written
    const forged: TerminalWrite = { bytes: "", decisions: [pop], completed: () => {} };
    const out = output();
    out.send(() => decisionWrite(pop));
    expect(out.written).toEqual(["p"]);
    expect(forged.decisions).toEqual([pop]);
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
      logTo(() => {
        throw log;
      }),
    );
    let thrown: unknown;
    try {
      throwing(() => makeLasting(pushed("P", "p"), () => {}));
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).errors).toEqual([write, log]);
  });
});

describe("the send log", () => {
  it("hears every decision a write carried when the handler throws at one, and raises what it threw", () => {
    const heard: string[] = [];
    const thrown = new Error("onSend");
    const send = sender(
      () => {},
      logTo((decided) => {
        heard.push(decided.feature);
        if (decided.feature === "a") throw thrown;
      }),
    );
    expect(() => send(() => joined([sent("a", "a"), sent("b", "b"), sent("c", "c")].map((decided) => decisionWrite(decided))))).toThrow(thrown);
    expect(heard).toEqual(["a", "b", "c"]);
  });

  it("hears a write a handler makes after the rest of the write it was hearing, in the order the bytes went out", () => {
    const written: string[] = [];
    const heard: string[] = [];
    const send = sender(
      (bytes) => void written.push(bytes),
      logTo((decided) => {
        heard.push(decided.feature);
        // A handler that writes as it hears the first decision: the app's
        // hand-back, started from the log.
        if (decided.feature === "a") send(() => decisionWrite(sent("x", "X")));
      }),
    );
    send(() => joined([decisionWrite(sent("a", "a")), decisionWrite(sent("b", "b"))]));
    expect(written).toEqual(["ab", "X"]);
    expect(heard).toEqual(["a", "b", "x"]);
  });

  it("raises what a handler throws at a write made from the log from the write being heard, since the nested write returns before it is heard", () => {
    const heard: string[] = [];
    const thrown = new Error("onSend at x");
    let nested: "returned" | "threw" | undefined;
    const send = sender(
      () => {},
      logTo((decided) => {
        heard.push(decided.feature);
        if (decided.feature === "x") throw thrown;
        if (decided.feature !== "a") return;
        try {
          send(() => decisionWrite(sent("x", "X")));
          nested = "returned";
        } catch {
          nested = "threw";
        }
      }),
    );
    expect(() => send(() => joined([decisionWrite(sent("a", "a")), decisionWrite(sent("b", "b"))]))).toThrow(thrown);
    expect(nested).toBe("returned");
    expect(heard).toEqual(["a", "b", "x"]);
  });
});

describe("what an undo puts back", () => {
  // A save that records, in `events`, when it saved and when it said what it saved is back.
  const saving = (events: string[], name: string): Save => () => {
    events.push(`save ${name}`);
    return () => void events.push(`back ${name}`);
  };
  const saved = (made: string, undo: string, events: string[]): Lasting => ({ made: sent("push", made), undo: { send: sent("pop", undo), idempotent: false, save: saving(events, made) } });

  it("is saved as the change is written, and back once as its undo is written, the last made first, however often it is undone", () => {
    const events: string[] = [];
    const out = output();
    const stack = new ExitStack(out.send);
    stack.make(saved("A", "a", events));
    let b: Undo | undefined;
    stack.make(saved("B", "b", events), (outcome) => (b = recordOf(outcome)));
    expect(events).toEqual(["save A", "save B"]);
    unwound(stack);
    stack.undo(b!);
    unwound(stack);
    expect(events).toEqual(["save A", "save B", "back B", "back A"]);
  });

  it("is not back where the undo is withheld, or where its write threw", () => {
    const events: string[] = [];
    const withheld = output(new Set(["P"]));
    let record: Undo | undefined;
    expect(() => withheld.send(() => makeLasting(saved("P", "p", events), (outcome) => (record = recordOf(outcome))))).toThrow("write P");
    withheld.send(() => record!.undo());
    const throwing = output(new Set(["q"]));
    let other: Undo | undefined;
    throwing.send(() => makeLasting(saved("Q", "q", events), (outcome) => (other = recordOf(outcome))));
    expect(() => throwing.send(() => other!.undo())).toThrow("write q");
    expect(events).toEqual(["save P", "save Q"]);
  });
});

describe("an ExitStack", () => {
  it("unwinds every record still owed, the last made first, and one undone early is not written again", () => {
    const out = output();
    const stack = new ExitStack(out.send);
    stack.make(pushed("A", "a"));
    let b: Undo | undefined;
    stack.make(pushed("B", "b"), (outcome) => (b = recordOf(outcome)));
    stack.make(pushed("C", "c"));
    stack.undo(b!);
    unwound(stack);
    expect(out.written).toEqual(["A", "B", "C", "b", "c", "a"]);
  });

  it("holds a change as its bytes are written, so an unwind its log starts undoes it", () => {
    const written: string[] = [];
    const stack: ExitStack = new ExitStack(
      sender(
        (bytes) => void written.push(bytes),
        // A send log that hands the terminal back as the push is logged.
        logTo((decided) => {
          if (decided.bytes === "P") unwound(stack);
        }),
      ),
    );
    let record: Undo | undefined;
    stack.make(pushed("P", "p"), (outcome) => (record = recordOf(outcome)));
    expect(record!.state).toBe("undone");
    expect(written).toEqual(["P", "p"]);
  });
});
