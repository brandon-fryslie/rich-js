/**
 * A renderable drawn the way a host draws it in a frame for `t`: every
 * animation placed anywhere in it — an `Effected`, a tween mapped to a text —
 * draws at `t` and stamps its cells there, as it does under a `Live` or an
 * `App` whose frame is drawn for `t`. What a test that pins one moment of a
 * placed animation draws it through.
 */

import type { Animation } from "../../src/core/animation.js";
import { Measurement } from "../../src/core/measure.js";
import { render, type FrameHost, type Measurable, type Renderable, type RenderOptions } from "../../src/core/protocol.js";
import { Segment } from "../../src/core/segment.js";
import { intersection, NEVER_CHANGES, type ValidityInterval } from "../../src/core/style.js";
import { Timeline } from "../../src/core/timeline.js";
import { frameNow, hostView, type HostTime, type View } from "../../src/core/view.js";

/**
 * A host standing still at 0: what a fixture that is timed on its host — a
 * `Progress` — is made for (`drawnBy: STILL`), and the frame a gate that draws
 * every renderable draws them in, `STILL.frameNow()`, which draws each as a
 * frame-less print does, at 0, and a `Progress` in a frame of its own host.
 */
export const STILL: FrameHost = { frameNow: () => ({ time: 0, host: STILL }) };

export function inFrame(renderable: Renderable, t: number): Renderable & Measurable {
  const host = {};
  const at = (options: RenderOptions): RenderOptions => ({ ...options, frame: { time: t, host } });
  return { render: (options) => render(renderable, at(options)), measure: (options) => Measurement.get(at(options), renderable) };
}

/**
 * `view` drawn by a host on `timeline` (playing from 0 unless given), at host
 * time `t`: the lines, and when the frame says it next changes — what its
 * cells carry and what it was told no cell carries (`RenderOptions.onValidity`) —
 * collected here as an explicit client of the render protocol.
 */
export function drawnAt(view: View, t: number, options: RenderOptions, timeline: Timeline = Timeline.play(0)): DrawnView {
  return readFrameValidity(hostView(view), { now: t, timeline }, {}, options, (r, under) => Segment.splitLines(render(r, under)));
}

/**
 * The first moment after 0, on a quarter-second grid up to a minute, at which
 * `draw` draws other than it does at 0: when a placed animation that starts
 * from rest — a pulsing bar, whose first pass has not set off at 0 — first
 * shows. A test that needs it moving asks for that moment rather than naming
 * one, which only the draws of the day made true.
 */
export function firstChange(draw: (t: number) => string): number {
  const rest = draw(0);
  for (let t = 0.25; t <= 60; t += 0.25) if (draw(t) !== rest) return t;
  throw new Error("draws the same at every moment of a minute");
}

/** What a frame drawn at host time `t` says about when it changes. */
interface FrameSays {
  /** The host time the frame was drawn at. */
  readonly t: number;
  /** The first host moment, never before `t`, at which the frame may stop showing this: `t` while it moves, `Infinity` once it never will. */
  readonly validUntil: number;
}

/** A frame drawn from a view: its lines, and what it says. */
interface DrawnView extends FrameSays {
  readonly lines: Segment[][];
}

/** The validity interval of the frame `lines` draw, told `told` besides: the intersection of its cells' validity intervals and it. */
const frameValidity = (lines: Segment[][], told: ValidityInterval): ValidityInterval =>
  lines.reduce((validity, row) => intersection(validity, { validFrom: Segment.validFrom(row), validUntil: Segment.validUntil(row) }), told);

/**
 * `view` drawn by `drawnBy` at `time` under `options`, its lines shaped by
 * `draw` — the host's own render under those options, with its height and
 * overflow — and when the frame changes on the host's clock: the validity interval its
 * cells say, carried back through the timeline. [LAW:one-source-of-truth]
 * `options` is the one place the frame reads the reader's preference for
 * motion, handed on to `draw` with the frame (`frameNow`): the time it is
 * drawn for and `drawnBy`, the host whose time that is.
 */
export function readFrameValidity(
  view: Renderable,
  time: HostTime,
  drawnBy: object,
  options: RenderOptions,
  draw: (renderable: Renderable, options: RenderOptions) => Segment[][],
): DrawnView {
  const { now: host, timeline } = time;
  let told = NEVER_CHANGES;
  const onValidity = (validity: ValidityInterval): void => {
    told = intersection(told, validity);
  };
  // Made before the render opens: the one time the frame has.
  const frame = frameNow(drawnBy, time);
  // Its rows are filled where they meet the screen (`paint.ts`), as a printed line's are by the print.
  const lines = draw(view, { ...options, frame, onValidity });
  const validity = frameValidity(lines, told);
  // The frame as the sample of the view it is, on the timeline's clock; the
  // timeline says when the host's clock leaves its validity interval.
  const sample: Animation<Segment[][]> = { at: () => lines, validUntil: () => validity.validUntil, validFrom: () => validity.validFrom, reduced: () => sample };
  const validUntil = Timeline.run(timeline, sample).validUntil(host);
  return { t: host, lines, validUntil };
}
