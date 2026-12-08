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
 * [LAW:types-are-the-program] A record is `held` once the bytes that make it
 * are written, and `attempted` until then: from the call that makes or undoes
 * it to the return of the write that carries it, which may be a later write
 * than the call's own, as a painter's frame carries the title's push. So a
 * write that throws leaves it `attempted`, its outcome unknown. A
 * change never made holds no record at all. Whether an attempted change is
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

import { decisionWrite, notSent, type SendOutput, type TerminalSend } from "./terminal-capabilities.js";

/** The send that undoes a lasting change, and whether sending it again, or for a change that never arrived, does no more than sending it once. */
export interface UndoSend {
  readonly send: TerminalSend;
  readonly idempotent: boolean;
}

/** A lasting change and its undo, decided together under one set of features. */
export interface Lasting {
  readonly made: TerminalSend;
  readonly undo: UndoSend;
}

/** Where one lasting change stands: owed its undo, a write under way or thrown, undone, or left standing because its undo is not safe to send. */
export type UndoState = "held" | "attempted" | "undone" | "withheld";

/** One lasting change's record, and the handle that undoes it. */
export interface Undo {
  readonly state: UndoState;
  /**
   * Sends the undo while it is owed, withholds it once where it is not safe
   * to send, and otherwise does nothing. Where that leaves the change is
   * `state`, once the write carrying it is out: an output may carry it in a
   * later write, as a painter carries the title's pop in its frame's.
   */
  undo(): void;
}

// An undo that writes: what `makeLasting` makes a record with.
interface Undoing {
  readonly send: TerminalSend & { readonly bytes: string };
  readonly idempotent: boolean;
}

class Change implements Undo {
  state: UndoState = "attempted";

  constructor(
    private readonly output: SendOutput,
    private readonly undoing: Undoing,
  ) {}

  undo(): void {
    if (this.state === "undone" || this.state === "withheld") return;
    if (this.state === "attempted" && !this.undoing.idempotent) {
      this.state = "withheld";
      this.output(decisionWrite(notSent(this.undoing.send.feature, `not sent: the write that made or undid this change did not finish, and a second ${this.undoing.send.feature} may take what it did not put there (would be ${this.undoing.send.reason})`)));
      return;
    }
    this.state = "attempted";
    // Undone as the write returns, before the log hears it: a hand-back the
    // log starts finds nothing owed.
    this.output(decisionWrite(this.undoing.send, () => (this.state = "undone")));
  }
}

/**
 * Makes `lasting`: its record handed to `hold` before the write, so whoever
 * made the change holds it whatever the write does, then the change written.
 * Returns the record, or `undefined` where the change or its undo sends
 * nothing: the change is then logged as not sent and holds no record.
 */
export function makeLasting(output: SendOutput, { made, undo }: Lasting, hold: (record: Undo) => void): Undo | undefined {
  const undoBytes = undo.send.bytes;
  if (made.bytes === undefined || undoBytes === undefined) {
    output(decisionWrite(made.bytes === undefined ? made : notSent(made.feature, `not sent: its undo would not be (${undo.send.reason}), so it would stand after the program ends (would be ${made.reason})`)));
    return undefined;
  }
  const change = new Change(output, { send: { ...undo.send, bytes: undoBytes }, idempotent: undo.idempotent });
  hold(change);
  output(decisionWrite(made, () => (change.state = "held")));
  return change;
}

/** A run's lasting changes, unwound last made first at exit. */
export class ExitStack {
  private readonly records: Undo[] = [];

  constructor(private readonly output: SendOutput) {}

  /**
   * Makes `lasting` and holds its record for the unwind, handing it to `hold`
   * too, before the write, for a caller that undoes it early.
   */
  make(lasting: Lasting, hold: (record: Undo) => void = () => {}): Undo | undefined {
    return makeLasting(this.output, lasting, (record) => {
      this.records.push(record);
      hold(record);
    });
  }

  /**
   * One step per record, the last made first: each writes its undo while it
   * is owed. For the caller to attempt every one whatever another throws.
   */
  unwind(): (() => void)[] {
    return [...this.records].reverse().map((record) => () => record.undo());
  }
}
