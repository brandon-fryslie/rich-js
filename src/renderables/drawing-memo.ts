import { WeakMemo } from "../core/memo.js";
import type { Renderable } from "../core/protocol.js";
import type { Segment } from "../core/segment.js";
import type { ColorSpec } from "../core/color.js";
import type { Style } from "../core/style.js";

interface Entry<T> {
  readonly segments: readonly Segment[];
  readonly inputs: readonly unknown[];
  readonly prepared: T;
}

/**
 * One colour as a preparation reads it: the spec itself — its depth, its
 * slot where it has one, and its value to the channel — not its spelling,
 * which two values a hair apart in alpha can share.
 */
function sameColor(a: ColorSpec | undefined, b: ColorSpec | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  const [value, other] = [a.value, b.value];
  return a.type === b.type && a.number === b.number
    && (value === other || (value !== undefined && other !== undefined
      && value.red === other.red && value.green === other.green && value.blue === other.blue && value.alpha === other.alpha));
}

/**
 * Two styles a preparation cannot tell apart, apart from the box frame each
 * names: every field a preparation reads is compared as it is read —
 * colours as specs, attributes, link, anchor and the stamps that draw
 * nothing (`Style.equals`, read with the other's frame) — and `meta`, which
 * `equals` leaves out and a repainted segment's base style carries, entry by
 * entry, a key counting only where it is held on both sides. Which frame a
 * segment belongs to is the segments' own question (`sameSegments`), since
 * a drawing names its frame afresh each time it is drawn.
 */
function sameStyle(a: Style | undefined, b: Style | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined || !a.withBoxFrame(b.boxFrame).equals(b)) return false;
  if (!sameColor(a.color, b.color) || !sameColor(a.bgcolor, b.bgcolor) || !sameColor(a.underlineColor, b.underlineColor)) return false;
  const [meta, other] = [a.meta, b.meta];
  if (meta === other) return true;
  if (meta === undefined || other === undefined) return false;
  const keys = Object.keys(meta);
  return keys.length === Object.keys(other).length && keys.every((key) => Object.hasOwn(other, key) && Object.is(meta[key], other[key]));
}

/**
 * Whether `segments` is the finished drawing `previous` was: the same texts
 * under styles a preparation cannot tell apart, with the box frames
 * partitioning them the same way — a frame drawn again under a new name is
 * the same frame, a segment regrouped under another frame is not. Every
 * segment's frame is entered in the partition, one a segment shares with
 * its earlier self included, so a later segment cannot quietly regroup it.
 */
function sameSegments(segments: readonly Segment[], previous: readonly Segment[]): boolean {
  if (segments === previous) return true;
  if (segments.length !== previous.length) return false;
  let wasFrames: Map<object, object> | undefined;
  let nowOwners: Map<object, object> | undefined;
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i]!;
    const before = previous[i]!;
    if (segment.text !== before.text || segment.control !== before.control || !sameStyle(segment.style, before.style)) return false;
    const [frame, was] = [segment.style?.boxFrame, before.style?.boxFrame];
    if (frame === undefined || was === undefined) {
      if (frame !== was) return false;
    } else {
      if (wasFrames === undefined) {
        wasFrames = new Map();
        nowOwners = new Map();
      }
      const mapped = wasFrames.get(was);
      if (mapped !== undefined) {
        if (mapped !== frame) return false;
      } else if (nowOwners!.has(frame)) return false;
      else {
        wasFrames.set(was, frame);
        nowOwners!.set(frame, was);
      }
    }
  }
  return true;
}

/** An effect can prepare the same finished drawing once, even if the child allocates fresh segments. */
export class DrawingMemo<T> {
  private readonly elements = new WeakMemo<WeakMemo<Entry<T>, object>, Renderable>();

  get(element: Renderable, effect: object, segments: readonly Segment[], inputs: readonly unknown[], prepare: () => T): T {
    return this.elements.get(element, () => new WeakMemo()).get(
      effect,
      () => ({ segments, inputs, prepared: prepare() }),
      (entry) => entry.inputs.length === inputs.length && inputs.every((value, i) => value === entry.inputs[i])
        && sameSegments(segments, entry.segments),
    ).prepared;
  }
}
