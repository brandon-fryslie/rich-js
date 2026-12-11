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
 * counts frames with no real timer, and nothing it starts can outlive the
 * thing that started it. `systemClock` is the one place the library reads the
 * platform's clock and timers, and it reads them only when called.
 */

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
  let pending: { readonly due: number; stop: Unsubscribe } | undefined;
  const cancel = (): void => {
    const old = pending;
    pending = undefined;
    old?.stop();
  };
  const schedule = (due: number): void => {
    const old = pending;
    if (due === (old?.due ?? Infinity)) return;
    if (due === Infinity) return cancel();
    const next = { due, stop: () => {} };
    const deliver = (time: number): void => {
      if (pending !== next) return;
      pending = undefined;
      paint(time);
    };
    const onFrame = (time: number): void => {
      if (pending !== next) return;
      // The browser timestamps a rendering opportunity before running its
      // callbacks. A timer can become due after that timestamp was sampled.
      if (time >= due) deliver(time);
      else waitForPresentation();
    };
    const waitForPresentation = (): void => {
      if (pending !== next) return;
      if (!present) return deliver(clock.now());
      try {
        next.stop = present(onFrame);
      } catch (error) {
        pending = undefined;
        fail(error);
      }
    };
    const wake = present ? due - PRESENTATION_LEAD : due;
    next.stop = present && wake <= clock.now()
      ? present(onFrame)
      : clock.at(wake, waitForPresentation);
    // Arm before retiring the old wait. Even a cancellation that throws
    // cannot deliver a stale frame, and the new wait remains owned.
    pending = next;
    old?.stop();
  };
  return {
    schedule,
    cancel,
    request(due) {
      if (due < (pending?.due ?? Infinity)) schedule(due);
    },
  };
}
