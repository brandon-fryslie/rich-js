/**
 * A lasting change to the terminal and the send that undoes it, recorded
 * together. A lasting change is one the terminal keeps after the bytes that
 * made it: a pushed kitty keyboard mode, the title saved on the title stack,
 * a notification whose clicks are reported. `ExitStack` is a run's record of
 * them, unwound last made first at exit, as Python's `contextlib.ExitStack`
 * unwinds its callbacks.
 *
 * [LAW:one-source-of-truth] A change and its undo are decided together, under
 * one set of features (`Lasting`), and the undo is kept. Features learned
 * later describe a different send: a pop decided at exit under a tmux layer
 * learned after the push is refused, while the push it pairs with still
 * stands on the terminal's stack.
 *
 * [LAW:effects-at-boundaries] Making or undoing a change returns the write
 * that does it and changes nothing; its record moves only as that write is
 * completed, whoever sends it and whatever else it is joined to — a painter's
 * frame carries the title's push and pop. A record is `held` once the bytes
 * that make it are written, and `attempted` once a write that made or undid it
 * threw, its outcome unknown. A change never made holds no record at all. Whether an attempted change is
 * undone is the undo's to say (`idempotent`). A close by id does nothing to a
 * notification that never arrived, while a second pop takes someone else's
 * entry off a stack, so that undo is `withheld`, and the send log says so.
 *
 * [LAW:parse-dont-validate] A change is made only with an undo that sends
 * bytes: `makeLasting` is the one door, and a record's undo is typed to hold
 * them, so `undone` always means an undo was written. A change whose undo the
 * features refuse would stand after exit, so it is not made, and the send log
 * says why.
 */

import { decisionWrite, notSent, plainWrite, type Arrival, type SendOutput, type TerminalSend, type TerminalWrite } from "./terminal-capabilities.js";

/**
 * What an undo puts back that someone else holds a record of: called as the
 * change's write is completed, it saves that, and returns what says it is
 * back, called once the undo's bytes are written. kitty's color stack, say,
 * saves the cursor color with a palette and its pop puts it back.
 */
export type Save = () => () => void;

/** An undo that puts back nothing anyone else holds a record of. */
export const SAVES_NOTHING: Save = () => () => {};

/** The send that undoes a lasting change, whether sending it again, or for a change that never arrived, does no more than sending it once, and what it puts back. */
export interface UndoSend {
  readonly send: TerminalSend;
  readonly idempotent: boolean;
  readonly save: Save;
}

/** A lasting change and its undo, decided together under one set of features. */
export interface Lasting {
  readonly made: TerminalSend;
  readonly undo: UndoSend;
}

/** Where one lasting change stands: owed its undo, its outcome unknown after a write that threw, undone, or left standing because its undo is not safe to send. */
export type UndoState = "held" | "attempted" | "undone" | "withheld";

/** One lasting change's record, and the handle that undoes it. */
export interface Undo {
  readonly state: UndoState;
  /**
   * The write that sends the undo while it is owed, or withholds it once
   * where it is not safe to send; otherwise a write of nothing. Where it
   * leaves the change is `state`, once that write is completed.
   */
  undo(): TerminalWrite;
}

/** What making a lasting change came to once its write was completed: made, with its record, or refused, with the decision not to send it. */
export type Made =
  | { readonly kind: "made"; readonly record: Undo }
  | { readonly kind: "refused"; readonly refused: TerminalSend };

// An undo that writes: what `makeLasting` makes a record with.
interface Undoing {
  readonly send: TerminalSend & { readonly bytes: string };
  readonly idempotent: boolean;
}

const NOTHING_OWED = plainWrite("");

// Where a write that makes or undoes a change leaves it: `reached` once its
// bytes are out, its outcome unknown once it threw.
const landed = (arrival: Arrival, reached: UndoState): UndoState => (arrival === "written" ? reached : "attempted");

class Change implements Undo {
  constructor(
    private readonly undoing: Undoing,
    public state: UndoState,
    // Says what the undo puts back is back: once, when its bytes are written.
    private readonly restore: () => void,
  ) {}

  undo(): TerminalWrite {
    switch (this.state) {
      case "undone":
      case "withheld":
        return NOTHING_OWED;
      case "attempted":
        if (!this.undoing.idempotent) {
          const withheld = notSent(this.undoing.send.feature, `not sent: the write that made or undid this change did not finish, and a second ${this.undoing.send.feature} may take what it did not put there (would be ${this.undoing.send.reason})`);
          return decisionWrite(withheld, () => (this.state = "withheld"));
        }
        return this.undoWrite();
      case "held":
        return this.undoWrite();
    }
  }

  // Undone as the write is completed, before the log hears it: a hand-back
  // the log starts finds nothing owed. What it puts back is back only where
  // its bytes were written, and this runs once: an undone record owes nothing.
  private undoWrite(): TerminalWrite {
    const { send } = this.undoing;
    return decisionWrite(send, (arrival) => {
      this.state = landed(arrival, "undone");
      if (arrival === "written") this.restore();
    });
  }
}

/**
 * The write that makes `lasting`. As it is completed, what it came to is
 * handed to `hold` — before the log hears it, so whoever made the change holds
 * its record whatever the write did. Where the change or its undo sends
 * nothing it is refused: logged as not sent, with no record.
 */
export function makeLasting({ made, undo }: Lasting, hold: (made: Made) => void): TerminalWrite {
  const undoBytes = undo.send.bytes;
  if (made.bytes === undefined || undoBytes === undefined) {
    const refused = made.bytes === undefined ? made : notSent(made.feature, `not sent: its undo would not be (${undo.send.reason}), so it would stand after the program ends (would be ${made.reason})`);
    return decisionWrite(refused, () => hold({ kind: "refused", refused }));
  }
  const undoing: Undoing = { send: { ...undo.send, bytes: undoBytes }, idempotent: undo.idempotent };
  return decisionWrite(made, (arrival) => hold({ kind: "made", record: new Change(undoing, landed(arrival, "held"), undo.save()) }));
}

/** A run's lasting changes, sent through one output and unwound last made first at exit. */
export class ExitStack {
  private readonly records: Undo[] = [];

  constructor(private readonly output: SendOutput) {}

  /** Makes `lasting` and holds its record for the unwind, handing it to `hold` too, for a caller that undoes it early. */
  make(lasting: Lasting, hold: (made: Made) => void = () => {}): void {
    this.output(() =>
      makeLasting(lasting, (made) => {
        if (made.kind === "made") this.records.push(made.record);
        hold(made);
      }),
    );
  }

  /** Sends `record`'s undo through this run's output: a change let go of before exit. */
  undo(record: Undo): void {
    this.output(() => record.undo());
  }

  /**
   * One step per record, the last made first: each sends its undo while it
   * is owed. For the caller to attempt every one whatever another throws.
   */
  unwind(): (() => void)[] {
    return [...this.records].reverse().map((record) => () => this.undo(record));
  }
}
