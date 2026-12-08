/**
 * FlexStrip — wrap-to-width horizontal layout for `StyledRenderable` items.
 *
 * Pack as many items as fit on a line, then break and continue. Each line is
 * an independent sub-strip: optional `Separator` end-caps fire at every line
 * boundary (not just the strip's first/last position), so a line break looks
 * the same as an endpoint to the separator. Composes with the Strip + Separator
 * primitive in `core/strip` — same `Separator` protocol, no new join semantics.
 *
 * [LAW:dataflow-not-control-flow] The pack walk is the same shape every
 * render: measure each item, render every separator form (start-cap, end-cap,
 * mid-join) up-front, then sweep items into lines. Line breaks are decided by
 * width data, not by control-flow special cases.
 *
 * [LAW:one-source-of-truth] The Strip primitive owns the join protocol;
 * FlexStrip reuses it verbatim. There is no second concept of "join."
 */

import { Segment } from "../core/segment.js";
import type {
  Renderable,
  Measurable,
  RenderOptions,
} from "../core/protocol.js";
import { render } from "../core/protocol.js";
import { drawItem, drawJoin, stripSnapshot, type Separator, type StyledRenderable } from "../core/strip.js";

export type FlexAlign = "left" | "center" | "right" | "justify";

export interface FlexStripOptions<T extends StyledRenderable> {
  /** Separator used between items within a line, and at line endpoints. */
  separator?: Separator<T>;
  /** Cells of horizontal space inserted on each side of an inter-item separator (default 0). */
  gap?: number;
  /** Line alignment when packed items don't fill the available width (default "left"). */
  align?: FlexAlign;
}

interface RenderedBlock {
  readonly segments: readonly Segment[];
  readonly width: number;
}

// A piece is packed beside others at the width it draws, so none is handed a
// justify, as `Strip` hands its items none: one that fills the canvas would
// take a row of its own. It stands where it is packed (`Segment.settled`).
function renderToBlock(r: Renderable, options: RenderOptions): RenderedBlock {
  const segments = [...Segment.settled(render(r, { ...options, justify: undefined }))];
  let width = 0;
  for (const s of segments) width += s.cellLength;
  return { segments, width };
}

const EMPTY_BLOCK: RenderedBlock = { segments: [], width: 0 };

const PAD_LEFT_BY_ALIGN: Record<FlexAlign, (spare: number) => number> = {
  left: () => 0,
  justify: () => 0,
  center: (spare) => Math.floor(spare / 2),
  right: (spare) => spare,
};

function computePadLeft(align: FlexAlign, spare: number): number {
  return PAD_LEFT_BY_ALIGN[align](spare);
}

// Return per-slot fill widths (length = itemCount - 1, possibly empty).
// Non-justify cases produce all zeros — the emit loop runs the same way.
function computeSlotFills(
  align: FlexAlign,
  isFinalLine: boolean,
  spare: number,
  itemCount: number,
): number[] {
  const slots = Math.max(0, itemCount - 1);
  const distribute = align === "justify" && !isFinalLine && slots > 0 && spare > 0;
  const totalFill = distribute ? spare : 0;
  const base = slots > 0 ? Math.floor(totalFill / slots) : 0;
  const extra = totalFill - base * slots;
  return Array.from({ length: slots }, (_, k) => base + (k < extra ? 1 : 0));
}

export class FlexStrip<T extends StyledRenderable = StyledRenderable>
  implements Renderable, Measurable
{
  readonly items: readonly T[];
  readonly separator: Separator<T> | undefined;
  readonly gap: number;
  readonly align: FlexAlign;

  constructor(items: readonly T[], options?: FlexStripOptions<T>) {
    this.items = items;
    this.separator = options?.separator;
    this.gap = options?.gap ?? 0;
    this.align = options?.align ?? "left";
  }

  layoutSnapshot(): (() => boolean) | undefined {
    return this.constructor === FlexStrip ? stripSnapshot(this.items, this.separator) : undefined;
  }

  *render(options: RenderOptions): Iterable<Segment> {
    const items = this.items;
    if (items.length === 0) return;

    const maxWidth = Math.max(1, options.maxWidth);
    const gap = this.gap;
    const separator = this.separator;

    // Pre-render every item and every separator form we might need. Doing this
    // up-front turns packing into a pure data computation over widths.
    const itemBlocks = items.map((it) => renderToBlock(drawItem(it), options));
    const startCap = (i: number): RenderedBlock =>
      separator ? renderToBlock(drawJoin(separator, null, items[i]!, { index: i }), options) : EMPTY_BLOCK;
    const endCap = (i: number): RenderedBlock =>
      separator ? renderToBlock(drawJoin(separator, items[i]!, null, { index: i + 1 }), options) : EMPTY_BLOCK;
    const midJoin = (i: number, j: number): RenderedBlock =>
      separator ? renderToBlock(drawJoin(separator, items[i]!, items[j]!, { index: j }), options) : EMPTY_BLOCK;

    // Build lines as arrays of "blocks" (item or join). Each line begins with
    // the start-cap for its first item and ends with the end-cap for its last.
    // `itemBlockIndices` records the block index of every *item* (i.e., the
    // packed renderable, not a gap/separator/cap), so justify can distribute
    // spare width across inter-item slots only — not between separator halves.
    type Line = {
      blocks: RenderedBlock[];
      width: number;
      lastIndex: number;
      itemBlockIndices: number[];
    };
    const lines: Line[] = [];
    let line: Line | null = null;
    const gapBlock: RenderedBlock = gap > 0
      ? { segments: [new Segment(" ".repeat(gap))], width: gap }
      : EMPTY_BLOCK;

    for (let i = 0; i < items.length; i++) {
      const item = itemBlocks[i]!;
      if (line === null) {
        const sc = startCap(i);
        const ec = endCap(i);
        const blocks = sc.width > 0 ? [sc, item] : [item];
        const itemBlockIndices = [blocks.length - 1];
        line = { blocks, width: sc.width + item.width, lastIndex: i, itemBlockIndices };
        // Tentatively reserve space for the line's eventual end-cap by
        // tracking it separately below — `line.width` is the open width
        // (without end-cap). We test fit using width + endCap on each step.
        // Always start a new line with at least the first item (overflow ok
        // per ticket: graceful fallback when an item is wider than terminal).
        // Stash end-cap for the close step.
        (line as Line & { endCap: RenderedBlock }).endCap = ec;
        continue;
      }

      const prev = line.lastIndex;
      const mid = midJoin(prev, i);
      const newEndCap = endCap(i);
      const addCost = (gap > 0 ? gap : 0) + mid.width + (gap > 0 ? gap : 0) + item.width;
      const closedWidthIfAdded = line.width + addCost + newEndCap.width;

      if (closedWidthIfAdded <= maxWidth) {
        if (gap > 0) line.blocks.push(gapBlock);
        if (mid.width > 0) line.blocks.push(mid);
        if (gap > 0) line.blocks.push(gapBlock);
        line.blocks.push(item);
        line.itemBlockIndices.push(line.blocks.length - 1);
        line.width += addCost;
        line.lastIndex = i;
        (line as Line & { endCap: RenderedBlock }).endCap = newEndCap;
      } else {
        // Close current line and start a new one with this item.
        const closing = (line as Line & { endCap: RenderedBlock }).endCap;
        if (closing.width > 0) line.blocks.push(closing);
        line.width += closing.width;
        lines.push(line);
        const sc = startCap(i);
        const ec = endCap(i);
        const blocks = sc.width > 0 ? [sc, item] : [item];
        const itemBlockIndices = [blocks.length - 1];
        line = { blocks, width: sc.width + item.width, lastIndex: i, itemBlockIndices };
        (line as Line & { endCap: RenderedBlock }).endCap = ec;
      }
    }
    // Close final line. `line` is non-null here: the loop runs at least once
    // (items.length > 0 was handled above).
    const finalLine = line!;
    {
      const closing = (finalLine as Line & { endCap: RenderedBlock }).endCap;
      if (closing.width > 0) finalLine.blocks.push(closing);
      finalLine.width += closing.width;
      lines.push(finalLine);
    }

    // [LAW:dataflow-not-control-flow] Single emission path for every line:
    // emit pad, walk every block, optionally emit a per-slot fill before each
    // non-first item. Variability lives in two precomputed value sequences
    // (`padLeft` and `slotFills`); the emit loop has no per-mode branch.
    //
    // - `padLeft` pushes the line right by 0 (left/justify), spare/2 (center),
    //   or full spare (right). Justify-on-final-line follows the left rule.
    // - `slotFills[k]` is the cells of fill emitted before the (k+1)-th item.
    //   Always 0 unless align=justify on a non-final line with ≥2 items.
    //
    // Putting the variability in data means the emit loop is the same shape
    // every render, and "what happens between two items" can never accidentally
    // become "what happens between separator halves" — the data decides.
    const align = this.align;
    for (let li = 0; li < lines.length; li++) {
      const ln = lines[li]!;
      const isLast = li === lines.length - 1;
      const spare = Math.max(0, maxWidth - ln.width);
      const padLeft = computePadLeft(align, spare);
      const slotFills = computeSlotFills(align, isLast, spare, ln.itemBlockIndices.length);
      const itemRankOf = new Map<number, number>();
      ln.itemBlockIndices.forEach((blockIdx, rank) => itemRankOf.set(blockIdx, rank));

      if (padLeft > 0) yield new Segment(" ".repeat(padLeft));
      for (let bi = 0; bi < ln.blocks.length; bi++) {
        const rank = itemRankOf.get(bi);
        if (rank !== undefined && rank > 0) {
          const fill = slotFills[rank - 1]!;
          if (fill > 0) yield new Segment(" ".repeat(fill));
        }
        yield* ln.blocks[bi]!.segments;
      }
      yield Segment.line();
    }
  }

  measure(options: RenderOptions): { minimum: number; maximum: number } {
    const items = this.items;
    if (items.length === 0) return { minimum: 0, maximum: 0 };
    let minimum = 0;
    let maximum = 0;
    for (let i = 0; i < items.length; i++) {
      const itemWidth = renderToBlock(items[i]!, options).width;
      const sc = this.separator
        ? renderToBlock(drawJoin(this.separator, null, items[i]!, { index: i }), options).width
        : 0;
      const ec = this.separator
        ? renderToBlock(drawJoin(this.separator, items[i]!, null, { index: i + 1 }), options).width
        : 0;
      minimum = Math.max(minimum, itemWidth + sc + ec);
      maximum += itemWidth;
      if (i > 0) {
        maximum += this.gap * 2;
        if (this.separator) {
          maximum += renderToBlock(drawJoin(this.separator, items[i - 1]!, items[i]!, { index: i }), options).width;
        }
      }
    }
    if (this.separator) {
      maximum += renderToBlock(drawJoin(this.separator, null, items[0]!, { index: 0 }), options).width;
      maximum += renderToBlock(drawJoin(this.separator, items[items.length - 1]!, null, { index: items.length }), options).width;
    }
    return { minimum, maximum };
  }
}
