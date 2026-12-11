/**
 * Clock — the time source and timer whoever draws frames is handed, and the
 * frame rate it ticks at.
 *
 * [LAW:no-ambient-temporal-coupling] Frame rate belongs to whoever draws the
 * frames — an `App`, a `Live` — never to what is drawn, and each ticks on the
 * `Clock` it was given. An `App` reads the frame's time through that clock and
 * hands it to its view as data, so nothing rendered reads a clock, and an
 * effect sampled thirty times a second or once every two seconds runs the
 * same code.
 *
 * [LAW:effects-at-boundaries] The clock is a capability passed in, like the
 * `TerminalHost`: a test hands over a clock whose time it moves by hand and
 * counts frames with no real timer. Retired frame requests cannot paint.
 * `systemClock` adapts the platform clock and timers here, reading the
 * platform only when called.
 */

import { attemptAll, raised } from "./attempt-all.js";
import type { Unsubscribe } from "./subscription.js";

declare const parsed: unique symbol;

/**
 * How often frames are drawn: a positive, finite number of frames a second,
 * fractional included — 0.5 is one frame every two seconds.
 *
 * [LAW:parse-dont-validate] Only `frameRate` makes one, so holding a
 * `FrameRate` is the proof the number was checked, and nothing that takes one
 * checks it again.
 */
export interface FrameRate {
  readonly perSecond: number;
  /** Seconds from one frame to the next. */
  readonly interval: number;
  readonly [parsed]: true;
}

// The longest delay a platform timer holds, in seconds: setInterval clamps a
// longer one to a millisecond, which would turn the slowest rate into the
// fastest.
const LONGEST_INTERVAL = (2 ** 31 - 1) / 1000;

// Request presentation shortly before a deadline so a timer firing just
// after a display refresh does not cost another full refresh. The callback
// timestamp decides eligibility on displays of any frequency.
const PRESENTATION_LEAD = 1 / 60;

/**
 * `perSecond` as a `FrameRate`; anything but a positive, finite number throws,
 * and so does a rate whose frames are further apart than a timer can wait —
 * about 24.8 days.
 */
export function frameRate(perSecond: number): FrameRate {
  if (!(Number.isFinite(perSecond) && perSecond > 0 && 1 / perSecond <= LONGEST_INTERVAL)) {
    throw new RangeError(
      `a frame rate is a positive, finite number of frames a second, at most ${LONGEST_INTERVAL} s apart, not ${perSecond}`,
    );
  }
  return { perSecond, interval: 1 / perSecond } as FrameRate;
}

export interface Clock {
  /** Call paint once at a future presentation opportunity, unless canceled.
   * Its timestamp is monotonic seconds on the same time origin as now(). */
  requestFrame?(paint: (time: number) => void): Unsubscribe;
  /** The time now, in seconds, on this clock's own timeline, which never runs backwards. */
  now(): number;
  /** Call `tick` once a frame at `rate` until the returned function is called. */
  every(rate: FrameRate, tick: () => void): Unsubscribe;
  /**
   * Call `tick` once, when this clock reads `time` — as soon as it can for a
   * time already past — unless the returned function is called first.
   * A `time` that is not a finite number of seconds throws; one
   * further off than a platform timer can wait is waited for in turns.
   */
  at(time: number, tick: () => void): Unsubscribe;
}

/** The platform's monotonic clock and its timers. */
export function systemClock(): Clock {
  const now = (): number => performance.now() / 1000;
  // Browser presentation and performance.now() share a time origin. Terminal
  // clocks present directly from their deadline timer.
  const platform: typeof globalThis & {
    requestAnimationFrame?: (paint: (milliseconds: number) => void) => number;
    cancelAnimationFrame?: (id: number) => void;
  } = globalThis;
  return {
    now,
    requestFrame: typeof platform.requestAnimationFrame === "function" && typeof platform.cancelAnimationFrame === "function"
      ? (paint) => {
        const id = platform.requestAnimationFrame!((milliseconds) => paint(milliseconds / 1000));
        return () => platform.cancelAnimationFrame!(id);
      }
      : undefined,
    every: (rate, tick) => {
      const timer = setInterval(tick, rate.interval * 1000);
      return () => clearInterval(timer);
    },
    at: (time, tick) => {
      if (!Number.isFinite(time)) throw new RangeError(`a clock waits until a finite number of seconds, not ${time}`);
      // [LAW:single-enforcer] A platform timer is due by a whole millisecond
      // of the event loop's own time, truncated, so it can run while this
      // clock still reads under `time` — by most of a millisecond. The
      // contract is the clock's reading, and it is held here, once, for every
      // host: the wait is rounded up, and a timer that runs early is armed
      // again for what remains, so `tick` runs when `now()` has reached
      // `time` and not before. A host re-drawing at a frame's end would
      // otherwise draw the old frame again and wait again, every boundary.
      // A wait longer than a timer holds is the same re-arming, one longest
      // timer at a time, so a validity interval a slowed timeline stretches to months is
      // waited out rather than refused.
      let timer: ReturnType<typeof setTimeout>;
      const arm = (): void => {
        timer = setTimeout(() => (now() < time ? arm() : tick()), Math.min(LONGEST_INTERVAL * 1000, Math.ceil(Math.max(0, time - now()) * 1000)));
      };
      arm();
      return () => clearTimeout(timer);
    },
  };
}

/** One pending presentation per host. A wake for a distant change sleeps on
 * the clock before asking the browser to present. [LAW:single-enforcer] */
export interface FrameRequests {
  /** Keep the earliest request, so an input burst cannot postpone a paint. */
  request(due: number): void;
  /** Replace the last frame's prediction after sampling or changing cadence. */
  schedule(due: number): void;
  cancel(): void;
}

/** The host owns these requests just as it owns the timers of its clock. */
export function frameRequests(clock: Clock, paint: (time: number) => void, fail: (error: unknown) => void): FrameRequests {
  const present = clock.requestFrame?.bind(clock);
  interface Wait {
    readonly due: number;
    stop?: Unsubscribe;
  }
  let pending: Wait | undefined;
  // An obsolete callback has already lost ownership. Its cancellation error
  // belongs to cleanup. Retain the first such error until cancel(), with
  // bounded storage even if a long-running clock fails every cancellation.
  let retirementError: unknown[] = [];
  const retire = (wait: Wait | undefined): void => {
    if (!wait?.stop) return;
    const errors = attemptAll([wait.stop]);
    if (!retirementError.length) retirementError = errors;
  };
  const cancel = (): void => {
    const old = pending;
    pending = undefined;
    const errors = retirementError;
    retirementError = [];
    if (old?.stop) errors.push(...attemptAll([old.stop]));
    if (errors.length) throw raised(errors, "frame requests");
  };

  const abort = (error: unknown): void => fail(raised([error, ...attemptAll([cancel])], "frame requests"));
  const now = (): number | undefined => {
    try {
      const time = clock.now();
      if (!Number.isFinite(time)) throw new RangeError(`invalid clock time: ${time}`);
      return time;
    } catch (error) {
      abort(error);
      return undefined;
    }
  };
  // Each stage has its own identity, including the timer that hands off to
  // presentation. A clock may call back before returning its cancel handle.
  const arm = <T>(due: number, register: (deliver: (value: T) => void) => Unsubscribe, receive: (value: T, inline: boolean) => void): void => {
    const old = pending;
    const wait: Wait = { due };
    pending = wait;
    const deliver = (value: T, inline: boolean): void => {
      if (pending !== wait) return;
      pending = undefined;
      receive(value, inline);
    };
    try {
      wait.stop = register((value) => {
        // Finish registration before entering host code. In particular a
        // synchronous callback followed by a throw never publishes a frame.
        if (wait.stop) deliver(value, false);
        else queueMicrotask(() => deliver(value, true));
      });
    } catch (error) {
      if (pending === wait) pending = undefined;
      retire(old);
      return abort(error);
    }
    if (pending !== wait) retire(wait);
    retire(old);
  };

  const schedule = (due: number, earliest: boolean): void => {
    if (due !== Infinity && !Number.isFinite(due)) return abort(new RangeError(`invalid frame deadline: ${due}`));
    const current = pending?.due ?? Infinity;
    if (due === current || (earliest && due > current)) return;
    if (due === Infinity) {
      const old = pending;
      pending = undefined;
      return retire(old);
    }
    if (!present) {
      return arm<void>(due, (tick) => clock.at(due, tick), () => {
        const time = now();
        if (time !== undefined) paint(time);
      });
    }
    const onFrame = (time: number, inline: boolean): void => {
      if (!Number.isFinite(time)) return abort(new RangeError(`invalid frame timestamp: ${time}`));
      // A browser timestamps the rendering opportunity before the callback.
      if (time >= due) return paint(time);
      if (!inline) return waitForPresentation();
      // A manual presentation source can return the same early timestamp
      // until someone advances its clock. Yield to that clock before retrying.
      const current = now();
      if (current !== undefined) sleepUntil(current < due ? due : current + PRESENTATION_LEAD);
    };
    const waitForPresentation = (): void => arm(due, present, onFrame);
    const sleepUntil = (wake: number): void => arm<void>(due, (tick) => clock.at(wake, tick), waitForPresentation);
    const time = now();
    if (time === undefined) return;
    const wake = due - PRESENTATION_LEAD;
    if (wake <= time) waitForPresentation();
    else sleepUntil(wake);
  };
  return { cancel, schedule: (due) => schedule(due, false), request: (due) => schedule(due, true) };
}
