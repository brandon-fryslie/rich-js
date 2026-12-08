/**
 * Steps run whole: every one attempted whatever another throws, and what each
 * threw collected in the order it was thrown, to be raised once all have run.
 *
 * [LAW:single-enforcer] "Run every step, then raise what failed" is one rule
 * with one implementation. A hand-back runs its steps through here
 * (`attemptEach`, which adds that they run between passes), and so does the
 * road every write takes to the send log (`sender`), which sits below the
 * render passes and cannot reach `attemptEach`.
 */

/** [LAW:no-silent-failure] Runs every step and returns what each that threw threw. */
export function attemptAll(steps: readonly (() => void)[]): unknown[] {
  return steps.flatMap((step) => {
    try {
      step();
      return [];
    } catch (error) {
      return [error];
    }
  });
}

/** One error as itself, several as one `AggregateError` holding each in the order it was thrown, `ended` naming what ended with them. */
export function raised(errors: readonly unknown[], ended: string): unknown {
  return errors.length === 1 ? errors[0] : new AggregateError(errors, `${ended} ended with ${errors.length} errors`);
}
