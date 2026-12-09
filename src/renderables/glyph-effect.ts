/**
 * GlyphEffected — a renderable whose finished cells' glyphs pass through a
 * glyph effect at a moment `t`: the glyph half of `Effected` (`./effect.ts`),
 * built to its contract.
 *
 * A glyph effect is the color effect's two-stage shape with a glyph where
 * the colors were: for the cells an element draws in a frame, an
 * `Animation` (`../core/animation.ts`) of what is done to them. The first
 * stage is handed every cell once a frame (`GlyphCell`), blanks included —
 * rain and stars live there — and whether the output draws ASCII alone
 * (`DrawnGlyphs`), and works out what holds for the whole frame:
 * how many cells are typed, where a band is. The second, the function
 * `at(t)` returns, maps each cell to the text it shows. A typewriter, a
 * scramble, a wave of case changes and particles on blank cells are all this
 * one shape (`./glyph-effects.ts`) [LAW:one-type-per-behavior].
 *
 * Color and glyph are not two kinds of animation: each is an `Animation` of
 * a per-cell map, and they differ only in what a cell is mapped to. The
 * wrappers are two because the stages are handed different facts. A color
 * effect is settled against the depth, the terminal and the colors of the
 * words (`Drawn`), and with no color output there is nothing for it to
 * change. A glyph effect needs none of that, and is written at every depth,
 * with no color too. Over one element the two compose by nesting:
 * `new Effected(new GlyphEffected(child, glyphs, …), colors, …)` moves the
 * colors of the glyphs the glyph effect left, since each wrapper measures
 * what its child drew.
 *
 * A `GlyphEffected` is the element under its glyph effect over time, an
 * `Animation<Renderable>` placed as an `Effected` is, its value at `t` the
 * element through the effect at `t` (`Reglyphed`).
 * [LAW:no-ambient-temporal-coupling] The time is the frame's, never a clock
 * read, so the same time draws the same bytes at any frame rate.
 *
 * What a glyph effect may not do is the contract this module holds:
 *
 * - It changes what a cell shows, never which cells exist, where they are or
 *   who drew them. The text it returns for a cell is exactly as many cells
 *   wide (`cellLen`), carries no line break or control character, and does
 *   not join the cell beside it into one grapheme cluster, or the render
 *   throws naming the cell [LAW:single-enforcer]. So what sits beside the
 *   element never moves, and a wide glyph is changed whole — blanked as two
 *   spaces, scrambled as two one-cell glyphs — never cut.
 * - A segment whose every glyph comes back as it was is yielded as it was,
 *   so the identity effect is byte-identical. A changed segment keeps its
 *   style whole, link, meta and anchor included; no cell has moved, so the
 *   anchor's offsets are still true and hit testing still finds the owner.
 * - Placed as a `GlyphEffected`, every cell carries the validity interval the frame is in
 *   (`Style.validity`), under whatever the child said,
 *   as under `Effected`; drawn as a `Reglyphed`, a value, none.
 *
 * Positions are the child's own: row and column count from the top-left of
 * what the child drew.
 */

import { retainedLayout } from "./retained-layout.js";
import { DrawingMemo } from "./drawing-memo.js";
import { Animation, placedRender, shownAt, type Reads } from "../core/animation.js";
import { cellLen, graphemes, isPrintableAscii } from "../core/cells.js";
import { Memo, WeakMemo } from "../core/memo.js";
import { Measurement } from "../core/measure.js";
import type { Measurable, Renderable, RenderOptions } from "../core/protocol.js";
import { Segment } from "../core/segment.js";
import { finiteTime } from "../core/easing.js";
import { sanitized, type RichText } from "../core/text.js";
import { cellSeed, validityOver, walkGlyphs, type Placed } from "./effect.js";
import { pattern } from "../core/pattern.js";

/**
 * A cell of the element a glyph effect wraps: the glyph it shows, where it
 * sits and who drew it, its place in reading order among the cells handed
 * (`DrawnGlyphs.cells[index]` is this cell), and its seed, a number in [0, 1) that is the
 * same for that cell on every frame, as an `EffectCell`'s is.
 */
export interface GlyphCell extends Placed {
  readonly glyph: string;
  readonly index: number;
  readonly seed: number;
}

/** What a glyph effect does to the cells of one frame: a cell in, the text it shows out, as many cells wide. Return `cell.glyph` to leave it be. */
export type GlyphFrame = (cell: GlyphCell) => string;

/**
 * What the element a glyph effect wraps draws in one frame, and on what: the
 * glyph half of `Drawn`.
 */
export interface DrawnGlyphs {
  /** Every cell, in reading order; a line break is no cell. */
  readonly cells: readonly GlyphCell[];
  /**
   * Whether the output draws ASCII alone (`RenderOptions.asciiOnly`). A glyph
   * the effect chooses itself, rather than one the element drew, goes through
   * `drawable` against it, as every glyph the library chooses does.
   */
  readonly asciiOnly: boolean;
}

/**
 * For an element drawing `drawn`, the animation of what is done to its
 * glyphs. Its `validUntil` is when the frame next changes, as an `Effect`'s is.
 * As an `Effect` is, it is asked once for a drawing and the animation it
 * answers serves every frame of that drawing, so what it settles may read
 * only its `drawn`; time enters through `at(t)`.
 */
export type GlyphEffect = (drawn: DrawnGlyphs) => Animation<GlyphFrame>;

export interface GlyphEffectedOptions {
  /** Names the element for its seeds, as `EffectedOptions.key` does; under both wrappers, one key gives one seed a cell. */
  readonly key: string;
}

/**
 * A `GlyphEffected` at `t`, or an element through a glyph effect at a time an
 * animation's `at` was handed: `renderable` with its cells' glyphs passed
 * through `effect` at `t`, telling the validity interval it drew in as a `Recolored` does
 * (`RenderOptions.onReads`, `./effect.ts`). [LAW:one-type-per-behavior]
 */
export class Reglyphed implements Renderable, Measurable {
  private readonly _t: number;
  readonly key: string;

  constructor(
    readonly renderable: Renderable,
    readonly effect: GlyphEffect,
    options: GlyphEffectedOptions & { readonly t: number },
  ) {
    this._t = finiteTime("GlyphEffected", options.t);
    this.key = options.key;
  }

  render(options: RenderOptions): Iterable<Segment> {
    const segments = retainedLayout(this.renderable, options);
    const asciiOnly = options.asciiOnly === true;
    const { placed, cells } = glyphDrawings.get(this.renderable, this.effect, segments, [this.key], () => placeGlyphs(segments, this.key));
    const byAscii = glyphAnimations.get(cells, () => new Map<boolean, Animation<GlyphFrame>>());
    let animation = byAscii.get(asciiOnly);
    if (animation === undefined) byAscii.set(asciiOnly, animation = this.effect({ cells, asciiOnly }));
    const frame = shownAt(animation, this._t, options);
    const shown = showGlyphs(placed, frame.value, this.effect);
    options.onReads?.(this._t, this.key, validityOver(cells.length > 0, frame, this._t));
    return segments.map((segment, i) => (shown[i]!.every((text, j) => text === placed[i]![j]!.glyph) ? segment : new Segment(shown[i]!.join(""), segment.style)));
  }

  measure(options: RenderOptions): { minimum: number; maximum: number } {
    return Measurement.get(options, this.renderable);
  }
}

/**
 * `renderable` under a glyph effect over time, an `Animation<Renderable>`
 * as an `Effected` is (`./effect.ts`): with nothing drawn its answer is `t`,
 * and placed, on its own or as a part of any combinator, it says the glyph
 * effect's exact validity at that time and the output's `asciiOnly`, which the
 * frame's drawing told (`Reads`).
 */
export class GlyphEffected implements Animation<Renderable> {
  readonly key: string;

  constructor(
    readonly renderable: Renderable,
    readonly effect: GlyphEffect,
    options: GlyphEffectedOptions,
  ) {
    this.key = options.key;
  }

  /** The element through the glyph effect at `t`, unstamped. */
  at(t: number): Reglyphed {
    return new Reglyphed(this.renderable, this.effect, { t, key: this.key });
  }

  validUntil(t: number, moves?: Reads): number {
    return moves?.(t, this.key)?.validUntil ?? t;
  }

  validFrom(t: number, moves?: Reads): number {
    return moves?.(t, this.key)?.validFrom ?? t;
  }

  /** The element under the glyph effect with its motion taken out. */
  reduced(): GlyphEffected {
    const { effect } = this;
    return new GlyphEffected(this.renderable, (drawn) => effect(drawn).reduced(), this);
  }

  /** Drawn at the frame's time, its cells stamped with the glyph effect's exact validity there. */
  render(options: RenderOptions): Iterable<Segment> {
    return placedRender(this, options);
  }

  measure(options: RenderOptions): { minimum: number; maximum: number } {
    return Measurement.get(options, this.renderable);
  }
}

const glyphDrawings = new DrawingMemo<{
  readonly placed: readonly (readonly PlacedGlyph[])[];
  readonly cells: readonly GlyphCell[];
}>();

/**
 * The animation a glyph effect made for a set of cells, by the cells and by
 * whether the output draws ASCII alone: a frame at a new time reads `at(t)`
 * on the one animation, so what the effect settled over the cells — a
 * marching ring's places, a scramble's order — is settled once. Kept apart
 * from the placed glyphs, so an effect that throws leaves them placed and
 * is asked again with those same cells.
 */
const glyphAnimations = new WeakMemo<Map<boolean, Animation<GlyphFrame>>, readonly GlyphCell[]>();

/** A glyph of what was drawn, and its cell as an effect is handed it; a line break has none. */
type PlacedGlyph = { readonly glyph: string; readonly cell: GlyphCell | undefined };

/**
 * Each segment's glyphs, each with its cell as the effect is handed it, and
 * every cell in reading order. [LAW:one-source-of-truth] One walk, one count
 * of reading order, for a rendered frame and a text alike.
 */
function placeGlyphs(segments: readonly Segment[], key: string): { placed: PlacedGlyph[][]; cells: GlyphCell[] } {
  let index = 0;
  const placed = walkGlyphs(segments).map((glyphs) =>
    glyphs.map(({ glyph, cell }) => ({ glyph, cell: cell && { ...cell, glyph, index: index++, seed: cellSeed(key, cell.row, cell.col) } })),
  );
  return { placed, cells: placed.flatMap((glyphs) => glyphs.flatMap(({ cell }) => (cell === undefined ? [] : [cell]))) };
}

/** What `frame` shows for each placed glyph, held to the contract (`shows`, `standsApart`). */
function showGlyphs(placed: readonly (readonly PlacedGlyph[])[], frame: GlyphFrame, effect: GlyphEffect): string[][] {
  const shown = placed.map((glyphs) => glyphs.map(({ glyph, cell }) => (cell === undefined ? glyph : shows(frame, cell))));
  standsApart(placed.flat(), shown.flat(), seamCounts.get(effect, () => new Memo()));
  return shown;
}

/**
 * `text` with its glyphs passed through `effect`, before any render: the
 * glyph half of a template fragment (`../template-bindings/animation-funcs.ts`),
 * which is spliced into a line and drawn under a theme it does not know yet,
 * so it cannot be rendered to cells first as `Reglyphed` renders its child.
 * The cells are the text's own lines, at its own columns; the contract is
 * the one `Reglyphed` is held to, through the same checks, over the text's
 * own glyphs: a neighbour spliced beside it later, a combining mark leading
 * the next fragment say, is outside what either check can see. The text keeps
 * its every style and span, each moved to where its glyphs now sit, and a
 * frame that changes nothing hands the text back as it was. What it says of
 * when it changes is the effect's, unstamped: whoever draws it at a time
 * stamps it (`placed`), or marks it for the engine to (the template `glyphs`).
 */
export function reglyphText(text: RichText, effect: GlyphEffect, options: { readonly key: string; readonly asciiOnly: boolean }): Animation<RichText> {
  const { placed, cells } = placeGlyphs([new Segment(text.plain)], options.key);
  return Animation.map(effect({ cells, asciiOnly: options.asciiOnly }), (frame) => rewritten(text, placed[0]!, showGlyphs(placed, frame, effect)[0]!));
}

/**
 * `text` with each of its `glyphs` written as `shown` says, every span moved
 * with the glyphs it covers. An offset inside a glyph — a span edge between
 * a letter and its mark — lands as far into the written glyph as it can.
 */
function rewritten(text: RichText, glyphs: readonly PlacedGlyph[], shown: readonly string[]): RichText {
  if (shown.every((s, i) => s === glyphs[i]!.glyph)) return text;
  const plain = shown.join("");
  if (shown.every((s, i) => s.length === glyphs[i]!.glyph.length)) return text.withPlain(plain);
  // Where each glyph starts, before and after, with one more entry for the end.
  const from = [0];
  const to = [0];
  glyphs.forEach(({ glyph }, i) => {
    from.push(from[i]! + glyph.length);
    to.push(to[i]! + shown[i]!.length);
  });
  const moved = (offset: number): number => {
    let i = 0, end = from.length;
    while (i + 1 < end) {
      const mid = Math.floor((i + end) / 2);
      if (from[mid]! <= offset) i = mid;
      else end = mid;
    }
    return i === glyphs.length ? to[i]! : to[i]! + Math.min(offset - from[i]!, shown[i]!.length);
  };
  const result = text.blankCopy(plain).toBuilder();
  for (const span of text.spans) result.stylize(span.style, moved(span.start), moved(span.end));
  return result.finish();
}

/** Line breaks and tabs, which `sanitized` leaves for a text's own lines and which no cell may hold. */
const BREAKS = pattern(/[\n\t]/);

/**
 * What `frame` shows in `cell`, held to the contract: as many cells wide as
 * the glyph, with no line break or control character. [LAW:single-enforcer]
 * The one place a glyph effect's output is checked; a breach throws, naming
 * the cell and what it was turned into.
 */
function shows(frame: GlyphFrame, cell: GlyphCell): string {
  const text = frame(cell);
  if (text === cell.glyph) return text;
  // A looping effect draws the same few texts in a cell frame after frame,
  // and a text once held to the contract in a cell holds in it: the cell's
  // glyph, which its width is measured against, is the cell's own.
  return checkedShown.get(cell, () => new Memo()).get(text, () => {
    const valid = isPrintableAscii(text)
      ? text.length === cellLen(cell.glyph)
      : cellLen(text) === cellLen(cell.glyph) && !BREAKS.test(text) && sanitized(text) === text;
    if (!valid) {
      throw new RangeError(
        `a glyph effect turned ${JSON.stringify(cell.glyph)} at row ${cell.row}, column ${cell.col} into ${JSON.stringify(text)}: ` +
          `it must be ${cellLen(cell.glyph)} cell(s) wide, with no line break or control character`,
      );
    }
    return text;
  });
}

/** The texts already held to the contract in each cell, by the cell. */
const checkedShown = new WeakMemo<Memo<string>, GlyphCell>();

// A looping glyph effect repeatedly draws the same short strings at its seams.
const seamCounts = new WeakMemo<Memo<number>, GlyphEffect>();

/**
 * Every text `frame` changed, in `shown`, stands apart from the texts beside
 * it on its line: joined to them, it splits into as many grapheme clusters as
 * it and they do alone, or this throws naming the cell. Each text being as
 * wide as its glyph is `shows`'s check; this is the half no one cell can
 * see — a trailing zero-width joiner that fuses with the next emoji, or a
 * leading combining mark that draws on the glyph before it, is right alone
 * and wrong beside its neighbour. Only a join the effect made is asked, seam
 * by seam, so a child that splits a cluster across its own segments is drawn
 * as it drew it, whatever becomes of the glyph its mark sits on.
 */
function standsApart(placed: readonly PlacedGlyph[], shown: readonly string[], counts: Memo<number>): void {
  const count = (text: string): number => counts.get(text, (value) => graphemes(value).length);
  const fuse = (left: string, right: string): boolean => count(left + right) < count(left) + count(right);
  // Whether the text at `i` fuses across its left seam and across its right.
  const seams = (texts: (j: number) => string, i: number): readonly boolean[] => {
    // A line break is no cell, and nothing joins across it.
    const beside = (j: number): string => (placed[j]?.cell === undefined ? "" : texts(j));
    const [before, text, after] = [beside(i - 1), texts(i), beside(i + 1)];
    if (isPrintableAscii(before) && isPrintableAscii(text) && isPrintableAscii(after)) return [false, false];
    return [fuse(before, text + after), fuse(before + text, after)];
  };
  shown.forEach((text, i) => {
    const { glyph, cell } = placed[i]!;
    if (cell === undefined || text === glyph) return;
    if (seams((j) => shown[j]!, i).some((fused, seam) => fused && !seams((j) => placed[j]!.glyph, i)[seam])) {
      throw new RangeError(
        `a glyph effect turned ${JSON.stringify(glyph)} at row ${cell.row}, column ${cell.col} into ${JSON.stringify(text)}, ` +
          `which joins the cell beside it into one character`,
      );
    }
  });
}
