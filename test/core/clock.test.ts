import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeClock } from "./fake-clock.js";
import { frameRequests, frameRate, systemClock, type Clock } from "../../src/core/clock.js";

describe("frameRate", () => {
  it.each([30, 1, 0.5, 12.5])("takes %s frames a second, with the interval between them", (perSecond) => {
    const rate = frameRate(perSecond);
    expect(rate.perSecond).toBe(perSecond);
    expect(rate.interval).toBe(1 / perSecond);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1e-7, Number.MIN_VALUE])("refuses %s", (perSecond) => {
    expect(() => frameRate(perSecond)).toThrow(RangeError);
  });

  it("takes the slowest rate a platform timer can wait out, and nothing slower", () => {
    const longest = (2 ** 31 - 1) / 1000;
    expect(frameRate(1.001 / longest).interval).toBeCloseTo(longest / 1.001);
    expect(() => frameRate(1 / (longest * 1.01))).toThrow(RangeError);
  });
});

// rich-animation-xi28.6rs: the one-shot a host waits on until its frame next changes.
describe("systemClock().at", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("ticks once when the clock reads the time, and not before", () => {
    vi.useFakeTimers();
    const clock = systemClock();
    const ticks: number[] = [];
    clock.at(clock.now() + 0.5, () => ticks.push(clock.now()));
    vi.advanceTimersByTime(499);
    expect(ticks).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(ticks).toHaveLength(1);
    vi.advanceTimersByTime(5000);
    expect(ticks).toHaveLength(1);
  });

  // A platform timer is due by the event loop's millisecond-truncated time,
  // so it can run while `performance.now()` still reads under the time asked
  // for. The clock's contract is its own reading: a timer that ran early
  // waits again for the remainder.
  it("does not tick while the clock still reads under the time, however early the timer runs", () => {
    vi.useFakeTimers();
    const clock = systemClock();
    const asked = clock.now() + 0.5;
    // The loop's timer fires at 500 ms; the high-resolution clock reads 499.4 ms then.
    const lagging = vi.spyOn(performance, "now").mockImplementation(() => asked * 1000 - 0.6);
    let ticked = 0;
    clock.at(asked, () => ticked++);
    vi.advanceTimersByTime(500);
    expect(ticked).toBe(0);
    lagging.mockImplementation(() => asked * 1000 + 0.1);
    vi.advanceTimersByTime(1);
    expect(ticked).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(ticked).toBe(1);
    lagging.mockRestore();
  });

  it("ticks as soon as it can for a time already past", () => {
    vi.useFakeTimers();
    const clock = systemClock();
    let ticked = 0;
    clock.at(clock.now() - 10, () => ticked++);
    vi.advanceTimersByTime(0);
    expect(ticked).toBe(1);
  });

  it("does not tick once the returned function is called", () => {
    vi.useFakeTimers();
    const clock = systemClock();
    let ticked = 0;
    const stop = clock.at(clock.now() + 0.1, () => ticked++);
    stop();
    vi.advanceTimersByTime(1000);
    expect(ticked).toBe(0);
  });

  // A slowed timeline stretches a three-second hold to a month: further off
  // than one platform timer holds, waited out in turns rather than refused.
  it("waits out a time further off than a timer can hold, and does not tick before it", () => {
    vi.useFakeTimers();
    const clock = systemClock();
    const month = 30 * 86_400;
    let ticked = 0;
    clock.at(clock.now() + month, () => ticked++);
    vi.advanceTimersByTime(month * 1000 - 1);
    expect(ticked).toBe(0);
    // A turn's remainder is rounded up to a whole millisecond, as every wait is.
    vi.advanceTimersByTime(2);
    expect(ticked).toBe(1);
  });

  it("refuses a time that is not a finite number of seconds", () => {
    const clock = systemClock();
    expect(() => clock.at(Number.NaN, () => {})).toThrow(RangeError);
    expect(() => clock.at(Number.POSITIVE_INFINITY, () => {})).toThrow(RangeError);
  });
});

it("adapts native animation frames to clock seconds and cancels their handles", () => {
  let callback: ((milliseconds: number) => void) | undefined;
  const cancel = vi.fn();
  vi.stubGlobal("requestAnimationFrame", (paint: typeof callback) => { callback = paint; return 7; });
  vi.stubGlobal("cancelAnimationFrame", cancel);
  try {
    const painted = vi.fn();
    const stop = systemClock().requestFrame!(painted);
    callback!(1234);
    expect(painted).toHaveBeenCalledWith(1.234);
    stop();
    expect(cancel).toHaveBeenCalledWith(7);
  } finally {
    vi.unstubAllGlobals();
  }
});

describe("frame requests on injected clocks", () => {
  it.each(["timer", "presentation"])("delivers synchronous %s registrations once and accepts subsequent requests", async (kind) => {
    const clock: Clock = {
      ...systemClock(), now: () => 3,
      at: (_due, fire) => { fire(); return () => {}; },
      requestFrame: kind === "presentation" ? (fire) => { fire(3); return () => {}; } : undefined,
    };
    const times: number[] = [];
    const frames = frameRequests(clock, (t) => times.push(t), (error) => { throw error; });
    frames.request(2);
    frames.request(2);
    await Promise.resolve();
    frames.request(3);
    await Promise.resolve();
    expect(times).toEqual([3, 3]);
  });

  it("waits on the injected clock after an early synchronous presentation", async () => {
    const clock = fakeClock();
    const paint = vi.fn();
    const frames = frameRequests({
      ...clock, requestFrame: (fire) => { fire(clock.now()); return () => {}; },
    }, paint, (error) => { throw error; });
    frames.request(0.01);
    await Promise.resolve();
    expect(clock.timers()).toBe(1);
    expect(paint).not.toHaveBeenCalled();
    clock.advance(0.01);
    await Promise.resolve();
    expect(paint.mock.calls).toEqual([[0.01]]);
    expect(clock.timers()).toBe(0);
  });

  it.each(["timer", "presentation"])("suppresses a %s callback delivered before registration throws", async (kind) => {
    const failed = new Error("registration failed");
    const fail = vi.fn();
    const paint = vi.fn();
    const clock: Clock = {
      ...systemClock(), now: () => 1,
      at: (_due, fire) => { fire(); throw failed; },
      requestFrame: kind === "presentation" ? (fire) => { fire(1); throw failed; } : undefined,
    };
    frameRequests(clock, paint, fail).request(1);
    expect(fail.mock.calls).toEqual([[failed]]);
    await Promise.resolve();
    expect(paint).not.toHaveBeenCalled();
  });

  it("routes a failed timer-to-presentation handoff to the host once", () => {
    const failed = new Error("display disconnected");
    let wake!: () => void;
    const fail = vi.fn();
    const frames = frameRequests({
      ...systemClock(), now: () => 0,
      at: (_due, tick) => { wake = tick; return () => {}; },
      requestFrame: () => { throw failed; },
    }, vi.fn(), fail);
    frames.schedule(1);
    wake();
    wake();
    expect(fail.mock.calls).toEqual([[failed]]);
  });
});
