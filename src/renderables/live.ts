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

import { frameRate, systemClock, type Clock, type FrameRate } from "../core/clock.js";
import { Console } from "../core/console.js";
import { Segment } from "../core/segment.js";
import { FinalFrameRenderer, SurfaceRenderer, type FrameSource, type Renderer, type Screen } from "../core/paint.js";
import { attemptEach } from "../core/attempt.js";
import { raised } from "../core/attempt-all.js";
import { fitHeight, render, type HostFrame, type FrameHost, type Renderable } from "../core/protocol.js";
import type { Unsubscribe } from "../core/subscription.js";
import { Timeline } from "../core/timeline.js";
import { frameNow, hostView, type HostTime, type View } from "../core/view.js";
import { State } from "../core/state.js";
import type { SendOutput, TerminalWrite } from "../core/terminal-capabilities.js";

// Nothing: what a Live made with no view draws until `update` gives it one.
const NOTHING: Renderable = { render: () => [] };
// What ended, as a hand-back that threw more than once names it.
const LIVE_ENDED = "Live: the display";

export interface LiveOptions {
  /**
   * How often auto-refresh polls the view, in frames a second.
   * Accepts the range supported by `frameRate`, including fractional rates. Defaults to 4.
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
  /** Poll the view at the configured rate while the display is started. Defaults to true. */
  autoRefresh?: boolean;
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
  private readonly _autoRefresh: boolean;
  private readonly _transient: boolean;
  private readonly _verticalOverflow: "crop" | "ellipsis" | "visible";
  private readonly _painter: Renderer;
  // The single pending poll, canceled when the display hands the terminal back.
  private readonly _poll = new State<Unsubscribe | undefined>(undefined);
  // [LAW:one-source-of-truth] The console's live region, held from `start()`
  // to the hand-back — which is what "started" means, so there is no separate
  // flag to disagree with it.
  private readonly _held = new State<Unsubscribe | null>(null);

  constructor(view?: View, options?: LiveOptions) {
    this._view = new State(hostView(view ?? NOTHING));
    this._console = options?.console ?? new Console();
    // [LAW:parse-dont-validate] Parsed whether or not it auto-refreshes, so a
    // rate that could never tick is refused where it is given.
    this._rate = frameRate(options?.refreshPerSecond ?? 4);
    this._clock = options?.clock ?? systemClock();
    this._timeline = new State(options?.timeline ?? Timeline.play(this._clock.now()));
    this._autoRefresh = options?.autoRefresh !== false;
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
    if (this._held.get() !== null) return;
    // Claimed before a byte is written, so a console another Live is running
    // on refuses this one with the terminal untouched.
    const held = this._console.claimLiveRegion({ around: (text) => this._stepAround(text) });
    this._held.set(held);
    this._painter.take();
    this._schedulePoll(held, this._clock.now());
  }

  stop(): void {
    const held = this._held.get();
    if (held === null) return;
    // [LAW:no-silent-failure] A final frame that throws still propagates, the
    // terminal is handed back on the way out, and what the hand-back throws
    // reaches the caller beside it, the frame's error first.
    const errors: unknown[] = [];
    try {
      if (this._transient) {
        this._paint(() => []);
      } else {
        this.refresh();
      }
    } catch (error) {
      errors.push(error);
    }
    errors.push(...attemptEach(this._release(held)));
    if (errors.length > 0) throw raised(errors, LIVE_ENDED);
  }

  update(view?: View, options?: { refresh?: boolean }): void {
    if (view !== undefined) {
      this._view.set(hostView(view));
    }
    if (options?.refresh) this.refresh();
  }

  refresh(): void {
    // A frame is drawn only while this Live holds the terminal, as in Rich:
    // before `start()` or after the hand-back it would land on a screen that
    // belongs to someone else — the main buffer, under the user's own output.
    const held = this._held.get();
    if (held === null) return;
    // [LAW:effects-at-boundaries] Anchor polling to the requested frame's
    // clock time so rendering work does not extend the interval.
    const time = this._time();
    this._paint(() => this._frame(time));
    this._schedulePoll(held, time.now);
  }

  private _schedulePoll(held: Unsubscribe, now: number): void {
    if (!this._autoRefresh || this._held.get() !== held) return;
    this._poll.get()?.();
    this._poll.set(undefined);
    const at = now + this._rate.interval;
    // No caller is on the stack to run `stop()` for a frame that throws
    // here, and in Node the throw ends the process — so the terminal is
    // handed back first, and the error then goes on to wherever an uncaught
    // one goes.
    const stop = this._clock.at(at, () => {
      try {
        this.refresh();
      } catch (error) {
        throw raised([error, ...attemptEach(this._release(held))], LIVE_ENDED);
      }
    });
    this._poll.set(stop);
  }

  private _frame(time: HostTime): Segment[][] {
    // [LAW:dataflow-not-control-flow] Both modes render under the terminal's
    // rows. Alternate screen fills a region, inline keeps its natural height.
    const options = this._console.options;
    const height = this._painter.height(options.height.rows);
    const frame = frameNow(this, time);
    const lines = Segment.splitLines(render(this._view.get(), {
      ...options,
      height,
      caret: this._painter.caret(this._console.destination),
      declare: this._painter.declare,
      frame,
    }));
    return fitHeight(this._overflow(lines, height.rows), height);
  }

  // What the console writes goes where the frame was, and the frame is painted
  // again under it, as Rich's render hook does — in the bytes the console
  // writes, so a render that throws writes nothing.
  private _stepAround(text: string): TerminalWrite {
    return this._painter.around(text, () => this._frame(this._time()), this._screen(), this._console.destination);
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
  // that re-enters finds nothing held.
  private _release(held: Unsubscribe): (() => void)[] {
    const cancelPoll = this._poll.get();
    this._held.set(null);
    this._poll.set(undefined);
    return [held, () => cancelPoll?.(), () => this._painter.handBack()];
  }
}

// A drawn frame as a renderable, each row a line, for the console to print.
function linesOf(frame: Segment[][]): Renderable {
  return { render: () => frame.flatMap((row) => [...row, Segment.line()]) };
}
