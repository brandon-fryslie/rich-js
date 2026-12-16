/**
 * Terminal cell width calculation: Rich's `cell_len`, ported.
 */

import { GraphemeCategory, graphemeSegments } from "unicode-segmenter/grapheme";
import { codePointWidth, widensToEmoji } from "./cell-widths.js";
import { controlClass, dispositionOf, SUBDIVISION_FLAG } from "./control-codes.js";
import { isPrependCodePoint } from "./grapheme-data.js";
import { Memo } from "./memo.js";
import { pattern } from "./pattern.js";

const cellLenMemo = new Memo<number>();

const ZWJ = 0x200d;
export const ZWJ_CHARACTER = String.fromCodePoint(ZWJ);
const VS16 = 0xfe0f;
/** Marks, selectors, skin tones and joiners under the same rules as clustersOf. */
export function isExtender(cp: number): boolean {
  if (cp < 0x300) return false;
  return cp === ZWJ || categoryOf(cp) === GraphemeCategory.Extend;
}

function categoryOf(cp: number): number {
  const [point] = graphemeSegments(String.fromCodePoint(cp));
  return point!._catBegin;
}
const SEPARATOR_STYLES = pattern(/[\u200d\ufe0f]/);
const PRINTABLE_ASCII = pattern(/^[ -~]*$/);
/** Each byte is a printable ASCII character occupying one independent cell. */
export const isPrintableAscii = (text: string): boolean => PRINTABLE_ASCII.test(text);
const WORD_JOINER = "\u2060";

/**
 * Whether `character` is a Prepend (UAX #29 GB9b), which a segmenter joins to
 * whatever follows it. The vendored union also covers terminals that still
 * join a character dropped from Prepend since Unicode 15.
 */
function isPrepend(character: string): boolean {
  return isPrependCodePoint(character.codePointAt(0)!);
}

interface Cluster {
  readonly index: number;
  readonly segment: string;
}

/**
 * Whether the Prepend `character`, before `next`, ends its cluster where the
 * library does: before anything taking a cell, which a segmenter joins to it
 * and Rich counts apart. Before a mark of no cells it does not — Prepend and
 * mark are one cell to both — and before nothing, nothing joins it. Only a
 * control breaks before GB9b's join, and a control takes no cell, so no
 * segmentation is asked.
 */
function standsAlone(character: string, next: string): boolean {
  return next !== "" && isPrepend(character) && cellLen(next) > 0;
}

/**
 * A new mark cannot reach past a control (GB4). A Prepend takes a mark
 * as its own, so leave that mark in place too. ZWNJ and emoji tag characters
 * are format controls in general Unicode data but Extend for grapheme breaks.
 */
export function endsCluster(text: string): boolean {
  const cp = LAST_CHARACTER.exec(text)?.[0].codePointAt(0);
  if (cp === undefined) return false;
  if (cp < 128) return cp < 32 || cp === 127;
  return isPrependCodePoint(cp) || categoryOf(cp) === GraphemeCategory.Control;
}
const LAST_CHARACTER = pattern(/[\s\S]$/u);

/**
 * A segmenter cluster with each Prepend leading it that stands before a base
 * (`standsAlone`) cut off as a cluster of its own. [LAW:one-source-of-truth]
 * This is where such a Prepend's cluster ends: at itself. `cellLen` counts its
 * cell, as Rich does, so a cluster holding it with the base would be one glyph
 * to a clustering terminal and the row a cell short; `endedPrepends` makes the
 * wire agree.
 */
function* ownCells({ index, segment }: Cluster): Generator<Cluster> {
  const characters = Array.from(segment);
  let at = 0;
  for (const [i, character] of characters.entries()) {
    if (!standsAlone(character, characters[i + 1] ?? "")) break;
    yield { index: index + at, segment: character };
    at += character.length;
  }
  yield { index: index + at, segment: segment.slice(at) };
}

// [LAW:one-source-of-truth] Use the same pinned grapheme rules for cursor
// motion, fitting and drawing on every host. Only a leading Prepend can split.
const leadsWithPrepend = (segment: string): boolean => isPrependCodePoint(segment.codePointAt(0)!);

function* clustersOf(text: string): Generator<Cluster> {
  for (const cluster of graphemeSegments(text)) {
    if (leadsWithPrepend(cluster.segment)) yield* ownCells(cluster);
    else yield cluster;
  }
}

/**
 * `text` as written before `after`, a WORD JOINER after each Prepend that
 * stands alone (`standsAlone`). The joiner is a Control to UAX #29, so a
 * clustering terminal ends the Prepend's cluster where `ownCells` does; it takes
 * no cell, and stands in the Prepend's, where a terminal puts it. `after` is
 * undefined where what follows is unknown — the next write may continue the
 * line — so a Prepend that ends `text` there is ended too.
 */
export function endedPrepends(text: string, after: string | undefined): string {
  if (isPrintableAscii(text)) return text;
  let any = false;
  for (const character of text) if ((any = isPrepend(character))) break;
  if (!any) return text;
  const characters = Array.from(text);
  let out: string | undefined;
  for (const [index, character] of characters.entries()) {
    const next = characters[index + 1] ?? after;
    const ends = next === undefined ? isPrepend(character) : standsAlone(character, next);
    if (ends && out === undefined) out = characters.slice(0, index).join("");
    if (out !== undefined) out += ends ? character + WORD_JOINER : character;
  }
  return out ?? text;
}

// The cells `codePoint` takes as what the census says is done with it. Exhaustive,
// so a new `Disposition` does not compile until it says what it measures.
function dispositionCells(codePoint: number): 0 | 1 | 2 {
  const disposition = dispositionOf(codePoint);
  switch (disposition) {
    case "strip": return 0;
    case "keep": return codePointWidth(codePoint);
    case "line-break": return 0;
    case "pictured": return 0;
    case "zeroWidth": return 0;
  }
}

const WITHHELD = pattern(new RegExp(controlClass((disposition) => disposition !== "keep"), "u"));
const SELECTOR = pattern(/\p{Variation_Selector}/u);

/**
 * Whether the selector at `index` follows a code point that draws. Asked of the
 * census and the vendored table, so an ideograph newer than the engine keeps its
 * selector; the first code point of a string has nothing before it to judge.
 */
function selectsAGlyph(text: string, index: number): boolean {
  const previous = Array.from(text.slice(Math.max(0, index - 2), index)).at(-1);
  return previous === undefined || dispositionCells(previous.codePointAt(0)!) > 0;
}

/**
 * `text` with each code point the wire may not hold given by `replacement`, one
 * at a time. A control, a line separator and a soft hyphen never are;
 * a tag only in a subdivision flag, since elsewhere it is text no reader sees; a
 * variation selector only directly on a glyph, so what can hide behind one glyph
 * is one selector, and what can hide in a text is one per glyph. That last is not
 * containable here: a real sequence and a planted one differ only by data this
 * library does not carry.
 *
 * [LAW:one-source-of-truth] `measure` reads this, so `cellLen` is the width of what
 * is written. A deletion keeps every cluster boundary the text had: it takes the
 * run of ZWJs before it and the last run past any Extend after it, what a join
 * across it would need (UAX #29 GB11). So the width of a string stays the sum over
 * the clusters of the text as it was given, and every cut stays exact.
 */
export function replaceZeroWidth(text: string, replacement: (character: string) => string): string {
  if (text.match(WITHHELD) === null) return text;
  const gone = new Set<number>();
  // A run is scanned once, so a text that is one long run stays linear.
  let scanned = 0;
  const takeJoiners = (last: number): void => {
    for (let at = last; text[at] === ZWJ_CHARACTER; at -= 1) gone.add(at);
  };
  for (const match of text.matchAll(new RegExp(`(${SUBDIVISION_FLAG})|${WITHHELD.source}`, "gu"))) {
    const [found, flag] = match;
    if (flag !== undefined || (SELECTOR.test(found) && selectsAGlyph(text, match.index))) continue;
    gone.add(match.index);
    takeJoiners(match.index - 1);
    const end = match.index + found.length;
    if (end < scanned) continue;
    scanned = end;
    while (scanned < text.length) {
      const cp = text.codePointAt(scanned)!;
      if (!isExtender(cp)) break;
      scanned += cp > 0xffff ? 2 : 1;
    }
    const joiner = text.slice(end, scanned).lastIndexOf(ZWJ_CHARACTER);
    if (joiner >= 0) takeJoiners(end + joiner);
  }
  if (gone.size === 0) return text;
  let kept = "";
  let at = 0;
  for (const character of text) {
    kept += gone.has(at) ? replacement(character) : character;
    at += character.length;
  }
  return kept;
}

/** `character` as a Unicode escape a reader can see, for data on show. */
export function unicodeEscape(character: string): string {
  const hex = character.codePointAt(0)!.toString(16).padStart(4, "0");
  return hex.length > 4 ? `\\u{${hex}}` : `\\u${hex}`;
}

/** `text` as the wire may hold it. */
export function wireText(text: string): string {
  return replaceZeroWidth(text, () => "");
}

// Rich's `cell_len` over a run of text: each code point the cells Rich's table
// gives it, but that a ZWJ takes the code point after it into the glyph before
// so neither adds a cell, and VS16 widens the last code point measured to two
// cells when the table lists it as one that emoji presentation widens.
function richCells(text: string): number {
  let cells = 0;
  let widenable = false;
  let joined = false;
  for (const ch of text) {
    const codePoint = ch.codePointAt(0)!;
    if (joined) {
      joined = false;
    } else if (codePoint === ZWJ) {
      joined = true;
    } else if (codePoint === VS16) {
      cells += widenable ? 1 : 0;
      widenable = false;
    } else {
      const width = dispositionCells(codePoint);
      cells += width;
      widenable = width > 0 ? widensToEmoji(codePoint) : widenable;
    }
  }
  return cells;
}

// [LAW:one-source-of-truth] the single authority for cell width. A string is
// what `wireText` leaves of it, the sum of those grapheme clusters, each measured
// as Rich measures it, so a cut
// between clusters splits the width exactly; the two part only where a ZWJ or
// VS16 reaches across a cluster boundary, as in `a` ZWJ `b`, which Rich counts
// as one cell and two clusters count as two. Without either, every code point
// counts alone and no segmentation is needed.
function measure(text: string): number {
  if (isPrintableAscii(text)) return text.length;
  const drawn = wireText(text);
  if (!SEPARATOR_STYLES.test(drawn)) return richCells(drawn);
  let cells = 0;
  for (const { segment } of clustersOf(drawn)) cells += richCells(segment);
  return cells;
}

/**
 * Returns the terminal cell width of a string.
 */
export function cellLen(text: string): number {
  if (text.length === 0) return 0;
  // Short strings recur (words, cells, labels); a long one is rarely measured twice.
  return text.length <= 64 ? cellLenMemo.get(text, measure) : measure(text);
}

// ── Branded number spaces ────────────────────────────────────────────────────
//
// [LAW:types-are-the-program] Three distinct integer spaces coexist in terminal
// rendering. Treating any two as the same `number` is the root cause of wide-char
// and surrogate-pair bugs. Branding them makes every illegal mix-up a compile-time
// error at every crossing point.
//
// `CellCol`   — column offset in terminal cells (what the hardware counts for
//   cursor positioning / line wrapping).
// `CodeUnit`  — index in JS UTF-16 code units (what `.length`, `.slice`, and
//   array-indexing operate on; can fall mid-surrogate-pair).
// `CodePoint` — a `CodeUnit` that additionally falls on a Unicode code-point
//   boundary (never inside a surrogate pair). `CodePoint extends CodeUnit`:
//   a `CodePoint` is usable wherever `CodeUnit` is required, but a raw
//   `CodeUnit` cannot be used where `CodePoint` is required.
//
// Arithmetic on branded types produces plain `number`; re-brand with the
// factory functions only at trust boundaries.

declare const _cellCol: unique symbol;
declare const _codeUnit: unique symbol;
declare const _codePoint: unique symbol;

/** Terminal cell-column offset. Never interchangeable with a code-unit index. */
export type CellCol = number & { readonly [_cellCol]: true };

/** JS string code-unit index. Never interchangeable with a cell-column offset. */
export type CodeUnit = number & { readonly [_codeUnit]: true };

/**
 * A `CodeUnit` index that is additionally guaranteed to fall on a Unicode
 * code-point boundary (i.e. never inside a surrogate pair). Assignable to
 * `CodeUnit`; the reverse assignment is forbidden.
 */
export type CodePoint = CodeUnit & { readonly [_codePoint]: true };

/** Brand a raw number as a CellCol. Use only at trust boundaries. */
export function asCellCol(n: number): CellCol { return n as CellCol; }

/** Brand a raw number as a CodeUnit. Use only at trust boundaries. */
export function asCodeUnit(n: number): CodeUnit { return n as CodeUnit; }

/** Brand a raw number as a CodePoint. Use only when the value is known to be
 *  on a Unicode code-point boundary. */
export function asCodePoint(n: number): CodePoint { return n as CodePoint; }

/**
 * [LAW:parse-dont-validate] A caller's number as a count of cells — the checked
 * counterpart to `asCellCol`'s unchecked brand, and the one place the rule "a
 * cell count is a non-negative integer" is written.
 *
 * [LAW:one-source-of-truth] Every renderable is handed `RenderOptions.maxWidth`
 * as a plain `number`, so every renderable used to answer this for itself and
 * they disagreed: at NaN, `Table` collapsed to one cell of garbage, `Columns`
 * and `Layout` threw `Invalid array length`, and `RichText` ignored the request
 * and emitted its full natural width. Parse at the entry to `render`/`measure`
 * and nothing downstream re-asks.
 *
 * The comparison is the point, not `Math.max(0, n)`: NaN fails every comparison
 * and so floors here, where `Math.max` would return it and let it poison every
 * bounds check downstream. Integral because a cell is not divisible — a
 * fractional budget reaches a largest-remainder division, which grants a whole
 * cell against a fractional residue and hands out more width than it was given.
 *
 * `Infinity` is outside what the comparison floors, so it passes through
 * unchanged, and no clamp belongs here: the finite answer to an unbounded offer
 * is the renderable's own natural width, which this function cannot see from
 * the number alone. `withBoundedWidth` in `protocol.ts` is the second half of
 * the parse and the only place that value is resolved.
 */
export function cellCount(n: number): CellCol {
  return (n > 0 ? Math.floor(n) : 0) as CellCol;
}

// ── Cell-aware string utilities ──────────────────────────────────────────────

/**
 * Pads or crops a string to exactly `totalWidth` terminal cells.
 * Invariant: cellLen(setCellSize(text, n)) === n (unless n is 0)
 */
export function setCellSize(text: string, totalWidth: CellCol): string {
  if (totalWidth === 0) return "";
  const currentWidth = cellLen(text);
  if (currentWidth === totalWidth) return text;
  if (currentWidth < totalWidth) {
    return text + " ".repeat(totalWidth - currentWidth);
  }
  return splitText(text, totalWidth)[0];
}

/**
 * Splits text at a cell position. Returns [left, right].
 * When the position falls mid-wide-character, the left side is padded
 * to reach exactly `position` cells. The wide char remains in the right side.
 *
 * [LAW:one-source-of-truth] The left side is `cellFit`'s, so the cut falls
 * between the grapheme clusters `cellLen` measures and never inside one.
 */
export function splitText(
  text: string,
  position: CellCol,
): [string, string] {
  if (position <= 0) return ["", text];
  if (position >= cellLen(text)) return [text, ""];
  const left = cellFit(text, position);
  return [left + " ".repeat(position - cellLen(left)), text.slice(left.length)];
}

/**
 * Cuts `text` at each of `positions`, as the reference's `Segment.split_cells`
 * cuts at one: a wide glyph a cut goes through fits neither side, so it leaves
 * a space in each of its cells, where `splitText` keeps it whole on the right.
 * Every other character lands in exactly one piece, so each piece is exactly
 * as wide as the distance between its cuts. `positions` are non-decreasing and
 * fall inside `text`: from 0 to one short of its width.
 *
 * One walk over `text` however many positions there are, ending at the last
 * of them: cutting what is left again at every position re-measures and copies
 * the rest each time, which is quadratic in a long enough string, and walking
 * past the last position makes one cut near the start of a long string pay for
 * all of it.
 */
export function cutCells(text: string, positions: readonly CellCol[]): string[] {
  const pieces: string[] = [];
  // The current piece is `lead` blank cells, then `text` from `start` to `at`.
  let start = 0;
  let lead = 0;
  let at = 0;
  let col = 0;
  let next = 0;
  for (const glyph of clustersFrom(text, asCodePoint(0))) {
    if (next === positions.length) break;
    const end = col + cellLen(glyph);
    // The first cell of this glyph no piece has taken yet.
    let from = col;
    for (; next < positions.length && positions[next]! < end; next++) {
      const cut = positions[next]!;
      pieces.push(" ".repeat(lead) + text.slice(start, at) + " ".repeat(cut - from));
      lead = 0;
      // A cut between glyphs leaves this one to the next piece; a cut through
      // it blanks it, and the pieces after the cut start past it.
      start = cut === col ? at : at + glyph.length;
      from = cut;
    }
    if (from > col) lead = end - from;
    at += glyph.length;
    col = end;
  }
  pieces.push(" ".repeat(lead) + text.slice(start));
  return pieces;
}

/**
 * Wraps text into lines of at most `maxWidth` cells, preserving every code
 * point: `chopCells(t, w).join("") === t`. Unlike `splitText` this never pads,
 * so a line ending before a wide glyph is narrower than `maxWidth` rather than
 * padded out to it.
 *
 * A line overflows exactly where the budget cannot be met: a glyph wider than
 * `maxWidth` is force-taken whole rather than dropped, and a `maxWidth` of zero
 * or less is no budget at all, so the text comes back as one line.
 */
export function chopCells(text: string, maxWidth: CellCol): string[] {
  if (maxWidth <= 0 || text.length === 0) return [text];
  return Array.from(cellRows(text, () => maxWidth), ({ start, end }) => text.slice(start, end));
}

/**
 * `text` cut into rows in one walk over its clusters, row `i` holding as many
 * whole glyphs as fit in `capOf(i)` cells. A row's first glyph is taken even
 * when it is wider than the budget, overflowing it by its own width, so every
 * row is past the last and a loop over the rows ends by construction.
 *
 * [LAW:single-enforcer] `cellFit` leaves its caller to choose between
 * force-taking and skipping; this is that choice, made once. Made twice, the
 * copies drifted — the textarea's soft wrap force-took, `chopCells` did
 * neither and hung. And the rows are cut in one walk because a row at a time,
 * each segmenting the text again, is quadratic in a long word.
 */
export function* cellRows(text: string, capOf: (row: number) => CellCol): Generator<{ start: CodePoint; end: CodePoint }> {
  let row = 0;
  let start = 0;
  let at = 0;
  let cells = 0;
  for (const glyph of clustersFrom(text, asCodePoint(0))) {
    const width = cellLen(glyph);
    if (at > start && cells + width > capOf(row)) {
      yield { start: asCodePoint(start), end: asCodePoint(at) };
      row += 1;
      start = at;
      cells = 0;
    }
    cells += width;
    at += glyph.length;
  }
  if (at > start) yield { start: asCodePoint(start), end: asCodePoint(at) };
}

/**
 * `line` split at each of `cuts`, in one walk over it. Converting each cut to a
 * code-unit offset on its own rescans the line from the start every time, which
 * is quadratic in a long enough string.
 */
export function splitAtCells(line: string, cuts: readonly CellCol[]): string[] {
  const pieces: string[] = [];
  let start = 0;
  let offset = 0;
  let cells = 0;
  for (const ch of graphemes(line)) {
    if (pieces.length < cuts.length && cells >= cuts[pieces.length]!) {
      pieces.push(line.slice(start, offset));
      start = offset;
    }
    cells += cellLen(ch);
    offset += ch.length;
  }
  return [...pieces, line.slice(start)];
}

/**
 * The grapheme clusters of `text`, in order: the unit `cellLen` of a whole
 * string is the sum of. Summing `cellLen` over code points instead disagrees
 * with it on every glyph built from several:
 * `❤️` is 1 + 0 by code point and 2 as a cluster, `👨‍👩‍👧` is 6 and 2, and a cut
 * between two of its code points leaves half a glyph.
 */
export function graphemes(text: string): string[] {
  // Printable ASCII joins nothing, so each character is a cluster of its own
  // and no segmentation is needed — the same reach `measure` makes.
  if (isPrintableAscii(text)) return text.split("");
  return Array.from(clustersFrom(text, asCodePoint(0)));
}

/**
 * The clusters of `text` from code unit `start` on. A mid-cluster
 * start keeps the remaining suffix. Segment from the beginning because
 * e.g. regional indicators group in pairs relative to the start of a run.
 */
export function* clustersFrom(text: string, start: CodePoint): Generator<string> {
  if (Number.isInteger(start) && start >= 0 && isPrintableAscii(text)) {
    for (let i: number = start; i < text.length; i++) yield text[i]!;
    return;
  }
  for (const { index, segment } of clustersOf(text)) {
    if (index >= start) yield segment;
    else if (index + segment.length > start) yield text.slice(start, index + segment.length);
  }
}

/** `clustersFrom` backwards: the clusters of `text` before code unit `end`, nearest first. */
export function* clustersBefore(text: string, end: CodePoint): Generator<string> {
  if (Number.isInteger(end) && end <= text.length && isPrintableAscii(text)) {
    for (let i: number = end; i > 0; i--) yield text[i - 1]!;
    return;
  }
  const starts: number[] = [];
  for (const { index } of clustersOf(text)) {
    if (index >= end) break;
    starts.push(index);
  }
  let until: number = end;
  for (let i = starts.length - 1; i >= 0; i--) {
    yield text.slice(starts[i]!, until);
    until = starts[i]!;
  }
}

/**
 * Returns the largest prefix of `text` whose cell width fits within `cap` cells,
 * cut between grapheme clusters. No padding — the returned string may be
 * narrower than `cap` when the next glyph is wide and would overshoot. Never
 * wider than `cap` cells.
 *
 * When the first glyph already exceeds `cap` cells, returns "" (the caller
 * must decide whether to force-take the glyph or skip it).
 */
export function cellFit(text: string, cap: CellCol): string {
  return text.slice(0, fitLength(clustersFrom(text, asCodePoint(0)), cap));
}

/** `cellFit` from the other end: the largest suffix of `text` within `cap` cells. */
export function cellFitEnd(text: string, cap: CellCol): string {
  return text.slice(text.length - fitLength(clustersBefore(text, asCodePoint(text.length)), cap));
}

/** The code units of the leading `clusters` that fit within `cap` cells. */
function fitLength(clusters: Iterable<string>, cap: CellCol): number {
  let w = 0;
  let n = 0;
  for (const cluster of clusters) {
    const cw = cellLen(cluster);
    if (w + cw > cap) break;
    w += cw;
    n += cluster.length;
  }
  return n;
}

/**
 * Returns the largest code-unit end offset starting from `startCU` whose
 * prefix (from `startCU`) has cell width ≤ `cap`. Iterates from the given
 * offset without slicing the tail, avoiding O(N²) allocation when called
 * repeatedly across a long string.
 *
 * [LAW:types-are-the-program] returns CodePoint because it stops between
 * grapheme clusters, and every cluster boundary is a code-point boundary.
 */
export function cellFitFrom(text: string, startCU: CodePoint, cap: CellCol): CodePoint {
  return asCodePoint(startCU + fitLength(clustersFrom(text, startCU), cap));
}

/**
 * The code-unit offset a visual column falls at: the end of the largest
 * prefix of `content` within `cellCol` cells, so a column inside a wide glyph
 * lands before it. The inverse of `cellLen(content.slice(0, offset))`.
 */
export function cellColToCodeUnitOffset(content: string, cellCol: CellCol): CodePoint {
  return cellFitFrom(content, asCodePoint(0), cellCol);
}

/**
 * The offset just past the grapheme cluster at `cu`: one step of a cursor, a
 * Delete, a transposition, so `👍🏽` or `👨‍👩‍👧` moves and goes as the one
 * glyph `cellLen` measures, never a code point at a time. `cu` is a cluster
 * boundary in `s` (see `graphemeBoundary`); `s.length` gives `s.length`.
 */
export function nextGrapheme(s: string, cu: CodePoint): CodePoint {
  const [cluster = ""] = clustersFrom(s, cu);
  return asCodePoint(cu + cluster.length);
}

/** `nextGrapheme` backwards: the start of the cluster ending at `cu`; 0 at the start. */
export function prevGrapheme(s: string, cu: CodePoint): CodePoint {
  return cu === 0 ? cu : clusterStart(s, asCodeUnit(cu - 1));
}

/**
 * Where an offset into `s` comes to rest as a cursor: itself when it is a
 * cluster boundary, else the end of the cluster it falls inside, and never
 * past `s.length`. The one parse from any number to the boundaries
 * `nextGrapheme` and `prevGrapheme` step between.
 */
export function graphemeBoundary(s: string, cu: CodeUnit): CodePoint {
  if (cu < 0) return asCodePoint(cu);
  if (cu >= s.length) return asCodePoint(s.length);
  if (isPrintableAscii(s)) return asCodePoint(Math.ceil(cu));
  for (const { index, segment } of clustersOf(s)) {
    if (index === cu) return asCodePoint(index);
    if (cu <= index + segment.length) return asCodePoint(index + segment.length);
  }
  return asCodePoint(s.length);
}

/** The start of the grapheme cluster holding the code unit at `cu`. */
export function clusterStart(s: string, cu: CodeUnit): CodePoint {
  if (cu < 0 || cu >= s.length) return asCodePoint(cu);
  if (isPrintableAscii(s)) return asCodePoint(Math.floor(cu));
  for (const { index, segment } of clustersOf(s)) {
    if (cu < index + segment.length) return asCodePoint(index);
  }
  return asCodePoint(cu);
}

/** `graphemeBoundary` over one text for many offsets, segmenting it once. */
export function graphemeBoundaries(s: string): (cu: CodeUnit) => CodePoint {
  if (isPrintableAscii(s)) return (cu) => asCodePoint(cu < 0 ? cu : Math.min(Math.ceil(cu), s.length));
  // [LAW:locality-or-seam] Only a caller walking offsets retains this index.
  // A row's style and visual word walks visit offsets in either order. Build
  // the answers together so both walks take linear time even on a bidi row.
  const positions = new Uint32Array(s.length);
  for (const { index, segment } of clustersOf(s)) {
    positions[index] = index;
    const end = index + segment.length;
    if (segment.length > 1) positions.fill(end, index + 1, end);
  }
  return (cu) => {
    if (cu < 0) return asCodePoint(cu);
    return asCodePoint(positions[Math.ceil(cu)] ?? s.length);
  };
}

declare const _tabSize: unique symbol;
/** Cells between tab stops: a positive integer, so every stop is a column. */
export type TabSize = number & { readonly [_tabSize]: true };

/**
 * `n` as a `TabSize`, or a `RangeError` naming it. Rich divides by the tab
 * size and raises on 0; here the value is refused where it is given, not at
 * the first tab it meets.
 */
export function parseTabSize(n: number): TabSize {
  if (!Number.isInteger(n) || n < 1) {
    throw new RangeError(`tabSize must be a positive integer, got ${n}`);
  }
  return n as TabSize;
}

/** Text with its tabs expanded, and where each offset into the original went. */
export interface TabExpansion {
  readonly text: string;
  offsetOf(offset: number): number;
}

/**
 * `text` with each tab widened to the next tab stop — a multiple of `tabSize`
 * cells from the start of its line — as Rich's `Text.expand_tabs` widens it, and
 * `offsetOf`, where each code-unit offset into `text` lands in the result.
 *
 * A tab is a column position, not a run of spaces: one that already sits a
 * cell short of a stop widens to a single space. `offsetOf` is there because a
 * caller that annotates the text by offset — a `RichText`'s spans — has to move
 * its offsets with the characters, or every annotation after a tab lands short
 * of what it styled.
 */
export function expandTabs(text: string, tabSize: TabSize): TabExpansion {
  const [head, ...rest] = text.split("\t");
  const tabAt: number[] = []; // offset of each tab in `text`
  const grownBy: number[] = []; // code units added by this tab and every one before it
  const columnAfter = (piece: string, column: number): number => {
    const newline = piece.lastIndexOf("\n");
    return (newline < 0 ? column : 0) + cellLen(piece.slice(newline + 1));
  };

  // A piece's column is read only when a tab follows it, so text with no tab
  // costs one `split` and no measuring.
  let expanded = head!;
  let before = head!; // the piece the next tab follows
  let column = 0; // the column `before` starts at
  let offset = head!.length;
  let grown = 0;
  for (const piece of rest) {
    column = columnAfter(before, column);
    const spaces = tabSize - (column % tabSize);
    grown += spaces - 1;
    tabAt.push(offset);
    grownBy.push(grown);
    expanded += " ".repeat(spaces) + piece;
    column += spaces;
    before = piece;
    offset += 1 + piece.length;
  }

  // An offset moves by what every tab before it grew: the count of tabs at
  // offsets below it, found by bisection since `tabAt` ascends.
  const offsetOf = (at: number): number => {
    let low = 0;
    let high = tabAt.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (tabAt[mid]! < at) low = mid + 1;
      else high = mid;
    }
    return at + (low === 0 ? 0 : grownBy[low - 1]!);
  };
  return { text: expanded, offsetOf };
}
