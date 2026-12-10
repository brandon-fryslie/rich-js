/**
 * The host's renderable view and its requested frame time. The host maps one
 * clock reading through its timeline before passing the frame to the view.
 */

import { activePass, render, type HostFrame, type Renderable, type RenderOptions } from "./protocol.js";
import type { Segment } from "./segment.js";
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

/** A single host-clock reading and the timeline used to map it to frame time. */
export interface HostTime {
  readonly now: number;
  readonly timeline: Timeline;
}

/**
 * The time a frame drawn at `time` is drawn for, on the clock its cells are
 * stamped on: the time the timeline maps `now` to. [LAW:single-enforcer]
 * `frameNow` puts it on the rendered frame and on the one a host
 * hands out between frames (`frameNow`) — what a key is stamped with — so a
 * moment a widget keeps and the frame it is compared against are on one
 * clock.
 */
export function frameTime(time: HostTime): number {
  return Timeline.at(time.timeline, time.now);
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
 * `frameNow()` and supplies to renderables. [LAW:single-enforcer] The one
 * place a host's time is read for a frame, so the one place it is refused
 * inside a render or measure (`RenderClockError`): a renderable drawing in a
 * frame has that frame's time and asks nothing else, as `State.set` is
 * refused there (`./state.ts`). A frame is a value with no clock on it, so a
 * renderable handed one cannot read a second, moving time mid-render.
 */
export function frameNow(host: object, time: HostTime): HostFrame {
  if (activePass() !== undefined) throw new RenderClockError();
  return { time: frameTime(time), host };
}
