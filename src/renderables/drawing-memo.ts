import { WeakMemo } from "../core/memo.js";
import type { Renderable } from "../core/protocol.js";
import type { Segment } from "../core/segment.js";

interface Entry<T> {
  readonly segments: readonly Segment[];
  readonly inputs: readonly unknown[];
  readonly prepared: T;
}

/** An effect can prepare the same finished drawing once, even if the child allocates fresh segments. */
export class DrawingMemo<T> {
  private readonly elements = new WeakMemo<WeakMemo<Entry<T>, object>, Renderable>();

  get(element: Renderable, effect: object, segments: readonly Segment[], inputs: readonly unknown[], prepare: () => T): T {
    return this.elements.get(element, () => new WeakMemo()).get(
      effect,
      () => ({ segments, inputs, prepared: prepare() }),
      (entry) => entry.inputs.length === inputs.length && inputs.every((value, i) => value === entry.inputs[i])
        && (entry.segments === segments || entry.segments.length === segments.length && segments.every((segment, i) => {
          const previous = entry.segments[i]!;
          return segment === previous || (segment.text === previous.text && segment.style === previous.style && segment.control === previous.control);
        })),
    ).prepared;
  }
}
