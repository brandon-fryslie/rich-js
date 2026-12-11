/**
 * The presentation host shapes a view to its output and receives the visible
 * lines and their next change on its clock. Layout reports also contribute
 * when an element currently has no cells. [LAW:one-source-of-truth]
 */

import type { FrameRate } from "./clock.js";
import { activePass, render, type HostFrame, type Renderable, type RenderOptions } from "./protocol.js";
import { Segment } from "./segment.js";
import { intersection, NEVER_CHANGES, type ValidityInterval } from "./style.js";
import { Timeline } from "./timeline.js";

/**
 * What a host draws: a renderable — an animation of renderables among them,
 * or anything holding one — or a function asked for one each frame.
 */
export type View = Renderable | (() => Renderable);

/** `view` as the renderable a host holds: a function is asked each time it is drawn. */
export function hostView(view: View): Renderable {
  return typeof view === "function" ? asked(view) : view;
}

/** A function view drawn as what it returns. */
const asked = (view: () => Renderable) => ({
  render: (options: RenderOptions): Iterable<Segment> => render(view(), options),
});

/** One reading of the host clock and its map to animation time. */
export interface HostTime {
  readonly now: number;
  readonly timeline: Timeline;
}

/** A host's frame was asked for during a render or measure. */
export class RenderClockError extends Error {
  constructor() {
    super(
      "a host's frame was asked for during a render or measure. A frame has one time, the one it is drawn for: " +
        "read it from the render options' `frame`, or ask the host between frames.",
    );
    this.name = "RenderClockError";
  }
}

/**
 * The frame `host` draws now, at `time`: what every host hands out as
 * `frameNow()`, and what `drawView` draws. [LAW:single-enforcer] The one
 * place a host's time is read for a frame, so the one place it is refused
 * inside a render or measure (`RenderClockError`): a renderable drawing in a
 * frame has that frame's time and asks nothing else, as `State.set` is
 * refused there (`./state.ts`). A frame is a value with no clock on it, so a
 * renderable handed one cannot read a second, moving time mid-render.
 */
export function frameNow(host: object, time: HostTime): HostFrame {
  if (activePass() !== undefined) throw new RenderClockError();
  return { time: Timeline.at(time.timeline, time.now), host };
}

/** What a frame drawn at host time `t` says about when it changes. */
export interface FrameSays {
  /** The host time the frame was drawn at. */
  readonly t: number;
  /** The first host moment, never before `t`, at which the frame may stop showing this: `t` while it moves, `Infinity` once it never will. */
  readonly validUntil: number;
}

/** A frame drawn from a view: its lines, and what it says. */
export interface DrawnView extends FrameSays {
  readonly lines: Segment[][];
}

/**
 * `view` drawn by `drawnBy` at `time` under `options`, its lines shaped by
 * `draw` — the host's own render under those options, with its height and
 * overflow — and when the frame changes on the host's clock: the validity interval its
 * cells say, carried back through the timeline. [LAW:one-source-of-truth]
 * `options` is the one place the frame reads the reader's preference for
 * motion, handed on to `draw` with the frame (`frameNow`): the time it is
 * drawn for and `drawnBy`, the host whose time that is.
 */
export function drawView(
  view: View,
  time: HostTime,
  drawnBy: object,
  options: RenderOptions,
  draw: (renderable: Renderable, options: RenderOptions) => Segment[][] = (r, under) => Segment.splitLines(render(r, under)),
): DrawnView {
  const { now: host, timeline } = time;
  let told = NEVER_CHANGES;
  const onValidity = (validity: ValidityInterval): void => {
    told = intersection(told, validity);
    options.onValidity?.(validity);
  };
  // Made before the render opens: the one time the frame has.
  const frame = frameNow(drawnBy, time);
  // Its rows are filled where they meet the screen (`paint.ts`), as a printed line's are by the print.
  const lines = draw(hostView(view), { ...options, frame, onValidity });
  // The timeline reads only the edge it is approaching. A paused frame
  // inspects no rows, and a playing frame scans each visible cell once.
  const validUntil = Timeline.nextChange(timeline, host, {
    get validUntil() {
      return lines.reduce((end, row) => Math.min(end, Segment.validUntil(row)), told.validUntil);
    },
    get validFrom() {
      return lines.reduce((start, row) => Math.max(start, Segment.validFrom(row)), told.validFrom);
    },
  });
  return { t: host, lines, validUntil };
}

/** Earliest animation sample a host needs, bounded by its presentation rate. */
export function nextFrame({ t, validUntil }: FrameSays, rate: FrameRate): number {
  return Math.max(t + rate.interval, validUntil);
}
