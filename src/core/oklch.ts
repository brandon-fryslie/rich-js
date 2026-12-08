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

import { ColorRgba, CHANNEL_LUMINANCE, linearLuminance } from "./color.js";
import { Memo, WeakMemo } from "./memo.js";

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
  }

  /** The polar coordinates of an immutable sRGB colour, shared by every turn of that colour. */
  static fromRgba(color: ColorRgba): Oklch {
    // Equal RGB bytes have equal coordinates even when successive animation
    // samples created different objects. Continuous alpha keeps its exact value.
    return coordinates.get(color, Oklch.coordinatesOf);
  }

  private static coordinatesOf(color: ColorRgba): Oklch {
    return color.alpha === 1
      ? opaqueCoordinates.get(ColorRgba.rgb24(color), () => Oklch.convert(color))
      : Oklch.convert(color);
  }

  private static convert(color: ColorRgba): Oklch {
    const lr = CHANNEL_LUMINANCE[color.red]!;
    const lg = CHANNEL_LUMINANCE[color.green]!;
    const lb = CHANNEL_LUMINANCE[color.blue]!;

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

    return new Oklch(L, C, hueOf(C, H), color.alpha);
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

  /** Rotate hue at the source lightness, project onto the requested luminance
   * plane and contract towards grey where a channel falls outside sRGB.
   * Return the nearest byte colours on either side of that luminance. */
  static bracketLuminance(color: ColorRgba, luminance: number, hueShift = 0): readonly [ColorRgba, ColorRgba] {
    if (!Number.isFinite(luminance) || !Number.isFinite(hueShift)) throw new RangeError("luminance and hue shift must be finite");
    // The bracket consumes coordinates by value. An opaque sample with the
    // same bytes can use them without registering another transient object.
    const from = color.alpha === 1 ? Oklch.coordinatesOf(color) : Oklch.fromRgba(color);
    const [cos, sin] = labOf(1, from.h + hueShift);
    const raw = linearRgb(from.l, from.c, cos, sin);
    const y = clamp01(luminance);
    const rawY = linearLuminance(raw.r, raw.g, raw.b);
    // Uniform linear-RGB scaling preserves OKLab hue (its coordinates all
    // scale by the cube root). Near a cube face, contract towards neutral.
    const gain = rawY > 0 ? y / rawY : 0;
    const r = (raw.r - rawY) * gain, g = (raw.g - rawY) * gain, b = (raw.b - rawY) * gain;
    const low = Math.min(r, g, b), high = Math.max(r, g, b);
    const scale = Math.min(1, low < -y ? -y / low : 1, high > 1 - y ? (1 - y) / high : 1);
    const red = byteOf(y + scale * r), green = byteOf(y + scale * g), blue = byteOf(y + scale * b);
    // The enclosing byte cube has eight corners. Rank their measured
    // luminances before allocating the two colours the caller can use.
    const neighbour = (byte: number, linear: number): number =>
      linear >= CHANNEL_LUMINANCE[byte]! ? Math.min(255, byte + 1) : Math.max(0, byte - 1);
    const rr = neighbour(red, y + scale * r), gg = neighbour(green, y + scale * g), bb = neighbour(blue, y + scale * b);
    let dim = 0, bright = 0;
    let lower = -Infinity, upper = Infinity;
    for (let i = 0; i < 8; i++) {
      const light = linearLuminance(CHANNEL_LUMINANCE[i & 1 ? rr : red]!, CHANNEL_LUMINANCE[i & 2 ? gg : green]!, CHANNEL_LUMINANCE[i & 4 ? bb : blue]!);
      if (light <= y && light > lower) { lower = light; dim = i; }
      if (light >= y && light < upper) { upper = light; bright = i; }
    }
    const corner = (i: number) => new ColorRgba(i & 1 ? rr : red, i & 2 ? gg : green, i & 4 ? bb : blue, color.alpha);
    return [corner(dim), corner(bright)];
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
    const [a, b] = measuredLab.get(this, cartesianOf);
    const [otherA, otherB] = measuredLab.get(other, cartesianOf);
    return Math.hypot(this.l - other.l, a - otherA, b - otherB);
  }
}

// Palette matching compares one color with many entries. A light sampled
// directly into RGB never asks for this coordinate pair.
const cartesianOf = ({ c, h }: Oklch) => labOf(c, h);
const measuredLab = new WeakMemo<readonly [number, number], Oklch>();
const opaqueCoordinates = new Memo<Oklch, number>();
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
 * `labOf` spells them. The caller supplies the normalized hue.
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
 * The linear RGB at the largest chroma ≤ `c` inside sRGB.
 * Standard chroma-reduction-by-bisection: 24 iterations gives ~1e-7
 * precision, more than enough since the next step quantizes to 1/255.
 */
function gamutRgb(l: number, c: number, cos: number, sin: number): ReturnType<typeof linearRgb> {
  const direct = linearRgb(l, c, cos, sin);
  if (inGamut(direct.r, direct.g, direct.b)) return direct;
  let lo = 0;
  let hi = c;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    const probe = linearRgb(l, mid, cos, sin);
    if (inGamut(probe.r, probe.g, probe.b)) lo = mid;
    else hi = mid;
  }
  return linearRgb(l, lo, cos, sin);
}

/** Conversion along one hue at the requested lightness. */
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
    const { r, g, b } = gamutRgb(l, Math.max(0, c), cos, sin);
    return new ColorRgba(byteOf(r), byteOf(g), byteOf(b), alpha);
  };
}

/** Opaque sRGB candidates at the origin's hue and chroma, nearest step
 * first and lighter first on a tie. Share gamut conversion across the walk. */
export function* lightnessRay(origin: Oklch, step: number): Iterable<ColorRgba> {
  if (!Number.isFinite(step) || step <= 0) throw new RangeError("lightness step must be positive and finite");
  const rgba = lineOf(origin.c, origin.h, 1);
  for (let k = 1; k * step <= 1; k++) {
    const lighter = origin.l + k * step, darker = origin.l - k * step;
    if (lighter >= 0 && lighter <= 1) yield rgba(lighter);
    if (darker >= 0 && darker <= 1) yield rgba(darker);
  }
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
