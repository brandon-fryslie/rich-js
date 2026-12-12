import { describe, expect, it } from "vitest";
import { Spinner } from "../../src/renderables/spinner.js";
import { record, type Policy, type Track } from "../../docs/.vitepress/frame-experiment.js";

const samples = (tracks: Track[], policy: Policy) => tracks.find(track => track.policy === policy)!.frames;

describe("the published frame scheduling experiment", () => {
  it("plays frames from the built-in material spinner catalogue", async () => {
    const spinner = new Spinner("material");
    const tracks = await record("material", "deadline", 30);
    const screens = samples(tracks, "app").map(frame => frame.screen);
    expect(screens[0]).toBe(spinner.frames[0]);
    expect(new Set(screens).size).toBeGreaterThan(20);
    expect(screens.every(screen => spinner.frames.includes(screen))).toBe(true);
  });

  it("shows held content sleeping, polling sampling between changes and noninteractive output waiting for stop", async () => {
    const terminal = await record("signal", "deadline", 4);
    const adaptive = samples(terminal, "app");
    expect(adaptive.map(({ time, text }) => [time, text])).toEqual([[0, "RED"], [0.63, "AMBER"], [1.08, "GREEN"]]);
    expect(samples(terminal, "animation")).toEqual(adaptive);
    expect(samples(terminal, "poll").length).toBeGreaterThan(adaptive.length);
    expect(samples(terminal, "file")).toMatchObject([{ time: 2, text: "GREEN", source: "final output" }]);
    expect(samples(terminal, "offscreen").map(f => f.validUntil)).toEqual([0.63, 1.08, Infinity]);
    const display = samples(await record("signal", "display", 4), "app");
    expect(display[1]!.time).toBeCloseTo(38 / 60, 10);
    expect(display[1]!.source).toBe("display opportunity");
  });

  it("exposes the silent edit by polling first and coalesces the later invalidations", async () => {
    const tracks = await record("edit", "deadline", 4);
    expect(samples(tracks, "poll").find(f => f.text === "Revised label")!.time).toBe(0.75);
    for (const policy of ["app", "animation", "manual"] as const) {
      expect(samples(tracks, policy).map(f => f.time)).toEqual([0, 1.55]);
    }
  });

  it("shows a stalled model advancing one step while elapsed motion jumps ahead", async () => {
    const tracks = await record("busy", "deadline", 4);
    const tick = samples(tracks, "tick");
    expect(tick.slice(0, 3).map(f => [f.time, f.ticks])).toEqual([[0, 0], [0.25, 1], [1.1, 2]]);
    expect(tick[2]!.text).toBe("88%");
    const slow = samples(await record("sweep", "deadline", 4), "app");
    const fast = samples(await record("sweep", "deadline", 8), "app");
    expect(fast.length).toBeGreaterThan(slow.length);
    expect(fast.at(-1)!.text).toBe(slow.at(-1)!.text);
  });
});
