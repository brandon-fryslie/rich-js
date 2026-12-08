/**
 * Frames — content that changes on a step sequence: a sequence of frames, each held
 * for its own seconds and looping, drawn as the one in progress at a time
 * the host hands in.
 *
 * An effect moves a cell's colors and may never change a glyph
 * (`./effect.ts`: "It changes how cells look, never which cells exist or who
 * drew them"). A frame is the other kind of motion — what the element shows
 * changes — so it is its own primitive and not a wider `Effect`, and the two
 * compose by nesting: `new Effected(sequence, …)` lights whichever frame is
 * up.
 *
 * [LAW:no-ambient-temporal-coupling] `t` is the frame's time, never a
 * clock read: whoever draws frames hands each one its time
 * (`RenderOptions.frame`), so the same `t` draws the same bytes at one
 * redraw a second or sixty. The host's rate is the host's. At sixty a frame
 * shows for exactly its step; at one a second a step shorter than a second is
 * skipped and a period of whole seconds freezes on one frame, and nothing
 * here adapts to that — the step sequence is `core/easing.ts`'s, the one timing
 * vocabulary, and a draw costs the same at `t = 0` and `t = 10⁶`.
 *
 * A `FrameSequence` is the frames prepared once — the step sequence, the one width,
 * each frame set into a line and padded — and an `Animation` of the frame
 * shown (`core/animation.ts`), placed like any other: drawn, its work is one
 * frame's — finding which, and copying it — so a draw costs the same over
 * ninety frames as over one. The sequence is a value its holder keeps, as
 * `Spinner` holds its two, not a memo here: nothing is looked up by key.
 *
 * The frame drawn is drawn until the next begins, and its cells say so: a
 * placed sequence stamps them with its validity (`Style.validity`,
 * `placedRender` in `core/animation.ts`), which rides up
 * through every container to whoever holds the composed frame
 * (`Segment.validUntil`), so a host drawing at `t` knows when to draw again,
 * and one drawing slower than the frames turn can see that it is skipping
 * them. Nothing an animation's `at` returns carries a stamp of its own: the
 * stamp is put on where the frame's time is known. Every frame draws the
 * same cells (below), so a turn is a paint change (`Animation.paintOnly`).
 *
 * Every frame is drawn at one width, the widest frame's, each padded on the
 * right to it, so whatever sits beside the frames never moves as they turn;
 * and the frame is a fragment of a line (`setIntoLine`), ending no line of
 * its own, so it sits among other cells. Frames are `RichText`, each free to
 * carry its own style, and read once, here: markup is a string's reading
 * under the console that draws it, which a frame handed to a template
 * binding has no console for, so the frame arrives read, as a `Group`'s
 * children do.
 */

import { Animation, placedRender, type Reads } from "../core/animation.js";
import { stepSequence, type StepSequence } from "../core/easing.js";
import type { RenderOptions } from "../core/protocol.js";
import type { Segment } from "../core/segment.js";
import { RichText } from "../core/text.js";
import { setIntoLine } from "./embed.js";

/** One frame: what it shows, and how long it is held, in seconds. */
export interface Frame {
  readonly text: RichText;
  readonly seconds: number;
}

/** A sequence of frames prepared to be drawn: built once, asked for the frame at a time. */
export class FrameSequence implements Animation<RichText> {
  /** Which frame is in progress when: the steps are the frames' seconds, in order. */
  readonly stepSequence: StepSequence;
  /** The width every frame draws at: the widest frame's, in cells. */
  readonly width: number;
  // Each frame as it draws: a line fragment padded to `width`, made once.
  private readonly _shown: readonly RichText[];
  // Which frame is shown when, each turn a paint change since every frame is `width` cells: what the sequence answers from.
  private readonly _turns: Animation<number>;

  constructor(frames: readonly Frame[]) {
    this.stepSequence = stepSequence(frames.map((frame) => frame.seconds));
    const texts = frames.map((frame) => setIntoLine(frame.text.copy()));
    const widths = texts.map((text) => text.cellLength);
    this.width = Math.max(...widths);
    this._shown = texts.map((text, i) => {
      // One picture: a slot narrower than the frame crops it, never folds
      // or wraps it onto a second line, which `measure` says it cannot take.
      text.noWrap = true;
      text.overflow = "crop";
      return text.padRight(this.width - widths[i]!);
    });
    this._turns = Animation.paintOnly(this.stepSequence);
  }

  /**
   * The frame in progress at `t`, at `width` cells, ending no line: a copy,
   * the caller's to change, carrying no word on when it changes — that is
   * stamped where it is placed, at the frame's time. `stepSequence.at`
   * refuses a `t` that is not finite.
   */
  at(t: number): RichText {
    return this._shown[this._turns.at(t)]!.copy();
  }

  /** When the frame in progress at `t` gives way to the next: the step sequence's answer, its steps being the frames'. */
  validUntil(t: number, moves?: Reads): number {
    return this._turns.validUntil(t, moves);
  }

  /** When the frame in progress at `t` began: the step sequence's answer. */
  validFrom(t: number, moves?: Reads): number {
    return this._turns.validFrom(t, moves);
  }

  /** The frames with their motion taken out: the step sequence's first frame, held, a copy as `at`'s is. */
  reduced(): Animation<RichText> {
    return Animation.map(this._turns.reduced(), (i) => this._shown[i]!.copy());
  }

  layoutSnapshot(): (() => boolean) | undefined {
    // The prepared pictures are private, and at() always returns a copy.
    return this.constructor === FrameSequence ? () => true : undefined;
  }

  render(options: RenderOptions): Iterable<Segment> {
    return placedRender(this, options);
  }

  /**
   * One width both ways, the same for every frame and reduced or not: a frame
   * is one picture, never wrapped apart at a space or narrowed as the frames
   * turn. Fitting it to the room is `Measurement.get`'s, as for every measurable.
   */
  measure(): { minimum: number; maximum: number } {
    return { minimum: this.width, maximum: this.width };
  }
}
