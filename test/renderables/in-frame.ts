/**
 * A renderable drawn the way a host draws it in a frame for `t`: every
 * animation placed anywhere in it — an `Effected`, a tween mapped to a text —
 * draws at `t` and stamps its cells there, as it does under a `Live` or an
 * `App` whose frame is drawn for `t`. What a test that pins one moment of a
 * placed animation draws it through.
 */

import { Measurement } from "../../src/core/measure.js";
import { render, type FrameHost, type Measurable, type Renderable, type RenderOptions } from "../../src/core/protocol.js";
import { Segment } from "../../src/core/segment.js";
import { Timeline } from "../../src/core/timeline.js";
import { drawView, hostView, type DrawnView, type View } from "../../src/core/view.js";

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
 * read by `drawView`, the one place a host reads it.
 */
export function drawnAt(view: View, t: number, options: RenderOptions, timeline: Timeline = Timeline.play(0)): DrawnView {
  return drawView(hostView(view), { now: t, epoch: 0, timeline }, {}, options, (r, under) => Segment.splitLines(render(r, under)));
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
