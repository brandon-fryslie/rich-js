/**
 * The lasting changes one take of the terminal has made, each with the send
 * that undoes it. A lasting change is one the terminal keeps after the bytes
 * that made it: a pushed kitty keyboard mode, the title saved on the title
 * stack, a notification whose clicks are reported. Whoever hands the terminal
 * back owes it every undo still owed.
 *
 * [LAW:one-source-of-truth] An undo is decided when its change is made, under
 * the features that made it, and kept. Features learned later describe a
 * different send: a pop decided at the hand-back under a tmux layer learned
 * after the push is refused, while the push it should pair with still stands
 * on the terminal's stack.
 *
 * [LAW:types-are-the-program] A change is `held` once the bytes that make it
 * are written, and `attempted` while a write that makes or undoes it is under
 * way — so a write that throws leaves it `attempted`, the outcome unknown, and
 * never reads as a change the terminal does not hold. A change never made
 * holds no record at all. Whether an attempted change is undone is the
 * undo's to say (`idempotent`): a close by id does nothing to a notification
 * that never arrived, while a second pop takes someone else's entry off a
 * stack.
 *
 * [LAW:no-ambient-temporal-coupling] A record's state follows the bytes, not
 * the send log: it is set as each write returns, before the decision is
 * logged, so a hand-back the log starts reads what the terminal was written.
 */

import type { TerminalSend } from "./terminal-capabilities.js";

/** Where one lasting change stands: made and owed its undo, a write under way or thrown, or undone. */
export type UndoState = "held" | "attempted" | "undone";

/** The send that undoes a lasting change, and whether sending it again, or for a change that never arrived, does no more than sending it once. */
export interface UndoSend {
  readonly send: TerminalSend;
  readonly idempotent: boolean;
}

/** One lasting change's record, and the handle that undoes it early. */
export interface Undo {
  readonly state: UndoState;
  /** Writes the undo while it is owed; otherwise does nothing. */
  undo(): void;
}

/** Where a stack's decisions go: the bytes to the output, then the decision to the send log. */
export interface UndoOutput {
  write(bytes: string): void;
  log(decided: TerminalSend): void;
}

class Change implements Undo {
  state: UndoState = "attempted";

  constructor(
    private readonly output: UndoOutput,
    private readonly undoing: UndoSend,
  ) {}

  undo(): void {
    const owed = this.state === "held" || (this.state === "attempted" && this.undoing.idempotent);
    if (!owed) return;
    this.state = "attempted";
    if (this.undoing.send.bytes !== undefined) this.output.write(this.undoing.send.bytes);
    this.state = "undone";
    this.output.log(this.undoing.send);
  }
}

export class UndoStack {
  private readonly changes: Change[] = [];

  constructor(private readonly output: UndoOutput) {}

  /**
   * Makes a lasting change and records `undo`, decided with it. A change the
   * decision does not send holds nothing, and its decision is logged all the
   * same.
   */
  make(made: TerminalSend, undo: UndoSend): Undo | undefined {
    if (made.bytes === undefined) {
      this.output.log(made);
      return undefined;
    }
    const change = new Change(this.output, undo);
    this.changes.push(change);
    this.output.write(made.bytes);
    change.state = "held";
    this.output.log(made);
    return change;
  }

  /**
   * One step per change, the last made first, as a stack is unwound: each
   * writes its change's undo while it is owed. For the caller to attempt every
   * one whatever another throws.
   */
  release(): (() => void)[] {
    return [...this.changes].reverse().map((change) => () => change.undo());
  }
}
