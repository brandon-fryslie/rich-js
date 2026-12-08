/**
 * A list of steps run whole: every step is attempted whatever another
 * throws, and what each threw is collected in the order it was thrown. What
 * hands a terminal back runs its steps through here, so a step that fails, a
 * write to a closed pty, say, cannot keep the alternate screen from being
 * left, the cursor from being shown or an owed undo from being written.
 *
 * [LAW:single-enforcer] "A hand-back is attempted whole" is one rule with one
 * implementation: the App's hand-back, Live's and the painter's all run here.
 */

import { betweenPasses } from "./protocol.js";

/**
 * [LAW:no-silent-failure] Runs every step and returns what each that threw
 * threw, to be raised once all have run. Between passes: an exit asked from a
 * view is the host's own act, so what its steps write is not a write the view
 * makes.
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
