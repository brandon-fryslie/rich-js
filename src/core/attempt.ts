/**
 * A list of steps run whole: every step is attempted whatever another
 * throws, and what each threw is collected in the order it was thrown. What a
 * host runs to hand the terminal back, so a step that fails — a write to a
 * closed pty, a timer's cancel — cannot keep the alternate screen from being
 * left or the cursor from being shown.
 *
 * [LAW:single-enforcer] `App` and `Live` both hand a terminal back, and both
 * run their steps through here, so "a hand-back is attempted whole" is one
 * rule with one implementation.
 *
 * [LAW:no-silent-failure] Nothing a step throws is dropped: `raised` turns
 * the collected errors back into one thrown value — the one error as itself,
 * several as an `AggregateError` holding each.
 */

import { betweenPasses } from "./protocol.js";

/**
 * Runs every step and returns what each that threw threw. Between passes: an
 * exit asked from a view is the host's own act, so what its steps write is
 * not a write the view makes.
 */
export function attemptEach(steps: readonly (() => void)[]): unknown[] {
  return betweenPasses(() =>
    steps.flatMap((step) => {
      try {
        step();
        return [];
      } catch (error) {
        return [error];
      }
    }),
  );
}

/** One error as itself, several as one `AggregateError` holding each in the order it was thrown, `ended` naming what ended with them. */
export function raised(errors: readonly unknown[], ended: string): unknown {
  return errors.length === 1 ? errors[0] : new AggregateError(errors, `${ended} ended with ${errors.length} errors`);
}
