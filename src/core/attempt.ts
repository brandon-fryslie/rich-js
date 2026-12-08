/**
 * A hand-back's steps run whole, between passes: every step is attempted
 * whatever another throws (`attemptAll`), so a step that fails, a write to a
 * closed pty, say, cannot keep the alternate screen from being left, the
 * cursor from being shown or an owed undo from being written.
 *
 * [LAW:single-enforcer] "A hand-back is attempted whole" is one rule with one
 * implementation: the App's hand-back, Live's and the painter's all run here.
 */

import { attemptAll } from "./attempt-all.js";
import { betweenPasses } from "./protocol.js";

/**
 * [LAW:no-silent-failure] Runs every step and returns what each that threw
 * threw, to be raised once all have run (`raised`). Between passes: an exit
 * asked from a view is the host's own act, so what its steps write is not a
 * write the view makes.
 */
export function attemptEach(steps: readonly (() => void)[]): unknown[] {
  return betweenPasses(() => attemptAll(steps));
}
