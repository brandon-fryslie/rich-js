import { describe, it, expect } from "vitest";
import { MEMO_MAX } from "../../src/core/memo.js";
import { ColorRgba, relativeLuminance } from "../../src/core/color.js";
import {
  IDENTITY,
  INVERT_LIGHTNESS,
  Oklch,
  isIdentityKey,
  type OklchWeights,
} from "../../src/core/oklch.js";

// Reference values from Björn Ottosson's OKLab spec; tolerance accounts
// for ULP-level drift through cbrt and the inverse cube.
const PRECISION = 0.005;

describe("Oklch.fromRgba — reference values", () => {
  it("keeps alpha exact across allocations and recomputes the same coordinates when a color ages out", () => {
    const color = (alpha: number) => new ColorRgba(33, 52, 117, alpha);
    const retained = color(1);
    const first = Oklch.fromRgba(retained);
    for (const alpha of [0.5, 0.501, 0.99999999, 1]) {
      const next = Oklch.fromRgba(color(alpha));
      expect([next.l, next.c, next.h, next.alpha]).toEqual([first.l, first.c, first.h, alpha]);
    }
    for (let i = 0; i <= MEMO_MAX; i++) Oklch.fromRgba(new ColorRgba(0, i >> 8, i & 255));
    // [LAW:behavior-not-structure] A bounded cache can evict a color even if
    // the caller retains its input. Recomputing must preserve its coordinates.
    expect(Oklch.fromRgba(retained)).toEqual(first);
    expect(Oklch.fromRgba(color(1))).toEqual(first);
  });

  it("pure red", () => {
    const c = Oklch.fromRgba(new ColorRgba(255, 0, 0));
    expect(c.l).toBeCloseTo(0.628, 2);
    expect(c.c).toBeCloseTo(0.258, 2);
    expect(c.h).toBeCloseTo(29.23, 1);
  });

  it("pure green", () => {
    const c = Oklch.fromRgba(new ColorRgba(0, 255, 0));
    expect(c.l).toBeCloseTo(0.866, 2);
    expect(c.c).toBeCloseTo(0.295, 2);
    expect(c.h).toBeCloseTo(142.5, 1);
  });

  it("pure blue", () => {
    const c = Oklch.fromRgba(new ColorRgba(0, 0, 255));
    expect(c.l).toBeCloseTo(0.452, 2);
    expect(c.c).toBeCloseTo(0.313, 2);
    expect(c.h).toBeCloseTo(264.05, 1);
  });

  it("white is L=1, C=0", () => {
    const c = Oklch.fromRgba(new ColorRgba(255, 255, 255));
    expect(c.l).toBeCloseTo(1, 3);
    expect(c.c).toBeLessThan(PRECISION);
  });

  it("black is L=0, C=0", () => {
    const c = Oklch.fromRgba(new ColorRgba(0, 0, 0));
    expect(c.l).toBeCloseTo(0, 3);
    expect(c.c).toBeLessThan(PRECISION);
  });

  it("hue is pinned to 0 for achromatic colors (stable round-trip)", () => {
    expect(Oklch.fromRgba(new ColorRgba(128, 128, 128)).h).toBe(0);
    expect(Oklch.fromRgba(new ColorRgba(0, 0, 0)).h).toBe(0);
  });

  it("alpha passes through", () => {
    const c = Oklch.fromRgba(new ColorRgba(100, 200, 50, 0.4));
    expect(c.alpha).toBeCloseTo(0.4, 6);
  });
});

describe("Oklch round-trip — fromRgba → toRgba", () => {
  // ULP-scale drift through cbrt and inverse-cube is bounded; for the
  // theme-data palette domain (saturated UI colors) the empirical max
  // drift is ≤1 byte per channel.
  const ROUND_TRIP_TOL = 1;

  const samples = [
    new ColorRgba(0, 0, 0),
    new ColorRgba(255, 255, 255),
    new ColorRgba(128, 128, 128),
    new ColorRgba(255, 0, 0),
    new ColorRgba(0, 255, 0),
    new ColorRgba(0, 0, 255),
    new ColorRgba(133, 165, 152),    // gruvbox primary
    new ColorRgba(255, 121, 198),    // dracula accent
    new ColorRgba(40, 42, 54),       // dracula background
    new ColorRgba(245, 194, 231),    // catppuccin pink
  ];

  it.each(samples)("preserves %s within tolerance", (rgba) => {
    const out = Oklch.fromRgba(rgba).toRgba();
    expect(Math.abs(out.red - rgba.red)).toBeLessThanOrEqual(ROUND_TRIP_TOL);
    expect(Math.abs(out.green - rgba.green)).toBeLessThanOrEqual(ROUND_TRIP_TOL);
    expect(Math.abs(out.blue - rgba.blue)).toBeLessThanOrEqual(ROUND_TRIP_TOL);
    expect(out.alpha).toBe(rgba.alpha);
  });

  it("preserves alpha exactly (no quantization on alpha)", () => {
    const src = new ColorRgba(120, 80, 40, 0.37);
    expect(Oklch.fromRgba(src).toRgba().alpha).toBe(0.37);
  });
});

describe("Oklch.applyKey", () => {
  it("IDENTITY returns the same instance (data-as-no-op)", () => {
    // [LAW:dataflow-not-control-flow] — same pattern as
    // ColorRgba.compositeOver short-circuiting on alpha=1.
    const c = Oklch.fromRgba(new ColorRgba(200, 100, 50));
    expect(c.applyKey(IDENTITY)).toBe(c);
  });

  it("isIdentityKey distinguishes identity from near-identity", () => {
    expect(isIdentityKey(IDENTITY)).toBe(true);
    expect(isIdentityKey({ ...IDENTITY, hueShift: 0.0001 })).toBe(false);
    expect(isIdentityKey({ ...IDENTITY, chromaScale: 1.0001 })).toBe(false);
  });

  it("treats a whole-turn hueShift as identity (it is a no-op)", () => {
    expect(isIdentityKey({ ...IDENTITY, hueShift: 360 })).toBe(true);
    expect(isIdentityKey({ ...IDENTITY, hueShift: -360 })).toBe(true);
    expect(isIdentityKey({ ...IDENTITY, hueShift: 720 })).toBe(true);
    // applyKey then short-circuits a whole-turn rotation to the same instance.
    const c = Oklch.fromRgba(new ColorRgba(120, 80, 200));
    expect(c.applyKey({ ...IDENTITY, hueShift: 360 })).toBe(c);
  });

  it("rotates hue and wraps at 360", () => {
    const red = Oklch.fromRgba(new ColorRgba(255, 0, 0)); // h ~29°
    const rotated = red.applyKey({
      hueShift: 360,
      chromaScale: 1,
      lightnessScale: 1,
      lightnessShift: 0,
    });
    expect(rotated.h).toBeCloseTo(red.h, 5); // 360° rotation is identity
  });

  it("180° rotation puts red near cyan-blue family", () => {
    const red = Oklch.fromRgba(new ColorRgba(255, 0, 0));
    const flipped = red.applyKey({
      hueShift: 180,
      chromaScale: 1,
      lightnessScale: 1,
      lightnessShift: 0,
    });
    // Original red is ~29°; 180° away is ~209° (cyan-blue region).
    expect(flipped.h).toBeGreaterThan(180);
    expect(flipped.h).toBeLessThan(240);
  });

  it("negative hue shifts wrap positive", () => {
    const c = new Oklch(0.5, 0.1, 30, 1);
    const shifted = c.applyKey({
      hueShift: -60,
      chromaScale: 1,
      lightnessScale: 1,
      lightnessShift: 0,
    });
    expect(shifted.h).toBeCloseTo(330, 5);
  });

  it("chroma scale of 0 yields achromatic (no chroma)", () => {
    const c = Oklch.fromRgba(new ColorRgba(200, 100, 50));
    const muted = c.applyKey({
      hueShift: 0,
      chromaScale: 0,
      lightnessScale: 1,
      lightnessShift: 0,
    });
    expect(muted.c).toBe(0);
    // toRgba on c=0 should produce a gray (R=G=B within tolerance).
    const gray = muted.toRgba();
    expect(Math.abs(gray.red - gray.green)).toBeLessThanOrEqual(1);
    expect(Math.abs(gray.green - gray.blue)).toBeLessThanOrEqual(1);
  });

  it("chroma collapse pins h=0 even when hueShift is non-zero", () => {
    // Without pinning, applyKey({chromaScale:0, hueShift:60}).h would be
    // (this.h + 60). With pinning, it's 0 — matching fromRgba's convention
    // for achromatic colors so the round-trip is stable.
    const c = Oklch.fromRgba(new ColorRgba(200, 100, 50));
    const muted = c.applyKey({
      hueShift: 60,
      chromaScale: 0,
      lightnessScale: 1,
      lightnessShift: 0,
    });
    expect(muted.c).toBe(0);
    expect(muted.h).toBe(0);
    // Round-trip stability: fromRgba(muted.toRgba()).h should also be 0.
    expect(Oklch.fromRgba(muted.toRgba()).h).toBe(0);
  });

  it("INVERT_LIGHTNESS flips L around the midpoint", () => {
    const dark = new Oklch(0.15, 0.0, 0, 1);   // near-black
    const flipped = dark.applyKey(INVERT_LIGHTNESS);
    expect(flipped.l).toBeCloseTo(0.85, 5);
    expect(flipped.c).toBe(0);
    expect(flipped.h).toBe(0);
  });

  it("lightness shift clamps to [0,1]", () => {
    const c = new Oklch(0.5, 0.1, 30, 1);
    const high = c.applyKey({
      hueShift: 0,
      chromaScale: 1,
      lightnessScale: 1,
      lightnessShift: 10,
    });
    expect(high.l).toBe(1);
    const low = c.applyKey({
      hueShift: 0,
      chromaScale: 1,
      lightnessScale: 1,
      lightnessShift: -10,
    });
    expect(low.l).toBe(0);
  });
});

describe("Oklch.toRgba — gamut clamping", () => {
  it("clamps out-of-gamut chroma without throwing", () => {
    // An extreme C value far beyond what sRGB can represent at this hue.
    const wild = new Oklch(0.5, 2.0, 30, 1);
    const out = wild.toRgba();
    expect(out).toBeInstanceOf(ColorRgba);
    // All channels in valid byte range (the constructor would have thrown otherwise).
    expect(out.red).toBeGreaterThanOrEqual(0);
    expect(out.red).toBeLessThanOrEqual(255);
  });

  it("gamut-clamping reduces chroma but preserves hue and lightness", () => {
    const wild = new Oklch(0.5, 2.0, 30, 1);
    const back = Oklch.fromRgba(wild.toRgba());
    // L and H should survive (up to round-trip noise); only C shrinks.
    expect(back.l).toBeCloseTo(0.5, 2);
    expect(back.h).toBeCloseTo(30, 1);
    expect(back.c).toBeLessThan(2.0);
  });

  it("normalizes a negative chroma to achromatic, not a flipped hue", () => {
    // toRgba is the promised normalization boundary: negative C clamps to 0
    // (gray), rather than feeding -C through and flipping the hue 180°.
    const negative = new Oklch(0.6, -0.1, 30, 1);
    const out = negative.toRgba();
    // Gray: channels equal (within rounding), no chromatic content.
    expect(Math.abs(out.red - out.green)).toBeLessThanOrEqual(1);
    expect(Math.abs(out.green - out.blue)).toBeLessThanOrEqual(1);
    // Matches the same lightness at C=0 exactly.
    const gray = new Oklch(0.6, 0, 0, 1).toRgba();
    expect([out.red, out.green, out.blue]).toEqual([gray.red, gray.green, gray.blue]);
  });

  it("clamps lightness outside [0,1] at toRgba", () => {
    expect(new Oklch(1.5, 0, 0, 1).toRgba()).toEqual(new ColorRgba(255, 255, 255));
    expect(new Oklch(-0.5, 0, 0, 1).toRgba()).toEqual(new ColorRgba(0, 0, 0));
  });
});

describe("Oklch constructor", () => {
  it("throws on non-finite l", () => {
    expect(() => new Oklch(NaN, 0, 0)).toThrow(RangeError);
  });
  it("throws on alpha out of [0,1]", () => {
    expect(() => new Oklch(0.5, 0.1, 30, -0.1)).toThrow(RangeError);
    expect(() => new Oklch(0.5, 0.1, 30, 1.1)).toThrow(RangeError);
  });
});

describe("Oklch.mix", () => {
  const from = (r: number, g: number, b: number) => Oklch.fromRgba(new ColorRgba(r, g, b));

  it("t = 0 is this color and t = 1 is the other, on every axis", () => {
    const a = from(200, 100, 50);
    const b = from(20, 60, 200);
    expect(a.mix(b, 0)).toEqual(a);
    expect(a.mix(b, 1)).toEqual(b);
  });

  it("lands on each endpoint's hue bit-for-bit, whatever the arc between them", () => {
    // Every axis, including hue, is endpoint-exact: a ramp's stops must be
    // repainted as authored, and hue is the one axis a naive
    // `from + delta * t` would round at t = 1.
    const hues = [0, 37.3, 179.9, 180.1, 265.7, 359.99];
    for (const fromH of hues) {
      for (const toH of hues) {
        const a = new Oklch(0.5, 0.1, fromH);
        const b = new Oklch(0.4, 0.2, toH);
        expect(a.mix(b, 0)).toEqual(a);
        expect(a.mix(b, 1)).toEqual(b);
      }
    }
  });

  it("interpolates lightness and chroma linearly", () => {
    const a = new Oklch(0.2, 0.1, 30);
    const b = new Oklch(0.8, 0.3, 30);
    const mid = a.mix(b, 0.5);
    expect(mid.l).toBeCloseTo(0.5, 10);
    expect(mid.c).toBeCloseTo(0.2, 10);
    expect(mid.h).toBeCloseTo(30, 10);
  });

  it("takes the shorter arc around the hue wheel, crossing 0°", () => {
    // 350° → 10° is 20° through 0°, not 340° through green.
    const a = new Oklch(0.5, 0.1, 350);
    const b = new Oklch(0.5, 0.1, 10);
    expect(a.mix(b, 0.5).h).toBeCloseTo(0, 10);
    expect(a.mix(b, 0.25).h).toBeCloseTo(355, 10);
    expect(b.mix(a, 0.25).h).toBeCloseTo(5, 10);
  });

  it("an achromatic endpoint adopts the other endpoint's hue", () => {
    // Gray's pinned hue is 0° (red). Mixing gray toward a blue must stay a
    // desaturated blue, never sweep from red through magenta.
    const gray = from(128, 128, 128);
    const blue = from(40, 80, 220);
    const quarter = gray.mix(blue, 0.25);
    expect(quarter.h).toBeCloseTo(blue.h, 10);
    expect(blue.mix(gray, 0.75).h).toBeCloseTo(blue.h, 10);
  });

  it("an achromatic result is a gray on the same terms as fromRgba's", () => {
    // t = 0 from a gray, or t = 1 toward one, must be THAT gray — hue 0
    // included — not a zero-chroma color wearing the other endpoint's hue.
    const gray = from(128, 128, 128);
    const blue = from(40, 80, 220);
    expect(gray.mix(blue, 0)).toEqual(gray);
    expect(blue.mix(gray, 1)).toEqual(gray);
  });

  it("refuses t outside [0, 1], NaN included", () => {
    // [LAW:no-silent-failure] interpolation, not extrapolation
    const a = from(200, 100, 50);
    const b = from(20, 60, 200);
    for (const t of [-0.5, 1.5, Number.NaN]) {
      expect(() => a.mix(b, t)).toThrow(/Oklch\.mix: t must be in \[0, 1\]/);
    }
  });

  it("mixAxes moves each axis its own share", () => {
    const gray = from(40, 40, 40);
    const red = from(220, 40, 60);
    const t = gray.mixAxes(red, { l: 0.2, c: 0.8, h: 0.3, alpha: 0 });
    expect(t.l).toBeCloseTo(gray.l + (red.l - gray.l) * 0.2, 12);
    expect(t.c).toBeCloseTo(gray.c + (red.c - gray.c) * 0.8, 12);
    // A gray has no hue of its own, so at ANY hue weight it takes red's —
    // not 30% of the way round from the 0° `fromRgba` pins a gray to.
    expect(t.h).toBeCloseTo(red.h, 10);
    expect(t.alpha).toBe(gray.alpha);
  });

  it("mixAxes weights the hue arc on its own, across 0°", () => {
    const a = new Oklch(0.6, 0.15, 350);
    const b = new Oklch(0.6, 0.15, 30);
    const t = a.mixAxes(b, { l: 0, c: 0, h: 0.25, alpha: 0 });
    expect(t.h).toBeCloseTo(0, 10);
    expect(t.c).toBeCloseTo(0.15, 12);
    expect(t.l).toBeCloseTo(0.6, 12);
  });

  it("mixAxes names the axis whose weight is outside [0, 1], missing, or NaN", () => {
    const a = from(200, 100, 50);
    const b = from(20, 60, 200);
    expect(() => a.mixAxes(b, { l: 0.5, c: 1.5, h: 0, alpha: 0 })).toThrow(
      /Oklch\.mixAxes: c weight must be in \[0, 1\]; got 1\.5/,
    );
    expect(() => a.mixAxes(b, { l: 0.5, c: 0.5, h: Number.NaN, alpha: 0 })).toThrow(
      /Oklch\.mixAxes: h weight/,
    );
    const noAlpha = { l: 0.5, c: 0.5, h: 0.5 } as unknown as OklchWeights;
    expect(() => a.mixAxes(b, noAlpha)).toThrow(/Oklch\.mixAxes: alpha weight .* got undefined/);
  });

  it("deltaE is OKLab distance: zero to itself, symmetric, a pure lightness gap is that gap", () => {
    const a = from(200, 100, 50);
    const b = from(20, 60, 200);
    expect(a.deltaE(a)).toBe(0);
    expect(a.deltaE(b)).toBeCloseTo(b.deltaE(a), 12);
    expect(new Oklch(0.3, 0, 0).deltaE(new Oklch(0.7, 0, 0))).toBeCloseTo(0.4, 12);
    // Same chroma, opposite hues: the chord through the axis, 2C.
    expect(new Oklch(0.5, 0.1, 30).deltaE(new Oklch(0.5, 0.1, 210))).toBeCloseTo(0.2, 12);
  });

  it("two achromatic endpoints stay achromatic", () => {
    const mid = from(30, 30, 30).mix(from(220, 220, 220), 0.5);
    expect(mid.c).toBeLessThan(1e-6);
    expect(mid.h).toBe(0);
  });
});

describe("a turned colour at a fixed luminance", () => {
  it.each([
    [new ColorRgba(0, 0, 255, 0.375), 0.01, 0.0722],
    [new ColorRgba(255, 255, 0), 720.125, 0.9278],
    [new ColorRgba(205, 75, 110), -43, 0.3],
    [new ColorRgba(75, 110, 205), 90, 0],
    [new ColorRgba(75, 110, 205), 90, 1],
  ] as const)("brackets the target within one sRGB rounding cell", (color, angle, luminance) => {
    const [dim, bright] = Oklch.bracketLuminance(color, luminance, angle);
    expect(relativeLuminance(dim)).toBeLessThanOrEqual(luminance + 1e-12);
    expect(relativeLuminance(bright)).toBeGreaterThanOrEqual(luminance - 1e-12);
    for (const channel of ["red", "green", "blue"] as const) {
      expect(Math.abs(dim[channel] - bright[channel])).toBeLessThanOrEqual(1);
    }
    expect(dim.alpha).toBe(color.alpha);
    expect(bright.alpha).toBe(color.alpha);
  });
});
