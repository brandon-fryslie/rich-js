/**
 * OKLCH color space — perceptually-uniform polar form of OKLab.
 *
 * Math from Björn Ottosson's OKLab specification:
 *   https://bottosson.github.io/posts/oklab/
 *
 * The full pipeline:
 *   sRGB (0..255 int)  ↔  sRGB linear (0..1 float)  ↔  OKLab  ↔  OKLCH polar
 * `fromRgba` walks left→right, `toRgba` walks right→left. The only lossy
 * step is the final 0..255 quantization; the float math itself is
 * reversible to within a few ULP.
 *
 * [LAW:one-type-per-behavior] OKLCH and sRGB are different *behaviors*:
 * sRGB is the wire format terminals consume (what ANSI escape codes
 * carry); OKLCH is the perceptual manipulation space (where equal
 * numerical deltas mean equal perceptual deltas, which is the property
 * "adjustment" requires). Two types, mutual conversion, no hybrid.
 *
 * [LAW:one-way-deps] This module imports `ColorRgba` from core/color and
 * nothing else from inside the project. Nothing in core/ depends back on
 * this file.
 */

import { ColorRgba, relativeLuminance } from "./color.js";
import { WeakMemo } from "./memo.js";

// ---------------------------------------------------------------------------
// ColorAdjustment — the "key signature" applied during adjustment.
// ---------------------------------------------------------------------------

/**
 * A perceptually-uniform color transform.
 *
 * [LAW:dataflow-not-control-flow] Identity is *data* (`IDENTITY`), not a
 * special case. Every adjustment runs the same code path — the values
 * decide whether the operation is a no-op or a 180° rotation.
 *
 * Lightness is parameterized as `L' = clamp01(L * scale + shift)` to make
 * "invert" expressible as `{scale: -1, shift: 1}` without a boolean knob.
 */
export interface ColorAdjustment {
  /** Hue offset in degrees; positive rotates toward warmer→cooler→back. */
  readonly hueShift: number;
  /** Multiplier on chroma. 0 = grayscale, 1 = identity, >1 = more saturated. */
  readonly chromaScale: number;
  /** Multiplier on lightness. 1 = identity, -1 = invert around the L axis. */
  readonly lightnessScale: number;
  /** Additive on lightness; applied *after* the scale. */
  readonly lightnessShift: number;
}

/** How far `Oklch.mixAxes` moves each axis toward its target, each in [0, 1]. */
export interface OklchWeights {
  readonly l: number;
  readonly c: number;
  readonly h: number;
  readonly alpha: number;
}

// The axes `mixAxes` checks, named once so a weights object's own keys — a
// missing one, or an extra field riding along — never decide what is checked.
const OKLCH_AXES = ["l", "c", "h", "alpha"] as const satisfies readonly (keyof OklchWeights)[];

export const IDENTITY: ColorAdjustment = Object.freeze({
  hueShift: 0,
  chromaScale: 1,
  lightnessScale: 1,
  lightnessShift: 0,
});

/**
 * Flip lightness around the midpoint (`L' = 1 - L`) with hue and chroma
 * untouched. Combined with the anchor logic in `adjustPalette`, this
 * converts a dark theme to its light "octave": semantic anchors
 * (error/success/warning) still lightness-invert — only their *hue* is
 * preserved — so errors stay red and dark-on-light becomes light-on-dark.
 */
export const INVERT_LIGHTNESS: ColorAdjustment = Object.freeze({
  hueShift: 0,
  chromaScale: 1,
  lightnessScale: -1,
  lightnessShift: 1,
});

/**
 * Whether a key is the no-op transform. Exported so that callers
 * (`adjustPalette`) can fast-path byte-exact identity without going
 * through the lossy sRGB↔OKLCH round-trip. [LAW:one-source-of-truth] —
 * the predicate lives once, here.
 */
export function isIdentityKey(k: ColorAdjustment): boolean {
  return (
    k.hueShift % 360 === 0 && // a whole turn (0, 360, -360, …) is a no-op
    k.chromaScale === 1 &&
    k.lightnessScale === 1 &&
    k.lightnessShift === 0
  );
}

// ---------------------------------------------------------------------------
// Pure conversion helpers.
// ---------------------------------------------------------------------------

export function srgbToLinear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(v: number): number {
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

// Small tolerance so float-fuzz at the gamut edge doesn't trigger needless
// chroma reduction on colors that are already representable.
const GAMUT_EPS = 1e-4;

// [LAW:one-source-of-truth] Below this chroma a color is achromatic and its
// hue is pinned to 0 so round-trips stay stable — the one threshold every
// chroma reader here shares.
const ACHROMATIC_EPS = 1e-7;

// The one spelling of that pin: every producer of an `Oklch` (`fromRgba`,
// `applyKey`, `mix`) passes its result's chroma and hue through here, so a
// gray from any of them carries the same hue. The constructor does not —
// it passes intermediates through by contract. [LAW:single-enforcer]
const hueOf = (c: number, h: number): number => (c < ACHROMATIC_EPS ? 0 : h);

// Endpoint-exact: `t = 0` returns `a` and `t = 1` returns `b` bit-for-bit,
// which `a + (b - a) * t` does not (the subtraction rounds). One shape for
// every axis `mix` interpolates. [LAW:one-source-of-truth]
const lerp = (a: number, b: number, t: number): number => a * (1 - t) + b * t;

// Hue into [0, 360). Exact on a hue already there (fmod is exact), and exact
// on `x - 360` for a representable x (the sum is x itself), which is what
// `mix` relies on. One spelling for every producer. [LAW:one-source-of-truth]
const wrapHue = (h: number): number => {
  const w = h % 360;
  return w < 0 ? w + 360 : w;
};

function inGamut(r: number, g: number, b: number): boolean {
  return (
    r >= -GAMUT_EPS && r <= 1 + GAMUT_EPS &&
    g >= -GAMUT_EPS && g <= 1 + GAMUT_EPS &&
    b >= -GAMUT_EPS && b <= 1 + GAMUT_EPS
  );
}

/** Polar (C, h°) → OKLab (a, b): the one spelling `deltaE` measures by and `toRgba` draws by. */
function labOf(c: number, h: number): readonly [number, number] {
  const hRad = h * (Math.PI / 180);
  return [c * Math.cos(hRad), c * Math.sin(hRad)];
}

// ---------------------------------------------------------------------------
// Oklch — the value type.
// ---------------------------------------------------------------------------

/**
 * Immutable OKLCH color. `l` ∈ [0, 1] (lightness), `c` ≥ 0 (chroma; typical
 * sRGB-representable colors top out near 0.32), `h` ∈ [0, 360) (hue
 * degrees), `alpha` ∈ [0, 1].
 *
 * [LAW:single-enforcer] Constructor is the only validation site, matching
 * the `ColorRgba` pattern. Out-of-range `alpha` throws. l/c/h must be
 * finite but are *not* clamped at construction — they're clamped during
 * `toRgba` instead, so transforms can pass through intermediate
 * representations (e.g. h = 720°, c = -0.1 mid-pipeline) before the final
 * sRGB-quantization step normalizes them.
 */
export class Oklch {
  constructor(
    readonly l: number,
    readonly c: number,
    readonly h: number,
    readonly alpha: number = 1,
  ) {
    if (!Number.isFinite(l)) throw new RangeError(`Oklch.l must be finite; got ${l}`);
    if (!Number.isFinite(c)) throw new RangeError(`Oklch.c must be finite; got ${c}`);
    if (!Number.isFinite(h)) throw new RangeError(`Oklch.h must be finite; got ${h}`);
    if (!Number.isFinite(alpha) || alpha < 0 || alpha > 1) {
      throw new RangeError(`Oklch.alpha must be a finite number in [0,1]; got ${alpha}`);
    }
    this.#lab = labOf(c, h);
  }

  /** The polar coordinates of an immutable sRGB colour, shared by every turn of that colour. */
  static fromRgba(color: ColorRgba): Oklch {
    return coordinates.get(color, Oklch.convert);
  }

  private static convert(color: ColorRgba): Oklch {
    const [r, g, b, a] = color.normalized;
    const lr = srgbToLinear(r);
    const lg = srgbToLinear(g);
    const lb = srgbToLinear(b);

    const lLong = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
    const mLong = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
    const sLong = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;

    const lCube = Math.cbrt(lLong);
    const mCube = Math.cbrt(mLong);
    const sCube = Math.cbrt(sLong);

    const L  = 0.2104542553 * lCube + 0.7936177850 * mCube - 0.0040720468 * sCube;
    const aLab = 1.9779984951 * lCube - 2.4285922050 * mCube + 0.4505937099 * sCube;
    const bLab = 0.0259040371 * lCube + 0.7827717662 * mCube - 0.8086757660 * sCube;

    const C = Math.sqrt(aLab * aLab + bLab * bLab);
    const H = wrapHue(Math.atan2(bLab, aLab) * (180 / Math.PI));

    return new Oklch(L, C, hueOf(C, H), a);
  }

  /**
   * Polar → OKLab → linear → sRGB (with chroma-bisection gamut clamping).
   *
   * [LAW:single-enforcer] All sRGB-gamut clamping for OKLCH happens here.
   * Callers don't see intermediate float channels; they get a valid
   * `ColorRgba` or a thrown error.
   */
  toRgba(): ColorRgba {
    return lineOf(this.c, this.h, this.alpha)(this.l);
  }

  /**
   * `new Oklch(l, c, h, alpha).toRgba()` for any lightness `l`: one hue and
   * chroma drawn at many lightnesses — a search for the lightness that gives
   * a luminance — with the hue's trigonometry worked out once for the line,
   * not once a color and again at every step of the gamut search.
   */
  static along(c: number, h: number, alpha: number = 1): (l: number) => ColorRgba {
    // The constructor's checks, so a line draws only what an `Oklch` could.
    new Oklch(0, c, h, alpha);
    const line = lineOf(c, h, alpha);
    return (l) => {
      if (!Number.isFinite(l)) throw new RangeError(`Oklch.l must be finite; got ${l}`);
      return line(l);
    };
  }

  /**
   * The two 8-bit sRGB colours on the input's chroma and shifted hue bracketing
   * a WCAG luminance, darker first. Both retain the input alpha.
   */
  static bracketLuminance(color: ColorRgba, luminance: number, hueShift = 0): readonly [ColorRgba, ColorRgba] {
    if (!Number.isFinite(luminance) || !Number.isFinite(hueShift)) throw new RangeError("luminance and hue shift must be finite");
    const from = Oklch.fromRgba(color);
    return new HueLine(from.c, from.h + hueShift, color.alpha).bracket(luminance);
  }

  /**
   * Apply a `ColorAdjustment`. Returns a new `Oklch`; pure.
   *
   * [LAW:dataflow-not-control-flow] Identity short-circuits to `this` —
   * same shape as `ColorRgba.compositeOver(bg)` returning `this` when
   * `alpha === 1`. Callers invoke unconditionally; the data decides.
   */
  applyKey(k: ColorAdjustment): Oklch {
    if (isIdentityKey(k)) return this;
    const newL = clamp01(this.l * k.lightnessScale + k.lightnessShift);
    const newC = Math.max(0, this.c * k.chromaScale);
    const newH = wrapHue(this.h + k.hueShift);
    return new Oklch(newL, newC, hueOf(newC, newH), this.alpha);
  }

  /**
   * The color `t` of the way from this one toward `toward`, in OKLCH.
   * `t = 0` is this color, `t = 1` is `toward`; pure.
   *
   * Lightness, chroma and alpha interpolate linearly. Hue takes the shorter
   * arc around the wheel, so blue → red passes through magenta rather than
   * sweeping across green. An achromatic endpoint has no hue of its own —
   * `fromRgba` pins it to 0, which is red — so it adopts the other
   * endpoint's hue (CSS Color 4's "powerless" rule): gray → red stays a red
   * that gains chroma, instead of rotating through the wheel from 0°.
   *
   * `t` must lie in [0, 1]: this is interpolation, not extrapolation, and a
   * `t` outside it (NaN included) is a RangeError, never a color off the
   * far end of the segment. [LAW:no-silent-failure]
   *
   * [LAW:one-source-of-truth] Achromatic means the same `ACHROMATIC_EPS`
   * that `fromRgba` and `applyKey` pin hue by, so a gray produced by either
   * is a gray here — and the result's hue goes through the same `hueOf`, so
   * a gray produced HERE (t = 0 from a gray, t = 1 toward one) is a gray
   * there too.
   */
  mix(toward: Oklch, t: number): Oklch {
    if (!(t >= 0 && t <= 1)) {
      throw new RangeError(`Oklch.mix: t must be in [0, 1]; got ${t}`);
    }
    return this.#interpolate(toward, t, t, t, t);
  }

  /**
   * `mix` with each axis moved its own share of the way: `weights.l` of the
   * lightness gap, `weights.c` of the chroma gap, and so on, each in [0, 1].
   * `mix(toward, t)` is `mixAxes` with every weight `t` — one interpolation,
   * so the shorter-arc hue and the powerless-endpoint rule are the same
   * whichever is called.
   *
   * It exists because perceptual axes are independent: a tint can take most of
   * a hue's colorfulness while keeping close to the lightness it started at,
   * which a single `t` cannot say — raising `t` for chroma drags lightness with
   * it. Every weight is required: an axis left out would need a default, and
   * "unchanged" (0) and "same as the others" are both plausible readings.
   *
   * A weak `h` beside a strong `c` shows the starting color's hue at high
   * chroma. The powerless rule covers only a truly achromatic start, so a
   * near-grey whose hue is noise (a theme surface at c ≈ 0.004) keeps that
   * noise in proportion. To land on the target's hue, pass `h: 1`.
   */
  mixAxes(toward: Oklch, weights: OklchWeights): Oklch {
    for (const axis of OKLCH_AXES) {
      const w = weights[axis];
      if (!(w >= 0 && w <= 1)) {
        throw new RangeError(
          `Oklch.mixAxes: ${axis} weight must be in [0, 1]; got ${w}`,
        );
      }
    }
    return this.#interpolate(
      toward,
      weights.l,
      weights.c,
      weights.h,
      weights.alpha,
    );
  }

  // The one interpolation both entry points share; each has already checked
  // its own weights, so this is the arithmetic alone.
  #interpolate(
    toward: Oklch,
    wl: number,
    wc: number,
    wh: number,
    walpha: number,
  ): Oklch {
    const thisHasHue = this.c >= ACHROMATIC_EPS;
    const towardHasHue = toward.c >= ACHROMATIC_EPS;
    const fromH = wrapHue(thisHasHue ? this.h : towardHasHue ? toward.h : 0);
    const toH = wrapHue(towardHasHue ? toward.h : fromH);
    // Shorter arc: endpoints more than half a turn apart lerp across 0°, the
    // larger one taken a turn down. `x - 360` for x ≥ 180 is exact
    // (Sterbenz), so the endpoints survive the shift and the wrap bit-for-bit
    // — an addition of 360 would not.
    const arc = toH - fromH;
    const fromU = arc < -180 ? fromH - 360 : fromH;
    const toU = arc > 180 ? toH - 360 : toH;
    const c = lerp(this.c, toward.c, wc);
    return new Oklch(
      lerp(this.l, toward.l, wl),
      c,
      hueOf(c, wrapHue(lerp(fromU, toU, wh))),
      lerp(this.alpha, toward.alpha, walpha),
    );
  }

  /**
   * ΔE_OK — the Euclidean distance between this color and `other` in OKLab
   * (CSS Color 4's `deltaEOK`), where ~0.02 is the smallest difference the eye
   * resolves. Alpha is not a coordinate of the space and does not count.
   * Symmetric and pure.
   */
  deltaE(other: Oklch): number {
    const [a, b] = this.#lab;
    const [otherA, otherB] = other.#lab;
    return Math.hypot(this.l - other.l, a - otherA, b - otherB);
  }

  /**
   * This color's OKLab a and b, kept with it: a color matched against a
   * palette is measured against every entry, and each entry against every
   * color it is matched with, so the trigonometry is paid once a color
   * rather than once a comparison.
   */
  readonly #lab: readonly [number, number];
}

const coordinates = new WeakMemo<Oklch, ColorRgba>();

const LAB_TO_LMS = [
  [0.3963377774, 0.2158037573],
  [-0.1055613458, -0.0638541728],
  [-0.0894841775, -1.2914855480],
] as const;

const LMS_TO_RGB = [
  [4.0767416621, -3.3077115913, 0.2309699292],
  [-1.2684380046, 2.6097574011, -0.3413193965],
  [-0.0041960863, -0.7034186147, 1.7076147010],
] as const;

/**
 * Linear-sRGB coordinates for an explicit (l, C) on the hue whose cosine and
 * sine are `cos` and `sin`; `C * cos` and `C * sin` are OKLab's a and b as
 * `labOf` spells them. Pure; `Oklch.along` passes already-normalized values
 * so this never sees out-of-range inputs.
 */
function linearRgb(l: number, C: number, cos: number, sin: number): { r: number; g: number; b: number } {
  const aLab = C * cos;
  const bLab = C * sin;

  const lCube = l + LAB_TO_LMS[0][0] * aLab + LAB_TO_LMS[0][1] * bLab;
  const mCube = l + LAB_TO_LMS[1][0] * aLab + LAB_TO_LMS[1][1] * bLab;
  const sCube = l + LAB_TO_LMS[2][0] * aLab + LAB_TO_LMS[2][1] * bLab;

  const lLong = lCube * lCube * lCube;
  const mLong = mCube * mCube * mCube;
  const sLong = sCube * sCube * sCube;

  return {
    r: LMS_TO_RGB[0][0] * lLong + LMS_TO_RGB[0][1] * mLong + LMS_TO_RGB[0][2] * sLong,
    g: LMS_TO_RGB[1][0] * lLong + LMS_TO_RGB[1][1] * mLong + LMS_TO_RGB[1][2] * sLong,
    b: LMS_TO_RGB[2][0] * lLong + LMS_TO_RGB[2][1] * mLong + LMS_TO_RGB[2][2] * sLong,
  };
}

/**
 * Largest chroma ≤ `c` whose (l, h) projection lies in sRGB.
 * Standard chroma-reduction-by-bisection: 24 iterations gives ~1e-7
 * precision, more than enough since the next step quantizes to 1/255.
 */
function inGamutChroma(l: number, c: number, cos: number, sin: number): number {
  const direct = linearRgb(l, c, cos, sin);
  if (inGamut(direct.r, direct.g, direct.b)) return c;
  let lo = 0;
  let hi = c;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    const probe = linearRgb(l, mid, cos, sin);
    if (inGamut(probe.r, probe.g, probe.b)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** `Oklch.along` for values an `Oklch` already holds, so already checked. */
function lineOf(c: number, h: number, alpha: number): (l: number) => ColorRgba {
  const hRad = h * (Math.PI / 180);
  const cos = Math.cos(hRad);
  const sin = Math.sin(hRad);
  return (lightness) => {
    // The normalization boundary the constructor promises: clamp L into [0,1]
    // and C to non-negative here, so out-of-range intermediates (e.g. c = -0.1
    // from a mid-pipeline transform) canonicalize to a valid color rather than
    // flipping hue through a negative chroma. H needs no wrap — the cos/sin in
    // the conversion are periodic. [LAW:single-enforcer]
    const l = clamp01(lightness);
    const { r, g, b } = linearRgb(l, inGamutChroma(l, Math.max(0, c), cos, sin), cos, sin);
    const sR = Math.round(clamp01(linearToSrgb(r)) * 255);
    const sG = Math.round(clamp01(linearToSrgb(g)) * 255);
    const sB = Math.round(clamp01(linearToSrgb(b)) * 255);
    return new ColorRgba(sR, sG, sB, alpha);
  };
}

/**
 * Coefficients of one linear-sRGB channel at a fixed hue. Expanding the
 * three cubed LMS coordinates gives L³ + a L² C + b L C² + d C³.
 */
class HueChannel {
  readonly a: number;
  readonly b: number;
  readonly d: number;
  readonly extrema: readonly number[];

  constructor(r: number, g: number, b: number, u: number, v: number, w: number) {
    this.a = 3 * (r * u + g * v + b * w);
    this.b = 3 * (r * u * u + g * v * v + b * w * w);
    this.d = r * (u * u * u) + g * (v * v * v) + b * (w * w * w);
    // Stationary points as C/L ratios, so they apply at every lightness.
    const disc = this.b ** 2 - 3 * this.a * this.d;
    const q = -this.b - Math.sign(this.b || 1) * Math.sqrt(disc);
    this.extrema = [q / (3 * this.d), this.a / q].filter((t) => Number.isFinite(t) && t > 0).sort((a, b) => a - b);
  }

  at(l: number, c: number): number {
    return l * l * l + c * (this.a * l * l + c * (this.b * l + c * this.d));
  }

  dl(l: number, c: number): number {
    return 3 * l * l + 2 * this.a * l * c + this.b * c * c;
  }

  dc(l: number, c: number): number {
    return this.a * l * l + c * (2 * this.b * l + 3 * this.d * c);
  }

  /** Last chroma tick on the starting side of a face on this monotone piece. */
  edge(l: number, chroma: number, left: number, right: number, x: number, limit: number, exits: boolean): number {
    const span = right - left;
    const fraction = crossing(this.d * span ** 3, (this.b * l + 3 * this.d * left) * span ** 2, this.dc(l, left) * span, x - limit);
    const tick = Math.floor((left + span * fraction) / chroma * RESOLUTION);
    // The faces themselves belong to the gamut, including at a re-entry.
    const before = (at: number): boolean => {
      const v = this.at(l, chroma * (at / RESOLUTION));
      return (limit < 0 ? v >= limit : v <= limit) === exits;
    };
    if (!before(tick)) return tick - 1;
    return tick < RESOLUTION && before(tick + 1) ? tick + 1 : tick;
  }
}

/** A root in [0, 1] of a cubic whose endpoint signs differ. */
function crossing(a: number, b: number, c: number, d: number): number {
  // A nearly quadratic cubic loses precision in the translation by b/(3a).
  // In this case the quadratic root is already a good Newton estimate.
  if (d === 0) return 0;
  if (a + b + c + d === 0) return 1;
  let x: number;
  if (Math.abs(a) < 1e-5 * Math.max(Math.abs(b), Math.abs(c))) {
    const discriminant = Math.sqrt(Math.max(0, c * c - 4 * b * d));
    const q = -0.5 * (c + (c >= 0 ? discriminant : -discriminant));
    const first = d / q;
    x = first >= 0 && first <= 1 ? first : q / b;
  } else {
    const offset = b / (3 * a);
    const p = c / (3 * a) - offset * offset;
    const q = (offset * (c / a - 2 * offset * offset) - d / a) / 2;
    const discriminant = q * q + p * p * p;
    if (discriminant >= 0) {
      const u = Math.cbrt(q + (q >= 0 ? 1 : -1) * Math.sqrt(discriminant));
      x = (u === 0 ? 0 : u - p / u) - offset;
    } else {
      const radius = Math.sqrt(-p);
      const angle = Math.acos(Math.max(-1, Math.min(1, q / radius ** 3))) / 3;
      const root = (phase: number): number => 2 * radius * Math.cos(angle + phase) - offset;
      x = root(2 * Math.PI / 3);
      if (x < 0 || x > 1) x = root(-2 * Math.PI / 3);
      if (x < 0 || x > 1) x = root(0);
    }
  }
  const slope = (3 * a * x + 2 * b) * x + c;
  return clamp01(slope === 0 ? x : x - (((a * x + b) * x + c) * x + d) / slope);
}

const RGB_EDGES: readonly number[] = Array.from({ length: 255 }, (_, i) => srgbToLinear((i + 0.5) / 255));
// One table bin is narrower than the darkest sRGB byte. The bin's lower
// endpoint gives the answer or its predecessor; one exact edge decides.
const BYTE_BINS = 4096;
const BYTE_AT_BIN = Object.freeze(Array.from({ length: BYTE_BINS + 1 }, (_, i) => Math.round(255 * linearToSrgb(i / BYTE_BINS))));
function byteOf(linear: number): number {
  const v = clamp01(linear);
  const byte = BYTE_AT_BIN[Math.floor(v * BYTE_BINS)]!;
  const edge = RGB_EDGES[byte];
  if (edge === undefined) return byte;
  if (Math.abs(v - edge) < 1e-14) return Math.round(255 * linearToSrgb(v));
  return v < edge ? byte : byte + 1;
}

// The representable lightness and chroma fractions of the original 24-bit conversions.
const RESOLUTION = 2 ** 24;
const LUMINANCE_WEIGHTS = [0.2126, 0.7152, 0.0722] as const;

// The first point of a dyadic grid inside [lo, hi] in subdivision order.
function coarsestTick(lo: number, hi: number): number {
  if (lo === hi) return lo;
  const bit = 2 ** (31 - Math.clz32(lo ^ hi));
  const pivot = hi & -bit;
  return lo % (2 * bit) === 0 ? lo : pivot;
}

class HueLine {
  readonly channels: readonly HueChannel[];
  readonly firstExtremum: number;

  constructor(readonly c: number, h: number, readonly alpha: number) {
    const [a, b] = labOf(1, h);
    const shifts = LAB_TO_LMS.map(([x, y]) => x * a + y * b);
    this.channels = LMS_TO_RGB.map(([r, g, b]) => new HueChannel(r, g, b, shifts[0]!, shifts[1]!, shifts[2]!));
    this.firstExtremum = Math.min(...this.channels.map((channel) => channel.extrema[0] ?? Infinity));
  }

  private gamut(l: number): { c: number; face?: HueChannel } {
    if (this.channels.every((channel) => {
      const x = channel.at(l, this.c);
      return x >= -GAMUT_EPS && x <= 1 + GAMUT_EPS;
    })) return { c: this.c };

    // Before any channel turns back the first face reached is the only
    // possible exit. No interval construction is needed for these hues.
    if (this.c <= l * this.firstExtremum) {
      let last = RESOLUTION;
      let face: HueChannel | undefined;
      for (const channel of this.channels) {
        const x = channel.at(l, this.c);
        if (x >= -GAMUT_EPS && x <= 1 + GAMUT_EPS) continue;
        const limit = x < 0 ? -GAMUT_EPS : 1 + GAMUT_EPS;
        const tick = channel.edge(l, this.c, 0, this.c, l ** 3, limit, true);
        if (tick <= last) {
          last = tick;
          face = channel;
        }
      }
      return { c: this.c * (last / RESOLUTION), face };
    }
    // A ray can leave and re-enter the cube near blue. Intersect each
    // monotone piece of the channel cubic with both faces it crosses.
    const edges: { tick: number; face: HueChannel; exits: boolean }[] = [];
    for (const face of this.channels) {
      const extrema = face.extrema.map((t) => t * l).filter((c) => c > 0 && c < this.c);
      let left = 0;
      let x = l ** 3;
      for (const right of [...extrema, this.c]) {
        const y = face.at(l, right);
        for (const limit of [-GAMUT_EPS, 1 + GAMUT_EPS]) {
          if ((x < limit) === (y < limit)) continue;
          const exits = limit < 0 ? y < limit : y > limit;
          edges.push({ tick: face.edge(l, this.c, left, right, x, limit, exits), face, exits });
        }
        left = right;
        x = y;
      }
    }
    edges.sort((a, b) => a.tick - b.tick);
    const runs: { first: number; last: number; face: HueChannel }[] = [];
    let outside = 0;
    let first = 0;
    for (const edge of edges) {
      if (edge.exits) {
        if (outside++ === 0 && first <= edge.tick) runs.push({ first, last: edge.tick, face: edge.face });
      } else if (--outside === 0) first = edge.tick + 1;
    }
    // On disconnected rays the original dyadic samples can reach either
    // interval. The coarsest tick between the first gap and last exit
    // determines which intervals were reachable.
    let lower = 0, upper = runs.length - 1;
    while (lower < upper) {
      const tick = coarsestTick(runs[lower]!.last + 1, runs[upper]!.last);
      const index = runs.findIndex((run) => run.last >= tick);
      if (tick >= runs[index]!.first) lower = index;
      else upper = index - 1;
    }
    const hit = runs[lower]!;
    return { c: this.c * (hit.last / RESOLUTION), face: hit.face };
  }

  /** Value and tangent where the line meets this lightness in the sRGB cube. */
  sample(l: number) {
    const { c, face } = this.gamut(l);
    const dc = face === undefined ? 0 : -face.dl(l, c) / face.dc(l, c);
    const values = this.channels.map((channel) => channel.at(l, c));
    const slopes = this.channels.map((channel) => channel === face ? 0 : channel.dl(l, c) + dc * channel.dc(l, c));
    return { values, slopes };
  }

  private estimate(target: number): number {
    // Invert continuous luminance using the tangent on the active gamut face.
    // This locates the relevant sRGB rounding cells, including on a clipped hue.
    let l = Math.cbrt(clamp01(target));
    for (let i = 0; i < 5; i++) {
      const { values, slopes } = this.sample(l);
      let luminance = 0;
      let slope = 0;
      for (let j = 0; j < 3; j++) {
        const v = values[j]!;
        luminance += LUMINANCE_WEIGHTS[j]! * clamp01(v);
        if (v >= 0 && v <= 1) slope += LUMINANCE_WEIGHTS[j]! * slopes[j]!;
      }
      if (Math.abs(target - luminance) < 1e-8 || !Number.isFinite(slope) || slope <= 0) break;
      l = clamp01(l + (target - luminance) / slope);
    }

    return l;
  }

  /** Every colour that can cross target has its lightness inside this range. */
  private window(target: number): readonly [number, number] {
    // Linear sRGB rounding changes one channel by at most half a byte at
    // white (the steepest point of the transfer function), plus gamut slack.
    const error = 1 - RGB_EDGES[254]! + GAMUT_EPS;
    let below = -error, above = error;
    for (const [power, name] of (["a", "b", "d"] as const).entries()) {
      const coefficient = this.channels.reduce((sum, channel, j) => sum + LUMINANCE_WEIGHTS[j]! * channel[name], 0);
      const term = coefficient * this.c ** (power + 1);
      below += Math.min(0, term);
      above += Math.max(0, term);
    }
    return [Math.cbrt(clamp01(target - above)), Math.cbrt(clamp01(target - below))];
  }

  /** A full-chroma interval on which all three channels increase. */
  private increasing(lo: number, hi: number): boolean {
    return this.channels.every((channel) => {
      // The derivative in L is a convex quadratic, with its minimum here.
      const minimum = Math.max(lo, Math.min(hi, -channel.a * this.c / 3));
      return channel.dl(minimum, this.c) >= 0 &&
        channel.at(lo, this.c) >= -GAMUT_EPS && channel.at(hi, this.c) <= 1 + GAMUT_EPS;
    });
  }

  private colorAt(tick: number): ColorRgba {
    const l = tick / RESOLUTION;
    const { c } = this.gamut(l);
    const rgb = this.channels.map((channel) => byteOf(channel.at(l, c)));
    return new ColorRgba(rgb[0]!, rgb[1]!, rgb[2]!, this.alpha);
  }

  /** Within an increasing, unclipped interval each channel is one cubic in L.
   * Bisect the rounded bytes directly. Consecutive RGB values prove that
   * further lightness bits cannot change either colour of the bracket. */
  private fullChromaBracket(target: number, low: number, high: number): readonly [ColorRgba, ColorRgba] {
    const [r, g, b] = this.channels;
    const colorAt = (tick: number): ColorRgba => {
      const l = tick / RESOLUTION;
      return new ColorRgba(byteOf(r!.at(l, this.c)), byteOf(g!.at(l, this.c)), byteOf(b!.at(l, this.c)), this.alpha);
    };
    let dim = colorAt(low);
    let bright = colorAt(high);
    if (relativeLuminance(dim) >= target) return low === 0 ? [dim, this.colorAt(1)] : [this.colorAt(low - 1), dim];
    if (relativeLuminance(bright) < target) return high === RESOLUTION ? [this.colorAt(high - 1), bright] : [bright, this.colorAt(high + 1)];
    while (high - low > 1 && bright.red - dim.red + bright.green - dim.green + bright.blue - dim.blue > 1) {
      const tick = (low + high) >>> 1;
      const color = colorAt(tick);
      if (relativeLuminance(color) < target) {
        low = tick;
        dim = color;
      } else {
        high = tick;
        bright = color;
      }
    }
    return [dim, bright];
  }

  bracket(target: number): readonly [ColorRgba, ColorRgba] {
    const [start, end] = this.window(target);
    const low = Math.floor(start * RESOLUTION), high = Math.ceil(end * RESOLUTION);
    if (this.increasing(low / RESOLUTION, high / RESOLUTION)) return this.fullChromaBracket(target, low, high);
    const estimate = Math.round(this.estimate(target) * RESOLUTION);
    let left = 0, right = RESOLUTION;
    for (;;) {
      const crossing = this.byteCrossing(target, estimate, left, right);
      if (left + 1 === right) return crossing.pair;

      // A clipping face can slope down in one channel. Its rounded luminance
      // can cross the target several times (saturated yellow is one example).
      // A candidate crossing is reachable exactly when its dyadic ancestors
      // are dim on the left and bright on the right. Their positions follow
      // directly from the candidate's bits; only a contradictory witness
      // requires another inverse, in the subtree that witness selects.
      const lastDim = crossing.tick - 1;
      let corrected = false;
      for (let stride = (right - left) / 2; stride >= 1; stride /= 2) {
        const tick = (lastDim & -(2 * stride)) + stride;
        if (tick <= left || tick >= right) continue;
        if (crossing.brackets && (tick === lastDim || tick === crossing.tick)) continue;
        const l = tick / RESOLUTION;
        const dim = l < start || (l <= end && relativeLuminance(this.colorAt(tick)) < target);
        if (dim === (tick <= lastDim)) continue;
        left = dim ? tick : tick - stride;
        right = dim ? tick + stride : tick;
        corrected = true;
        break;
      }
      if (!corrected) return crossing.pair;
    }
  }

  private byteCrossing(target: number, estimate: number, left: number, right: number) {
    // In 8-bit RGB the crossing is a channel's half-byte boundary. Advance
    // to the next such boundary along the tangent until the ticks are adjacent.
    let low = left;
    let high = right;
    let dim: ColorRgba | undefined;
    let bright: ColorRgba | undefined;
    let tick = Math.max(left, Math.min(right, estimate));
    for (let probe = 0; probe < 12; probe++) {
      const { values, slopes } = this.sample(tick / RESOLUTION);
      const bytes = values.map(byteOf);
      const color = new ColorRgba(bytes[0]!, bytes[1]!, bytes[2]!, this.alpha);
      const up = tick === 0 || (tick < RESOLUTION && relativeLuminance(color) < target);
      if (up) { low = tick; dim = color; }
      else { high = tick; bright = color; }
      if (high - low <= 1) {
        return { tick: high, brackets: true, pair: [dim ?? this.colorAt(low), bright ?? this.colorAt(high)] as const };
      }
      let distance = Infinity;
      for (let j = 0; j < 3; j++) {
        const rate = up ? slopes[j]! : -slopes[j]!;
        if (!Number.isFinite(rate) || rate === 0) continue;
        const edge = RGB_EDGES[bytes[j]! - (rate < 0 ? 1 : 0)];
        if (edge !== undefined) distance = Math.min(distance, (edge - values[j]!) / rate);
      }
      const ticks = Math.max(1, Math.ceil(distance * RESOLUTION));
      tick = up ? Math.min(high - 1, tick + ticks) : Math.max(low + 1, tick - ticks);
    }
    // A tangent grazing a channel boundary can make little progress. Offer
    // the adjacent ticks at its estimate to the same dyadic witness check.
    // Each contradiction consumes at least one of the 24 lightness bits.
    const next = Math.max(low + 1, Math.min(high, tick));
    return { tick: next, brackets: false, pair: [this.colorAt(next - 1), this.colorAt(next)] as const };
  }
}
