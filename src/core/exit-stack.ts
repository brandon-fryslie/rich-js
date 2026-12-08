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
 * are written, and `attempted` while a write that makes or undoes it is under
 * way, so a write that throws leaves it `attempted`, its outcome unknown. A
 * change never made holds no record at all. Whether an attempted change is
 * undone is the undo's to say (`idempotent`). A close by id does nothing to a
 * notification that never arrived, while a second pop takes someone else's
 * entry off a stack, so that undo is `withheld`, and the send log says so.
 */

import { notSent, type TerminalSend } from "./terminal-capabilities.js";

/** Where a decision goes when it is sent: its bytes to the output, then the decision to the send log. */
export interface SendOutput {
  write(bytes: string): void;
  log(decided: TerminalSend): void;
}

/**
 * [LAW:single-enforcer] Sends a decision: its bytes written, `written` run as
 * the write returns, then the decision logged. Every decision reaches the
 * log, one whose write threw included, with its arrival `unknown`.
 *
 * [LAW:no-silent-failure] A log that throws as it records a write that threw
 * does not hide the write's error: both are raised.
 */
export function send(output: SendOutput, decided: TerminalSend, written: () => void = () => {}): void {
  try {
    if (decided.bytes !== undefined) output.write(decided.bytes);
  } catch (error) {
    try {
      output.log({ ...decided, arrival: "unknown" });
    } catch (logged) {
      throw new AggregateError([error, logged], `${decided.feature}: the write threw, and so did the send log recording it`);
    }
    throw error;
  }
  written();
  output.log(decided);
}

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
  /** Writes the undo while it is owed, withholds it once where it is not safe to send, and otherwise does nothing. */
  undo(): void;
}

class Change implements Undo {
  state: UndoState = "attempted";

  constructor(
    private readonly output: SendOutput,
    private readonly undoing: UndoSend,
  ) {}

  undo(): void {
    if (this.state === "undone" || this.state === "withheld") return;
    if (this.state === "attempted" && !this.undoing.idempotent) {
      this.state = "withheld";
      this.output.log(notSent(this.undoing.send.feature, `not sent: the write that made or undid this change did not finish, and a second ${this.undoing.send.feature} may take what it did not put there (would be ${this.undoing.send.reason})`));
      return;
    }
    this.state = "attempted";
    send(this.output, this.undoing.send, () => (this.state = "undone"));
  }
}

/**
 * Makes `lasting`: its record handed to `hold` before the write, so whoever
 * made the change holds it whatever the write does, then the change written.
 * Returns the record, or `undefined` where the decision sends nothing, which
 * is logged all the same and holds no record.
 */
export function makeLasting(output: SendOutput, { made, undo }: Lasting, hold: (record: Undo) => void): Undo | undefined {
  if (made.bytes === undefined) {
    output.log(made);
    return undefined;
  }
  const change = new Change(output, undo);
  hold(change);
  send(output, made, () => (change.state = "held"));
  return change;
}

/** A run's lasting changes, unwound last made first at exit. */
export class ExitStack {
  private readonly records: Undo[] = [];

  constructor(private readonly output: SendOutput) {}

  /** Makes `lasting` and holds its record for the unwind. */
  make(lasting: Lasting): Undo | undefined {
    return makeLasting(this.output, lasting, (record) => this.records.push(record));
  }

  /**
   * One step per record, the last made first: each writes its undo while it
   * is owed. For the caller to attempt every one whatever another throws.
   */
  unwind(): (() => void)[] {
    return [...this.records].reverse().map((record) => () => record.undo());
  }
}
