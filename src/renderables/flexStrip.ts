/**
 * FlexStrip — wrap-to-width horizontal layout for `StyledRenderable` items.
 *
 * Pack as many items as fit on a line, then break and continue. Each line is
 * an independent sub-strip: optional `Separator` end-caps fire at every line
 * boundary (not just the strip's first/last position), so a line break looks
 * the same as an endpoint to the separator. Composes with the Strip + Separator
 * primitive in `core/strip` — same `Separator` protocol, no new join semantics.
 *
 * [LAW:one-source-of-truth] The Strip primitive owns the join protocol;
 * FlexStrip reuses it verbatim. There is no second concept of "join."
 */

import type { Anchor } from "../core/anchor.js";
import { cellCount } from "../core/cells.js";
import { Segment } from "../core/segment.js";
import { render, withBoundedWidth, withCellWidth, type Measurable, type Renderable, type RenderOptions } from "../core/protocol.js";
import { drawItem, drawJoin, drawStrip, joinOwners, stripSnapshot, type Separator, type StyledRenderable } from "../core/strip.js";

export type FlexAlign = "left" | "center" | "right" | "justify";

export interface FlexStripOptions<T extends StyledRenderable> {
  /** Separator used between items within a line, and at line endpoints. */
  separator?: Separator<T>;
  /** Cells of horizontal space inserted on each side of an inter-item separator (default 0). */
  gap?: number;
  /** Line alignment when packed items don't fill the available width (default "left"). */
  align?: FlexAlign;
}

/** A half-open interval of terminal cells on one physical row, all zero-based. */
export interface StripSpan {
  readonly row: number;
  readonly start: number;
  readonly end: number;
}

/** A join names the placements that own this cell. Even between two
 * items, a cell that follows just one edge has null on the other side. */
export type StripPart<K> =
  | { readonly kind: "body"; readonly key: K }
  | { readonly kind: "join"; readonly left: K | null; readonly right: K | null }
  | { readonly kind: "space" };

export interface StripRun<K> extends StripSpan {
  readonly part: StripPart<K>;
  readonly segment: Segment;
}

export interface FlexStripFit<K> {
  /** The original drawing, including controls, validity stamps and line endings. */
  readonly segments: readonly Segment[];
  /** The same drawing in physical rows, without the line endings. */
  readonly lines: readonly (readonly StripRun<K>[])[];
  /** Read a placement in a composed frame via Segment.anchorAt. */
  readonly partAt: (anchor: Anchor | undefined) => StripPart<K> | undefined;
  /** Each item's ranges in strip-local cells, empty when it draws no cells. */
  readonly spansByKey: ReadonlyMap<K, readonly StripSpan[]>;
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
  return { segments, width: Segment.getLineLength(segments) };
}

const EMPTY_BLOCK: RenderedBlock = { segments: [], width: 0 };

const PAD_LEFT_BY_ALIGN: Record<FlexAlign, (spare: number) => number> = {
  left: () => 0,
  justify: () => 0,
  center: (spare) => Math.floor(spare / 2),
  right: (spare) => spare,
};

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

interface Row {
  readonly slots: { before: RenderedBlock; body: RenderedBlock }[];
  width: number;
  tail: RenderedBlock;
}

function spaces(width: number): readonly Segment[] {
  return width ? [new Segment(" ".repeat(width))] : [];
}

// [LAW:dataflow-not-control-flow] Fill belongs between whole items. A
// separator may draw several cells, or only carry a validity stamp.
function* place(row: Row, width: number, gap: readonly Segment[], align: FlexAlign, final: boolean) {
  const spare = Math.max(0, width - row.width - row.tail.width);
  const fills = computeSlotFills(align, final, spare, row.slots.length);
  yield* spaces(PAD_LEFT_BY_ALIGN[align](spare));
  for (const [i, { before, body }] of row.slots.entries()) {
    if (i > 0) yield* gap;
    yield* before.segments;
    if (i > 0) {
      yield* gap;
      yield* spaces(fills[i - 1]!);
    }
    yield* body.segments;
  }
  yield* row.tail.segments;
  yield Segment.line();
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
    this.gap = spacing(options?.gap);
    this.align = options?.align ?? "left";
  }

  layoutSnapshot(): (() => boolean) | undefined {
    return this.constructor === FlexStrip ? stripSnapshot(this.items, this.separator) : undefined;
  }

  /**
   * Fit keyed occurrences. Each input retains its own identity even
   * when several share the same content. The separator sees the original items.
   */
  static fit<K extends PropertyKey, T extends StyledRenderable>(
    entries: readonly Entry<K, T>[],
    { separator, gap, align, ...options }: FlexStripOptions<T> & RenderOptions,
  ): FlexStripFit<K> {
    const keyed = keyedStrip<K, T>(separator);
    const strip = new FlexStrip(entries.map(keyed.item), { separator: keyed.joins, gap, align });
    return keyed.fit(strip, options);
  }

  /**
   * Draw explicit rows at natural width. A positive spaceBefore starts a
   * new strip after that many unowned cells. Each strip has its own caps.
   */
  static fitRows<K extends PropertyKey, T extends StyledRenderable>(
    rows: readonly (readonly (Entry<K, T> & { readonly spaceBefore?: number })[])[],
    { separator, ...options }: Omit<RenderOptions, "maxWidth"> & { separator?: Separator<T> } = {},
  ): FlexStripFit<K> {
    const keyed = keyedStrip<K, T>(separator);
    // Register every key before entering the render pass. A duplicate in a
    // later row must not advance animated content in an earlier one.
    const groups = rows.map(row => {
      const strips: { gap: number; items: ReturnType<typeof keyed.item>[] }[] = [];
      for (const entry of row) {
        const gap = spacing(entry.spaceBefore);
        if (gap || !strips.length) strips.push({ gap, items: [] });
        strips.at(-1)!.items.push(keyed.item(entry));
      }
      return strips;
    });
    const drawing: Renderable = {
      *render(under) {
        for (const row of groups) {
          for (const { gap, items } of row) {
            yield* spaces(gap);
            yield* drawStrip(items, keyed.joins, under);
          }
          yield Segment.line();
        }
      },
    };
    return keyed.fit(drawing, { ...options, maxWidth: Infinity });
  }

  *render(options: RenderOptions): Iterable<Segment> {
    options = withBoundedWidth(options, this);
    const bodies = this.items.map(item => renderToBlock(drawItem(item), options));
    const joins = this.joins(options);
    const gap = spaces(this.gap);

    // [LAW:one-source-of-truth] Keep each item with its preceding join.
    // The prospective tail is measured once and travels with the row.
    let row: Row = { slots: [], width: 0, tail: EMPTY_BLOCK };
    for (const [index, body] of bodies.entries()) {
      let before = row.slots.length ? joins.between(index) : joins.lead(index);
      const tail = joins.tail(index);
      if (row.slots.length && row.width + this.gap * 2 + before.width + body.width + tail.width > options.maxWidth) {
        yield* place(row, options.maxWidth, gap, this.align, false);
        row = { slots: [], width: 0, tail: EMPTY_BLOCK };
        before = joins.lead(index);
      }
      if (row.slots.length) row.width += this.gap * 2;
      row.slots.push({ before, body });
      row.width += before.width + body.width;
      row.tail = tail;
    }
    if (row.slots.length) yield* place(row, options.maxWidth, gap, this.align, true);
  }

  // [LAW:single-enforcer] A wrap replaces seam i by two caps at i.
  // Measurement and packing ask for those same three forms.
  private joins(options: RenderOptions) {
    const { items, separator } = this;
    const join = (left: T | null, right: T | null, index: number) =>
      separator ? renderToBlock(drawJoin(separator, left, right, { index }), options) : EMPTY_BLOCK;
    return {
      lead: (i: number) => join(null, items[i]!, i),
      between: (i: number) => join(items[i - 1]!, items[i]!, i),
      tail: (i: number) => join(items[i]!, null, i + 1),
    };
  }

  measure(options: RenderOptions): { minimum: number; maximum: number } {
    options = withCellWidth(options);
    const joins = this.joins(options);
    let minimum = 0;
    let maximum = 0;
    for (const [i, item] of this.items.entries()) {
      const width = renderToBlock(item, options).width;
      const lead = joins.lead(i).width;
      const tail = joins.tail(i).width;
      minimum = Math.max(minimum, lead + width + tail);
      maximum += (i === 0 ? lead : this.gap * 2 + joins.between(i).width) + width;
      if (i === this.items.length - 1) maximum += tail;
    }
    return { minimum, maximum };
  }
}

interface Entry<K, T> {
  readonly key: K;
  readonly content: T;
}

// [LAW:parse-dont-validate] Like Padding, both gaps and offsets occupy
// finite whole cells. Only the width offered by a host can be unbounded.
function spacing(width = 0): number {
  return Number.isFinite(width) ? cellCount(width) : 0;
}

function keyedStrip<K extends PropertyKey, T extends StyledRenderable>(separator?: Separator<T>) {
  const spansByKey = new Map<K, StripSpan[]>();
  const parts = new WeakMap<object, StripPart<K>>();
  // [LAW:composability] A placement owns its own anchor level. Keep the
  // item beneath it for effects confined to the original content.
  function item({ key, content }: Entry<K, T>) {
    if (spansByKey.has(key)) throw new Error(`Duplicate FlexStrip key: ${String(key)}`);
    spansByKey.set(key, []);
    const item = { key, content, ...drawItem(content), edgeStyle: content.edgeStyle.bind(content) };
    parts.set(item, { kind: "body", key });
    return item;
  }
  const joins: Separator<ReturnType<typeof item>> | undefined = separator && {
    join(left, right, context) {
      const join = separator.join(left?.content ?? null, right?.content ?? null, context);
      const owner = {};
      parts.set(owner, { kind: "join", left: left?.key ?? null, right: right?.key ?? null });
      return { render: under => Segment.anchorLines([[...render(join, under)]], owner)[0]! };
    },
  };

  function partAt(anchor: Anchor | undefined): StripPart<K> | undefined {
    for (let a = anchor; a; a = a.inner) {
      const part = parts.get(a.owner);
      if (!part) continue;
      if (part.kind !== "join") return part;
      // A single join can draw two independent caps. The separator
      // determines which sides survived, even if both items are identical.
      const sides = joinOwners(a.inner);
      return {
        kind: "join",
        left: sides?.left === null ? null : part.left,
        right: sides?.right === null ? null : part.right,
      };
    }
    return undefined;
  }

  function fit(drawing: Renderable, options: RenderOptions): FlexStripFit<K> {
    // [LAW:one-source-of-truth] Both indexes come from the visible drawing.
    // A hidden strip still reports layout validity through the normal pass.
    const segments = [...render(drawing, options)];
    const lines = Segment.splitLines(segments).map((line, row) => {
      let end = 0;
      return line.map((segment): StripRun<K> => {
        const start = end;
        end += segment.cellLength;
        const part = partAt(segment.style?.anchor) ?? { kind: "space" };
        if (part.kind === "body" && end > start) {
          const spans = spansByKey.get(part.key)!;
          const last = spans.at(-1);
          if (last?.row === row) spans[spans.length - 1] = { ...last, end };
          else spans.push({ row, start, end });
        }
        return { row, start, end, part, segment };
      });
    });
    return { segments, lines, spansByKey, partAt };
  }

  return { item, joins, fit };
}
