// sampleAndHold: any effect sampled and held on a step sequence — its time held at each
// step's start — at one redraw a second and at sixty.

import { describe, expect, it } from "vitest";
import { cellAttributes } from "../../src/renderables/effect.js";
import {
  Animation,
  CATPPUCCIN_MOCHA,
  ColorDepth,
  ColorRgba,
  EASES,
  Effected,
  Oklch,
  RichText,
  Style,
  stepSequence,
  drawnOf,
  sampleAndHold,
  wheel,
  type Effect,
} from "../../src/index.js";

/** The attributes of a cell whose style sets none. */
const PLAIN = cellAttributes(Style.null());

// [LAW:behavior-not-structure] What is asserted is the color a terminal is
// sent at each handed time: held within a step, moved at each step's start.

const label = new RichText(" rich-js ", { style: Style.parse("#1e1e2e on #89b4fa"), end: "", noWrap: true });
/** A wheel turning the whole way round in six seconds: a sixth of a turn a second, far from the catalogue's drift. */
const quick = wheel({ seconds: 6, ease: EASES.linear, swing: 0 }, 0);

/** The fill's hue at `t` under `effect`, in truecolor. */
function fillAt(effect: Effect, t: number): number {
  const segments = [...new Effected(label, effect, { key: "k" }).at(t).render({ maxWidth: 20, colorSystem: ColorDepth.TRUECOLOR, terminal: CATPPUCCIN_MOCHA })];
  const { pairs } = drawnOf(segments, ColorDepth.TRUECOLOR, { terminal: CATPPUCCIN_MOCHA, key: "element" });
  expect(pairs).toHaveLength(1);
  return Oklch.fromRgba(pairs[0]!.bg).h;
}
const turned = (from: number, to: number): number => (((to - from) % 360) + 360) % 360;

describe("sampleAndHold — an effect sampled and held on a step sequence", () => {
  const walk = sampleAndHold(quick, stepSequence([1]));

  it("holds one color within a step and changes at each step's start, sampled every 1/60 s", () => {
    const samples = Array.from({ length: 180 }, (_, i) => fillAt(walk, i / 60));
    const runs = samples.reduce<{ hue: number; count: number }[]>((runs, hue) => {
      const last = runs[runs.length - 1];
      if (last?.hue === hue) last.count++;
      else runs.push({ hue, count: 1 });
      return runs;
    }, []);
    expect(runs.map((run) => run.count)).toEqual([60, 60, 60]);
    // Each step is the wheel's frame at the step's start: a sixth of a turn on from the last.
    expect(turned(runs[0]!.hue, runs[1]!.hue)).toBeCloseTo(60, 0);
    expect(turned(runs[1]!.hue, runs[2]!.hue)).toBeCloseTo(60, 0);
  });

  it("draws the wheel's own frame at each step's start, so sampled once a second the two agree", () => {
    for (const t of [0, 1, 2, 5, 1e6 + 3]) expect(fillAt(walk, t)).toBe(fillAt(quick, t));
  });

  it("a step shorter than a second is skipped at one redraw a second, and seen at sixty", () => {
    const quarters = sampleAndHold(quick, stepSequence([0.25]));
    expect(new Set([0, 1, 2, 3].map((t) => fillAt(quarters, t))).size).toBe(4);
    for (const t of [0, 1, 2, 3]) expect(fillAt(quarters, t)).toBe(fillAt(quick, t));
    expect(new Set(Array.from({ length: 60 }, (_, i) => fillAt(quarters, i / 60))).size).toBe(4);
    const frozen = sampleAndHold(quick, stepSequence([0.25, 0.25, 0.25, 0.25]));
    expect(fillAt(frozen, 1.1)).toBe(fillAt(quick, 1));
  });

  it("steps may differ: each is drawn at its own start", () => {
    const uneven = sampleAndHold(quick, stepSequence([1, 0.5, 2.5]));
    expect(fillAt(uneven, 1.4)).toBe(fillAt(quick, 1));
    expect(fillAt(uneven, 1.5)).toBe(fillAt(quick, 1.5));
    expect(fillAt(uneven, 3.9)).toBe(fillAt(quick, 1.5));
    expect(fillAt(uneven, 4)).toBe(fillAt(quick, 4));
  });

  it("the held time reaches the effect as a time: an effect that reads nothing of it is unchanged", () => {
    const red: Effect = () => Animation.continuous(() => (colors) => ({ ...colors, fg: new ColorRgba(255, 0, 0) }));
    const held = sampleAndHold(red, stepSequence([1]));
    for (const t of [0, 0.3, 7.9]) expect(held(drawnOf([], ColorDepth.TRUECOLOR, { terminal: CATPPUCCIN_MOCHA, key: "element" })).at(t)({ fg: new ColorRgba(0, 0, 0), bg: new ColorRgba(0, 0, 0), attributes: PLAIN }, { row: 0, col: 0, seed: 0, pair: { fg: new ColorRgba(0, 0, 0), bg: new ColorRgba(0, 0, 0), terminal: { fg: false, bg: false }, reverse: false }, anchor: undefined, boxFrame: undefined, width: 1, seam: false }).fg.hex).toBe("#ff0000");
  });
});
