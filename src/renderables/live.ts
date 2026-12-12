/**
 * Live — animates a portion of the terminal by continuously re-rendering.
 *
 * Two modes, each painting every frame over the last in place
 * (`core/paint`):
 * - **Inline** (default): the frame starts at the cursor's line and keeps its
 *   own height. Good for spinners/progress bars below other output.
 * - **Alt-screen** (`altScreen: true`): enters the alternate screen buffer
 *   on start and restores the original buffer on stop. The screen is the
 *   frame's region, so a `Layout` fills it. Good for full-screen TUI apps.
 *
 * On a console that is not interactive — a file, a pipe, a CI log — neither
 * mode paints: what is printed goes out plain, and the frame is written once,
 * when the display stops, as Rich's `Live` does.
 *
 * Live is not built on `App`, though both take a terminal, paint a frame over
 * the last and hand the terminal back. That much is the `Renderer`'s, and both
 * hold one. The rest differs in who owns what. An `App` owns its terminal: it
 * starts and stops a `TerminalHost`, sets raw mode, reads keys and pointers,
 * suspends, and builds its own `Console` from the host. A `Live` owns none of
 * that. It draws into a `Console` its caller owns and goes on writing
 * through — a sink that may be a file, whose every other write has to step
 * around the frame (`Console.claimLiveRegion`) — and it reads no input. An
 * `App` over that console would need a host that cannot start, stop, read or
 * suspend, and a second owner of the console's writes.
 */

import { frameRequests, type FrameRequests, frameRate, systemClock, type Clock, type FrameRate } from "../core/clock.js";
import { Console } from "../core/console.js";
import { Segment } from "../core/segment.js";
import { FinalFrameRenderer, SurfaceRenderer, type FrameSource, type Renderer, type Screen } from "../core/paint.js";
import { attemptEach } from "../core/attempt.js";
import { raised } from "../core/attempt-all.js";
import { fitHeight, render, type HostFrame, type FrameHost, type Renderable } from "../core/protocol.js";
import type { Unsubscribe } from "../core/subscription.js";
import { Timeline } from "../core/timeline.js";
import { drawView, frameNow, hostView, nextFrame, type DrawnView, type HostTime, type View } from "../core/view.js";
import { refuseRenderWrite, State } from "../core/state.js";
import { plainWrite, type SendOutput, type TerminalWrite } from "../core/terminal-capabilities.js";

const DEFAULT_ANIMATION_RATE = frameRate(60);
// A Live constructed without a view can receive one later via update().
const NOTHING: Renderable = { render: () => [] };
// What ended, as a hand-back that threw more than once names it.
const LIVE_ENDED = "Live: the display";

export interface LiveOptions {
  /**
   * The polling cadence, or the maximum animation cadence in animation mode, in frames per second.
   * Accepts the range supported by `frameRate`, including fractional rates. Defaults to 4 when polling and 60 in animation mode.
   */
  refreshPerSecond?: number;
  /** What the auto-refresh waits on. The platform's, unless given. */
  clock?: Clock;
  /**
   * The map from the clock to the time the view is drawn for (`Timeline`).
   * Playing from 0 when the host is made, at the clock's pace, unless given
   * — so a tween in the view starts when the host is made, not when the clock
   * began; `live.timeline` reads and replaces it.
   */
  timeline?: Timeline;
  /** True also polls for external mutations (the default). "animation" draws
   * only when content changes with time. False steps with refresh(). */
  autoRefresh?: boolean | "animation";
  transient?: boolean;
  console?: Console;
  verticalOverflow?: "crop" | "ellipsis" | "visible";
  /** When true, Live enters the alternate screen buffer on start() and
   *  restores the original on stop(). The screen is the frame's region, so
   *  a full-screen layout fills it. */
  altScreen?: boolean;
}

export class Live implements FrameHost {
  private readonly _view: State<Renderable>;
  private readonly _console: Console;
  private readonly _rate: FrameRate;
  private readonly _clock: Clock;
  private readonly _timeline: State<Timeline>;
  private readonly _autoRefresh: boolean | "animation";
  private readonly _frames: FrameRequests;
  private readonly _transient: boolean;
  private readonly _verticalOverflow: "crop" | "ellipsis" | "visible";
  private readonly _painter: Renderer;
  // [LAW:one-source-of-truth] The console's live region, held from `start()`
  // to the hand-back — which is what "started" means, so there is no separate
  // flag to disagree with it.
  private readonly _held = new State<Unsubscribe | "stopping" | null>(null);

  constructor(view?: View, options?: LiveOptions) {
    this._view = new State(hostView(view ?? NOTHING));
    this._console = options?.console ?? new Console();
    // [LAW:parse-dont-validate] Parsed whether or not it auto-refreshes, so a
    // rate that could never tick is refused where it is given.
    this._rate = frameRate(options?.refreshPerSecond ?? (options?.autoRefresh === "animation" ? DEFAULT_ANIMATION_RATE.perSecond : 4));
    this._clock = options?.clock ?? systemClock();
    this._timeline = new State(options?.timeline ?? Timeline.play(this._clock.now()));
    this._autoRefresh = options?.autoRefresh ?? true;
    this._frames = frameRequests(this._clock, (time) => {
      try {
        this._refresh(time);
      } catch (error) {
        this._fail(error);
      }
    }, (error) => this._fail(error));
    this._transient = options?.transient ?? false;
    this._verticalOverflow = options?.verticalOverflow ?? "ellipsis";
    // [LAW:dataflow-not-control-flow] What the console is decides which
    // painter Live holds; every frame then takes the same path through it.
    // The final frame is a print, as in Rich, so a recording or a capture
    // holds it with everything else the console wrote.
    // What the painter writes takes the console's road, so its send log hears
    // a frame and what the program prints around it in byte order.
    const send: SendOutput = (decide) => this._console.send(decide);
    this._painter = this._console.isInteractive
      ? new SurfaceRenderer(options?.altScreen ? "alternate" : "inline", send, () => this._console.terminalFeatures)
      : new FinalFrameRenderer((frame) => this._console.print(linesOf(frame)), send, () => this._console.terminalFeatures);
  }

  /**
   * The console to print through while this Live runs: what it prints lands
   * above an inline frame. The alternate screen is all frame, and paints over it.
   */
  get console(): Console {
    return this._console;
  }

  /** The clock the auto-refresh waits on: where the host time a `Timeline` operation takes is read. */
  get clock(): Clock {
    return this._clock;
  }

  /** The map from the clock to the time the view is drawn for. */
  get timeline(): Timeline {
    return this._timeline.get();
  }

  /** The frame this Live draws now (`FrameHost`): the clock's now, through the timeline, on a frame it is the host of. */
  frameNow(): HostFrame {
    return frameNow(this, this._time());
  }

  private _time(): HostTime {
    return { now: this._clock.now(), timeline: this._timeline.get() };
  }

  /**
   * Replace the timeline and draw the frame for the time it now maps the
   * clock's now to, so a seek shows where it sought, once. Paused, the frame
   * samples that time on each refresh, including any configured polling.
   */
  set timeline(timeline: Timeline) {
    this._timeline.set(timeline);
    this.refresh();
  }

  start(): void {
    refuseRenderWrite(undefined);
    if (this._held.get() !== null) return;
    // Claimed before a byte is written, so a console another Live is running
    // on refuses this one with the terminal untouched.
    const held = this._console.claimLiveRegion({ around: (text) => this._stepAround(text) });
    this._held.set(held);
    try {
      this._painter.take();
      if (this._autoRefresh || this._view.get() !== NOTHING) this._refresh(this._clock.now());
    } catch (error) {
      this._fail(error);
    }
  }

  stop(): void {
    refuseRenderWrite(undefined);
    const held = this._held.get();
    if (typeof held !== "function") return;
    // [LAW:no-silent-failure] A final frame that throws still propagates, the
    // terminal is handed back on the way out, and what the hand-back throws
    // reaches the caller beside it, the frame's error first.
    const release = this._release(held);
    const errors: unknown[] = [];
    try {
      if (this._transient) {
        this._paint(() => []);
      } else {
        this._paint(() => this._frame(this._time()).lines);
      }
    } catch (error) {
      errors.push(error);
    }
    errors.push(...attemptEach(release));
    if (errors.length > 0) throw raised(errors, LIVE_ENDED);
  }

  update(view?: View, options?: { refresh?: boolean }): void {
    if (view !== undefined) {
      this._view.set(hostView(view));
    }
    if (options?.refresh) this.refresh();
    else if (view !== undefined && typeof this._held.get() === "function" && this._autoRefresh && this._console.isInteractive) {
      this._frames.request(this._clock.now() + (this._autoRefresh === true ? this._rate.interval : 0));
    }
  }

  refresh(): void {
    refuseRenderWrite(undefined);
    if (typeof this._held.get() === "function") this._refresh(this._clock.now());
  }

  private _refresh(now: number): void {
    if (typeof this._held.get() === "function") this._present(now, (source) => this._paint(source));
  }

  // Printing above a live region presents a frame too. Its new content
  // replaces the old frame's deadline through the same scheduling path.
  private _present<T>(now: number, paint: (source: FrameSource) => T): T {
    const held = this._held.get();
    const time = { now, timeline: this.timeline };
    let result: T;
    let due = Infinity;
    try {
      result = paint(() => {
        const drawn = this._frame(time);
        // Live can also poll opaque caller state. A final-frame renderer
        // defers this callback to hand-back and never arms a clock.
        const poll = this._autoRefresh === true ? now + this._rate.interval : Infinity;
        const cadence = this._autoRefresh === true && drawn.validUntil !== now ? DEFAULT_ANIMATION_RATE : this._rate;
        due = Math.min(poll, nextFrame(drawn, cadence));
        return drawn.lines;
      });
    } catch (error) {
      // A caller can repair a failed render. Never retry it from a timer
      // after its caller has already handled the error.
      throw raised([error, ...attemptEach([() => this._frames.cancel()])], LIVE_ENDED);
    }
    if (typeof held === "function" && this._autoRefresh && this._held.get() === held) this._frames.schedule(due);
    return result;
  }

  private _fail(error: unknown): never {
    const held = this._held.get();
    throw raised([error, ...attemptEach(typeof held === "function" ? this._release(held) : [])], LIVE_ENDED);
  }

  private _frame(time: HostTime): DrawnView {
    // [LAW:dataflow-not-control-flow] Both modes render under the terminal's
    // rows. Alternate screen fills a region, inline keeps its natural height.
    const options = this._console.options;
    const height = this._painter.height(options.height.rows);
    return drawView(this._view.get(), time, this, {
      ...options,
      height,
      caret: this._painter.caret(this._console.destination),
      declare: this._painter.declare,
    }, (view, under) => fitHeight(this._overflow(Segment.splitLines(render(view, under)), height.rows), height));
  }

  // What the console writes goes where the frame was, and the frame is painted
  // again under it, as Rich's render hook does — in the bytes the console
  // writes, so a render that throws writes nothing.
  private _stepAround(text: string): TerminalWrite {
    if (this._held.get() === "stopping") return plainWrite(text);
    return this._present(this._clock.now(), (source) => this._painter.around(text, source, this._screen(), this._console.destination));
  }

  // [LAW:effects-at-boundaries] The frame is fully rendered before a byte
  // reaches the terminal, and whatever takes the last frame away goes out in
  // the same write as the new one — so a render that throws leaves the last
  // good frame showing.
  private _paint(frame: FrameSource): void {
    this._painter.paint(frame, this._screen(), this._console.destination);
  }

  private _screen(): Screen {
    const { height, maxWidth } = this._console.options;
    return { rows: height.rows, cols: maxWidth };
  }

  // Lines past `rows`: dropped, with the last kept row replaced by an ellipsis,
  // or left for the terminal to scroll.
  private _overflow(lines: Segment[][], rows: number): Segment[][] {
    if (this._verticalOverflow === "visible" || lines.length <= rows) return lines;
    const kept = lines.slice(0, rows);
    if (this._verticalOverflow === "ellipsis" && kept.length > 0) {
      kept[kept.length - 1] = [new Segment("...")];
    }
    return kept;
  }

  // [LAW:single-enforcer] The one list of steps that hands the terminal back
  // — the region given up, the timer stopped, the title given back, the
  // cursor shown, the alternate screen left — whether `stop()` ran or a frame
  // threw with no caller to run it. For the caller to attempt whole
  // (`attemptEach`). The display is stopped as the list is made, so a step
  // that re-enters cannot take the region until hand-back is complete.
  private _release(held: Unsubscribe): (() => void)[] {
    this._held.set("stopping");
    return [() => this._frames.cancel(), () => this._painter.handBack(), held, () => this._held.set(null)];
  }
}

// A drawn frame as a renderable, each row a line, for the console to print.
function linesOf(frame: Segment[][]): Renderable {
  return { render: () => frame.flatMap((row) => [...row, Segment.line()]) };
}
