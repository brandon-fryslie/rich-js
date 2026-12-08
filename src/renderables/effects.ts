/**
 * The effect catalogue: shimmer, pulse, sparkle, wheel, tide, ember and
 * dapple, which loop for as long as they are drawn, fade-in and dissolve-out, which run once and are
 * done, a blink and a bold pulse, which move an attribute on a step sequence, and a
 * gradient, which lays a color ramp across an element and may move it. Each is an `Effect` for `Effected` (`./effect.ts`); the defaults
 * in `EFFECT_CURVES` are the ones signed off by eye in the effects-feel demo
 * (`npm run effects-feel`), at 30 fps and at one frame a second, and
 * `EFFECT_CATALOGUE` makes every one of them at those, by name, one way.
 *
 * Each effect is something a first-time observer already knows from life —
 * a slow glow, sunlight moving on water, the colors of daylight, fireflies,
 * moonlit waves on a shore, a hearth's coals, sunlight through leaves, ink
 * blooming in water, mist lifting — because a motion the eye recognises
 * reads as calm and alive, where a motion it has to learn reads as a widget.
 * One effect here is not ambience but a signal, and keeps none of this on
 * purpose: `steppedInk` steps its ink through colors on a step sequence, the news
 * that something is at its limit, and jumps from slot to slot where the
 * loops hold still. Nor is `gradient` a light: it paints an ink rather than
 * lighting it, so it may darken one, and a ramp scrolled across it jumps
 * where the ramp wraps unless its ends are one color. Of the list below it
 * keeps the words. What makes the loops' motions familiar is what every
 * curve of theirs keeps:
 *
 * - Nothing jumps. Every curve is continuous in time, built from smooth
 *   noise (`core/noise.ts`) and smooth waveforms, so at one frame a second a cell
 *   moves a little and at thirty it glides.
 * - Nothing repeats exactly. Rhythms are perturbed by slow noise, and each
 *   breath, firefly's flash and pass of light is an event of its own, with
 *   its own strength and moment, the way no breath or gust is the last one
 *   again. A weaker event is a shorter one, so its strength costs nothing
 *   in smoothness.
 * - Neighbours move together. Variation is spatially coherent — patches,
 *   filaments, fronts — never per-cell static.
 * - Light only ever lights, and never takes the words away. Ink and the
 *   fill under it both move toward the light and never darken, each by its
 *   own share: the share a color can take while every cell it is drawn in
 *   still reads at its resting contrast or WCAG AA, whichever is lower. A
 *   cell with contrast to spare glows brightly; one with none barely moves.
 * - Elements are apart. Each sits at its own `z` in the noise, so two
 *   elements under one effect do not move in lockstep.
 *
 * Color moves are in OKLCH, where equal steps look equal. A curve's `ease`
 * maps its intensity in [0, 1] — how strongly the effect acts on a cell at a
 * moment — onto its swing, for the loops and the transitions alike.
 *
 * [LAW:no-ambient-temporal-coupling] No curve reads a clock; `t` is the
 * effect's argument, so the frame owner decides when to sample.
 *
 * Every import below names something the package exports, but for `noise`
 * and `Memo`, which the docs' effects playground page supplies itself: each of its
 * cards runs this file's own declarations as the program a visitor edits
 * (`examples/effects-playground/programs.ts`), on the published library.
 */

import { Animation, type Reads } from "../core/animation.js";
import { ColorDepth, ColorRgba, ColorSpec, contrastRatio, relativeLuminance, type TerminalColors } from "../core/color.js";
import { EASES, WrapMode, stepSequence, type StepSequence, type Timing } from "../core/easing.js";
import { NOISE_PERIOD, fbm, hash, noise, smoothstep } from "../core/noise.js";
import { Memo, WeakMemo } from "../core/memo.js";
import { Oklch } from "../core/oklch.js";
import { Style } from "../core/style.js";
import { ensureContrast } from "../themes/colorMath.js";
import type { ColorRamp } from "../themes/ramp.js";
import { Effected, type CellAttributes, type CellColors, type Drawn, type Effect, type EffectCell, type EffectFrame, type ListedCell, type Pair, type Placed } from "./effect.js";

/**
 * What a loop does to one color at strength `w` in [0, 1]: at 0, nothing. A
 * pure function of the two: what it answers is remembered (`touchedAt`), so
 * it is asked once for each color and strength.
 */
export type ColorModifier = (color: ColorRgba, w: number) => ColorRgba;

/**
 * How strongly a loop acts at a moment `t` on each cell of a frame drawing
 * what `Drawn` says, in [0, 1]; `onColors` holds a field outside it to it.
 * Staged as `Effect` is: what holds for the whole moment is worked out once,
 * then every cell is asked.
 */
export type Field = (t: number, drawn: Drawn) => (cell: EffectCell) => number;

/** A looping effect: what it does to a color, and where and when, how strongly. */
export interface Loop {
  readonly touch: ColorModifier;
  readonly field: Field;
}

/** The contrast no touch takes a cell below, unless it rested below it: WCAG AA for body text. */
const LEGIBLE = 4.5;

/**
 * The strengths a cell is drawn at: a field is snapped to one of these, and
 * a share is checked at every one, so every strength drawn was checked. A
 * 256-color cube color changes in jumps between strengths, and no check of
 * a continuous strength between two of them could see every jump. Snapping
 * adds up to one level to a frame's move, so a loop's drawn step is bounded
 * by its unsnapped step plus one level: at 96 a level is under 0.008 dE_OK
 * at full swing, the room `EFFECT_CURVES`' periods leave under a loop's bar.
 */
const LEVELS = 96;
const STRENGTHS: readonly number[] = Array.from({ length: LEVELS }, (_, i) => (i + 1) / LEVELS);

/**
 * The strength a field's value is drawn at: the nearest of `LEVELS`, or 0.
 * Exported so a test that watches many frames keys what it computes by the
 * level `drawnColor` draws at, not by a field value that is nearly never
 * the same twice.
 */
export const strengthOf = (field: number): number => Math.round(clamp01(field) * LEVELS) / LEVELS;

/**
 * `color` as a loop draws it where its field reads `field` and the color holds
 * `share` of the touch. [LAW:single-enforcer] The one draw step, which the
 * renderer draws through and a test measures through.
 */
export function drawnColor(touch: ColorModifier, color: ColorRgba, field: number, share: number): ColorRgba {
  return touchedAt(touch, color, share * strengthOf(field));
}

/** What 8-bit rounding of an OKLCH round trip can cost a contrast ratio. */
const ROUNDING = 0.01;

/**
 * The contrast no loop draws `pair` below at `depth`: its resting contrast or
 * `LEGIBLE`, whichever is lower, less what truecolor's rounding can cost.
 * Below truecolor every color written is one the depth holds exactly, so
 * there is nothing to forgive. [LAW:one-source-of-truth] The floor `shares`
 * settles the light against and `wheel` writes its turn above.
 */
function floorOf(pair: Pair, depth: ColorDepth): number {
  return Math.min(contrastRatio(pair.fg, pair.bg), LEGIBLE) - (depth === ColorDepth.TRUECOLOR ? ROUNDING : 0);
}

/** A pair's two sides, glyph and ground. */
type Side = "fg" | "bg";
const SIDES: readonly Side[] = ["fg", "bg"];

/**
 * How much of `touch` each of `colors` (hex) can take: the largest share in
 * [0, 1] at which every pair `drawn` shows it in, touched at the same
 * strength, still reads at its resting contrast or `LEGIBLE`, whichever is
 * lower, in the colors `Effected` writes it in at `drawn`'s depth and terminal.
 * A color in a pair but not in `colors` takes none, and so does one
 * the terminal supplies, whatever its hex, as in `onColors`. One of `colors`
 * no pair writes has nothing to be measured against, and takes it all.
 *
 * Colors are settled lightest first, each against every partner: one
 * already settled at its share, one not yet settled as it is. So the lighter
 * color of a cell takes the light first and its darker partner spends
 * whatever contrast is left — pale lettering lifting off a dark fill gives
 * the fill room to glow — and a darker color left as it is always holds,
 * because its lighter partner was settled against exactly that.
 */
export function shares({ pairs, depth, terminal }: Drawn, colors: ReadonlySet<string>, touch: ColorModifier): Map<string, number> {
  // [LAW:one-source-of-truth] A slot shows a subject color, by hex, only
  // where the element writes it: the reading `onColors` lights by.
  const own = (pair: Pair, side: Side): string | undefined => (pair.terminal[side] ? undefined : pair[side].hex);
  const rgba = new Map(pairs.flatMap((pair) => SIDES.flatMap((side): [string, ColorRgba][] => {
    const hex = own(pair, side);
    return hex === undefined ? [] : [[hex, pair[side]]];
  })));
  // A color no pair writes keeps no word legible, so nothing bounds its share:
  // a frame drawing a lit color only under blanks and seams, or not at all,
  // is a frame like any other.
  const settled = new Map([...colors].filter((hex) => !rgba.has(hex)).map((hex): [string, number] => [hex, 1]));
  const lightness = (hex: string): number => Oklch.fromRgba(rgba.get(hex)!).l;
  for (const hex of [...colors].filter((hex) => rgba.has(hex)).sort((a, b) => lightness(b) - lightness(a))) {
    // Each pair showing the color, with the side it shows it on and the share its partner takes.
    const facing = pairs.flatMap((pair): [Pair, Side, number][] => {
      const mine = SIDES.find((side) => own(pair, side) === hex);
      if (mine === undefined) return [];
      const partner = own(pair, mine === "fg" ? "bg" : "fg");
      return [[pair, mine, partner === undefined ? 0 : (settled.get(partner) ?? 0)]];
    });
    // [LAW:one-source-of-truth] A pair reads in the colors `Effected` writes it in, touched at each side's share.
    const holds = (share: number): boolean =>
      facing.every(([pair, mine, theirs]) => {
        const floor = floorOf(pair, depth);
        const at = (side: Side, w: number): ColorRgba => drawnColor(touch, pair[side], w, side === mine ? share : theirs);
        return STRENGTHS.every((w) => {
          const shown = Effected.shows(pair, { fg: at("fg", w), bg: at("bg", w) }, depth, terminal);
          return contrastRatio(shown.fg, shown.bg) >= floor;
        });
      });
    let [lo, hi] = holds(1) ? [1, 1] : [0, 1];
    for (let i = 0; i < 20 && hi - lo > 1e-3; i++) {
      const mid = (lo + hi) / 2;
      [lo, hi] = holds(mid) ? [mid, hi] : [lo, mid];
    }
    settled.set(hex, lo);
  }
  return settled;
}

/**
 * A loop as an `Effect` on the element's own colors, by hex, wherever a cell
 * shows them, each touched at its share of the cell's strength: the share
 * `shares` settles for it against the pairs the element draws its words in
 * (`Drawn`), touched as `Effected` writes them at the frame's depth — at 256
 * colors a touched color lands on a color the slot can write, and the
 * contrast it spends is that color's; on a sixteen-color terminal nothing
 * moves (`staticWhereUnchanged`). `colors` are the ones lit, by default every color the element
 * sets itself. A powerline strip's fill is the ground of its cells and the
 * ink of the seam glyphs between them, so the arrow moves with the cell it
 * points out of. A color the terminal supplies (`Pair.terminal`) is
 * not the element's, whatever its hex, and takes no share.
 *
 * Settling shares is costly, so it is done once for each set of colors an
 * element draws: make the effect once and draw it in every frame, and a frame
 * drawing what an earlier one drew costs no settling.
 */
export function onColors(loop: Loop, colors?: ReadonlySet<string>): Effect {
  const settled = new WeakMemo<Memo<ReadonlyMap<string, number>>, TerminalColors>();
  const litIn = (drawn: Drawn): ReadonlySet<string> => colors ?? drawn.colors;
  const settle = (drawn: Drawn): ReadonlyMap<string, number> => {
    const lit = litIn(drawn);
    const key = [drawnKey(drawn), "|", ...lit].join(" ");
    return settled.get(drawn.terminal, () => new Memo()).get(key, () => shares(drawn, lit, loop.touch));
  };
  return staticWhereUnchanged(SIDES, litIn, atShares(loop, settle));
}

/** What a frame draws, as a key: its depth and its pairs, which its `colors` and `fills` are read off. */
function drawnKey({ depth, pairs }: Drawn): string {
  return [depth, ...pairs.map(pairKey)].join(" ");
}

/**
 * A pair as a key: two pairs the screen shows alike, from slots alike, are
 * one — the spelling `Drawn.pairs` is made distinct by (`./effect.ts`), and
 * what every memo here over a frame's pairs is keyed on. Spelled here rather
 * than imported: a playground card runs this file on the published library
 * (header), and a name this file imports from `./effect.js` is one the
 * package exports.
 */
function pairKey(pair: Pair): string {
  return pairKeys.get(pair, ({ fg, bg, terminal, reverse }) => `${fg.hex}/${bg.hex}/${terminal.fg}/${terminal.bg}/${reverse}`);
}

/** Each pair's key, spelled once: every cell of a segment is handed the segment's one pair. */
const pairKeys = new WeakMemo<string, Pair>();

/**
 * A ramp laid across the element: each lit cell's ink is the color `ramp`
 * shows at `t` at the cell's column, the element's leftmost cell reading
 * the ramp's first stop and its rightmost its last, each at its cell's
 * centre — or, where that color would not read on the cell's ground, the
 * nearest that does (`legibleInks`, as `steppedInk` writes its steps). A
 * ramp that moves (`ColorRamp.moving`) scrolls along the element and turns
 * its hues, and the frame changes when the ramp does — every frame for a
 * loop, never again once a tween settles; a still one is
 * `Animation.constant(ramp)`. Lit cells are those whose ink is one of
 * `colors`, named as a style names them (`"#a6e3a1"`, `"bright_green"`),
 * opaque, and matched as the screen shows them at the frame's depth — so
 * below truecolor every ink that lands on the same palette color is lit —
 * by default every color the element sets itself — never an ink the terminal supplies: a
 * rule's line by its color and not its title, a panel's border and not its
 * body. The element is where its frame lists
 * cells, as the fireflies read it, so a padded or confined element has the
 * ramp across what it shows. On a sixteen-color terminal nothing moves
 * (`staticWhereUnchanged`): a gradient there is jumps between slots, and the cells
 * hold as drawn.
 */
export function gradient(ramp: Animation<ColorRamp>, colors?: readonly string[]): Effect {
  const legible = legibleInks();
  // [LAW:parse-dont-validate] Parsed at the call, so a misspelt color fails
  // where it was written and not on some later frame.
  const named = colors?.map(opaqueInk);
  // [LAW:one-source-of-truth] A color named as a style spells it is lit
  // wherever a cell shows it, so it is resolved as `Effected` resolves a
  // cell's ink: drawn at the frame's depth, then read on its terminal.
  const shown = (spec: ColorSpec, { depth, terminal }: Drawn): string =>
    (Style.fromColor(spec).drawnColors(depth).color ?? ColorSpec.default()).getTruecolor(terminal, true).hex;
  const litIn = (drawn: Drawn): ReadonlySet<string> => (named === undefined ? drawn.colors : new Set(named.map((spec) => shown(spec, drawn))));
  return staticWhereUnchanged(["fg"], litIn, (drawn, lit) => {
    const inkOn = legible(drawn);
    const { left, width } = bounds(drawn);
    return Animation.map(ramp, (now): EffectFrame => {
      const first = now.stops[0]!.at;
      const span = now.stops[now.stops.length - 1]!.at - first;
      const along = (col: number): ColorRgba => now.at(first + (span * (col - left + 0.5)) / width);
      return (look, { col, pair }) => (pair.terminal.fg || !lit.has(pair.fg.hex) ? look : { ...look, fg: inkOn(along(col), pair) });
    });
  });
}

/**
 * `spec` parsed as an ink `gradient` lights. Opaque only: a translucent ink
 * is drawn over the ground of each cell it is in, so it shows as no one
 * color to match, and naming one is refused here.
 */
function opaqueInk(spec: string): ColorSpec {
  const parsed = ColorSpec.parse(spec);
  if (parsed.value !== undefined && parsed.value.alpha < 1) throw new RangeError(`gradient lights opaque colors, and ${spec} is translucent`);
  return parsed;
}

/**
 * A loop as an `Effect` on colors by hex, each touched at the share
 * `share` gives it of the cell's strength in a frame drawing what `Drawn`
 * says; a color it gives none, and one the terminal supplies, stays as it is.
 */
export function atShares(loop: Loop, share: (drawn: Drawn) => ReadonlyMap<string, number>): Effect {
  // Each settled set of shares, as the draw at each share: one per set, kept
  // as long as the set is, so a frame drawing what an earlier one drew reads
  // every touch it already made.
  const drawsAt = new WeakMemo<ReadonlyMap<string, Draw>, ReadonlyMap<string, number>>();
  return (drawn) => {
    const draws = drawsAt.get(share(drawn), (shared) => new Map([...shared].map(([hex, at]) => [hex, tabled(loop.touch, at)])));
    return Animation.continuous((t): EffectFrame => {
      const field = loop.field(t, drawn);
      return (look, cell) => {
        const level = levelOf(field(cell));
        // [LAW:one-source-of-truth] A share belongs to the color the element drew; the touch falls on what is there now.
        const moved = (side: Side): ColorRgba => (cell.pair.terminal[side] ? look[side] : (draws.get(cell.pair[side].hex) ?? UNTOUCHED)(look[side], level));
        return { ...look, fg: moved("fg"), bg: moved("bg") };
      };
    });
  };
}

/** A color as a loop draws it at one share, at a strength level of `LEVELS`. */
type Draw = (color: ColorRgba, level: number) => ColorRgba;

/** The draw at share 0: every color as it is. */
const UNTOUCHED: Draw = (color) => color;

/** The level of `LEVELS` a field's value is drawn at (`strengthOf`). */
const levelOf = (field: number): number => Math.round(clamp01(field) * LEVELS);

/**
 * `drawnColor` at `share` as a lookup: what a color is drawn as at each level,
 * worked out the first time it is asked and read after. [LAW:one-source-of-truth]
 * Every entry is `drawnColor`'s, at the field the level stands for, so a color
 * drawn from the table is the one drawn without it. Keyed by the color's
 * channels and the level; at most `MEMO_MAX` entries for each alpha.
 */
function tabled(touch: ColorModifier, share: number): Draw {
  const byAlpha = new Memo<Memo<ColorRgba, number>, number>();
  return (color, level) =>
    byAlpha.get(color.alpha, () => new Memo()).get(level * 0x1000000 + color.red * 0x10000 + color.green * 0x100 + color.blue, () => drawnColor(touch, color, level / LEVELS, share));
}

/**
 * `loop` as drawn at the frame's depth and on the colors it moves on `sides`
 * (`litIn`): where the depth writes only the
 * sixteen ANSI slots, or no color, a move that shows at all is a jump to
 * another slot, and a light on an element never jumps — so there it
 * holds every cell still, as it does where no cell that shows anything has
 * one of those colors of its own there, and anywhere else it moves. [LAW:single-enforcer]
 * `onColors`, `wheel` and `gradient` draw through this, so every loop in the catalogue
 * meets the sixteen-color terminal here. `atShares` does not: a progress
 * bar's pulse is the news that work is going on, and flashes a slot as
 * Rich's does; nor does `steppedInk`, a signal, which steps slot to slot.
 * A frame held still never changes, and says so, so a host drawing the
 * loop on such a terminal draws it once.
 */
function staticWhereUnchanged(sides: readonly Side[], litIn: (drawn: Drawn) => ReadonlySet<string>, loop: (drawn: Drawn, lit: ReadonlySet<string>) => Animation<EffectFrame>): Effect {
  return (drawn) => {
    const lit = litIn(drawn);
    const shows = ({ pair }: ListedCell): boolean => sides.some((side) => !pair.terminal[side] && lit.has(pair[side].hex));
    return onlySlots(drawn.depth) || !drawn.cells().some(shows) ? Animation.constant<EffectFrame>((look) => look) : loop(drawn, lit);
  };
}

/** Whether `depth` writes nothing between the slots it has: the sixteen, at either sixteen-color depth, or none. */
function onlySlots(depth: ColorDepth): boolean {
  switch (depth) {
    case ColorDepth.DEFAULT:
    case ColorDepth.STANDARD:
    case ColorDepth.WINDOWS:
      return true;
    case ColorDepth.EIGHT_BIT:
    case ColorDepth.TRUECOLOR:
      return false;
  }
}

/**
 * `color` under `touch` at strength `w`, and at strength 0 the color itself,
 * exactly: an OKLCH round trip can land a step off, and at 16 colors a step
 * off is another slot.
 */
function touchedAt(touch: ColorModifier, color: ColorRgba, w: number): ColorRgba {
  return w === 0 ? color : touches.get(touch, () => new Memo()).get(colorKey(color), () => new Memo()).get(w, () => touch(color, w));
}

/**
 * What each touch has done to each color at each strength, kept as long as
 * the touch is. A strength is a share of one of `LEVELS`, so a frame asks a
 * touch what an earlier one asked, and the answer is looked up: a touch's
 * search for a color in gamut is run once a color and strength, not once a
 * cell, layer and frame.
 */
const touches = new WeakMemo<Memo<Memo<ColorRgba, number>, string | number>, ColorModifier>();

/**
 * A color exactly, as a key: an opaque one's channels as one number, a
 * translucent one's spelled out with its alpha, so no two colors share one.
 */
function colorKey({ red, green, blue, alpha }: ColorRgba): string | number {
  return alpha === 1 ? (red << 16) | (green << 8) | blue : `${red},${green},${blue},${alpha}`;
}

/**
 * How the curves below are tuned: a `Timing` — seconds, a looping effect's
 * period or a transition's duration, and an ease, intensity in [0, 1] to
 * the fraction of `swing` applied; one that overshoots, as a CSS
 * `cubic-bezier` may, saturates, since an effect never acts past its swing —
 * and the swing itself.
 */
export interface Curve extends Timing {
  /** How far the move goes at full intensity, in [0, 1]; what 1 means is the effect's. */
  readonly swing: number;
}

/** Throws, naming the field, unless `curve` has a positive, finite `seconds` and a `swing` in [0, 1]. */
export function requireCurve(curve: Curve): void {
  if (!(Number.isFinite(curve.seconds) && curve.seconds > 0)) throw new RangeError(`curve: seconds must be a positive number of seconds, got ${curve.seconds}`);
  if (!(curve.swing >= 0 && curve.swing <= 1)) throw new RangeError(`curve: swing must be in [0, 1], got ${curve.swing}`);
}

/**
 * Throws, naming `what`, unless `z` is a finite place in the noise. Noise at
 * a place that is not a number is not a number, which no effect could tell
 * from a dim cell or an empty sky. [LAW:no-silent-failure]
 */
export function requireZ(what: string, z: number): void {
  if (!Number.isFinite(z)) throw new RangeError(`${what} z must be a finite place in the noise, got ${z}`);
}

/**
 * Each effect's curve as it was signed off. Every loop's period is a prime
 * number of seconds, so no two loops come back into step within a sitting.
 * The periods are long on purpose: at one frame a second a loop's color
 * moves by no more than a just-noticeable step from one frame to the next.
 */
export const EFFECT_CURVES = {
  shimmer: { seconds: 149, ease: EASES.linear, swing: 0.9 },
  pulse: { seconds: 53, ease: EASES.linear, swing: 0.85 },
  sparkle: { seconds: 163, ease: EASES.linear, swing: 0.95 },
  wheel: { seconds: 907, ease: EASES.linear, swing: 1 },
  tide: { seconds: 307, ease: EASES.linear, swing: 0.85 },
  ember: { seconds: 83, ease: EASES.linear, swing: 0.9 },
  dapple: { seconds: 131, ease: EASES.linear, swing: 0.85 },
  fade: { seconds: 20, ease: EASES["ease-in-out"], swing: 1 },
  dissolve: { seconds: 30, ease: EASES["ease-in-out"], swing: 1 },
} as const satisfies Record<LoopName | TransitionName, Curve>;

/** The lights the loops were signed off casting, by name; `LOOP_LIGHTS` says which loop casts which. */
export const EFFECT_LIGHTS = {
  sun: new ColorRgba(255, 228, 176),
  firefly: new ColorRgba(222, 245, 140),
  moon: new ColorRgba(196, 214, 255),
  ember: new ColorRgba(255, 140, 70),
  leaf: new ColorRgba(160, 232, 170),
} as const satisfies Record<string, ColorRgba>;

/**
 * The light each loop that lights was signed off casting, by its name in
 * `EFFECT_LIGHTS`. Two loops casting one light draw the same stacked either
 * way, to within rounding: `light` moves a color straight toward the light's
 * own in OKLab, and every layer takes the share of the color the element
 * drew, so the two are moves toward one point, which commute. Two loops in
 * different lights do not commute, so a loop cast in a light no other loop
 * casts is one whose place in a `layered` stack shows against every other.
 * How far apart it shows is measured, not read off the hue circle: ember is
 * 34° round from sun and leaf 29° from firefly, and lightness and chroma set
 * them apart as much as hue does.
 */
export const LOOP_LIGHTS = {
  shimmer: "sun",
  pulse: "sun",
  sparkle: "firefly",
  tide: "moon",
  ember: "ember",
  dapple: "leaf",
} as const satisfies Record<LightLoopName, keyof typeof EFFECT_LIGHTS>;

/** How far a shimmer's light reaches either side of its centre, in columns, as signed off. */
export const SHIMMER_WIDTH = 24;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/**
 * `w` of the way from `from` to `to` along a straight line in OKLab. Light
 * falling on a color, or a color thinning into its ground, moves straight
 * toward the other color; `Oklch.mix` goes round the hue circle instead, so
 * blue lit by gold would pass through cyan on the way.
 */
function blend(from: Oklch, to: Oklch, w: number): Oklch {
  if (!(w >= 0 && w <= 1)) throw new RangeError(`blend: w must be in [0, 1]; got ${w}`);
  const rad = Math.PI / 180;
  const a = (1 - w) * from.c * Math.cos(from.h * rad) + w * to.c * Math.cos(to.h * rad);
  const b = (1 - w) * from.c * Math.sin(from.h * rad) + w * to.c * Math.sin(to.h * rad);
  return new Oklch((1 - w) * from.l + w * to.l, Math.hypot(a, b), Math.atan2(b, a) / rad, from.alpha);
}

/**
 * A color under `glow`: the one way every light here falls. It moves `w` of
 * the way toward the light's color, and never below its own lightness —
 * light can warm a color and lift it, never darken it. A color already
 * lighter than the light only warms, and white, which has no warmer shade at
 * its lightness, stays white.
 */
export function light(glow: ColorRgba): ColorModifier {
  const to = Oklch.fromRgba(glow);
  return (color, w) => {
    const from = Oklch.fromRgba(color);
    return blend(from, new Oklch(Math.max(from.l, to.l), to.c, to.h, to.alpha), w).toRgba();
  };
}

/**
 * How a swell rises and falls: the levels the strongest one passes through,
 * each at its moment in turns of its cycle, from 0 at the start of its turn
 * and back to 0 at its last knot.
 */
type SwellShape = readonly (readonly [turn: number, level: number])[];

/** How long a swell `k` strong lasts, in turns. */
const lasts = (shape: SwellShape, k: number): number => k * shape[shape.length - 1]![0];

/**
 * A swell — a breath, a firefly's glow — `k` strong, in [0, 1], `s` after it
 * began: a raised cosine from each knot to the next, 0 before and after, zero
 * slope at every knot. A weaker swell is a shorter one in proportion, so it
 * climbs no more steeply than the strongest: however strong, its steepest
 * moment is the same, and only the strongest need be checked against the
 * step a frame may take. A swell of strength 0 is no swell at all: 0
 * throughout, its own start included.
 */
function swell(shape: SwellShape, s: number, k: number): number {
  const p = s / k;
  const to = shape.findIndex(([turn]) => p < turn);
  if (!(p > 0) || to < 0) return 0;
  const [t0, l0] = to === 0 ? [0, 0] : shape[to - 1]!;
  const [t1, l1] = shape[to]!;
  return k * (l0 + ((l1 - l0) * (1 - Math.cos((Math.PI * (p - t0)) / (t1 - t0)))) / 2);
}

/**
 * How much of a swell's light has been given by `s`, in [0, 1]: `swell`'s own
 * running integral over its whole, by the midpoint rule, so the two cannot
 * disagree. Paced by it, a motion is quickest at the swell's height and still
 * at both its ends. `k` is above 0.
 */
function given(shape: SwellShape, s: number, k: number): number {
  const whole = lasts(shape, k);
  const area = (to: number): number => {
    let sum = 0;
    for (let i = 0; i < 24; i++) sum += swell(shape, ((i + 0.5) / 24) * to, k);
    return sum * to;
  };
  return area(Math.min(Math.max(s, 0), whole)) / area(whole);
}

/**
 * A loop casting `glow`, its field made by `level` once its curve and `z` are
 * checked: how strongly the light falls on each cell at each moment, in
 * [0, 1], which the curve's ease carries onto its swing.
 * [LAW:single-enforcer] Every loop that lights is one of these, so each is
 * checked, eased and lit alike, and one differs from another only in where
 * and when its light falls.
 */
function lightLoop(what: string, curve: Curve, glow: ColorRgba, z: number, level: () => Field): Loop {
  requireCurve(curve);
  requireZ(what, z);
  const falls = level();
  const field: Field = (t, drawn) => {
    const at = falls(t, drawn);
    return (cell) => curve.swing * curve.ease(at(cell));
  };
  return { touch: light(glow), field };
}

/**
 * Where an element is: the first column and top row its frame lists a cell
 * at (`Drawn.cells`), and how many columns and rows it spans from there.
 * [LAW:one-source-of-truth] Never a size its caller states, so a padded,
 * wrapped or confined element is lit where it shows. Every loop lays its
 * light from `left` and `top`, so the light rides with an element whose
 * first column moves, as centred words that change length do.
 */
function bounds(drawn: Drawn): { left: number; top: number; width: number; height: number } {
  const cells = drawn.cells();
  const [left, right] = extent(cells.map((cell) => cell.col));
  const [top, bottom] = extent(cells.map((cell) => cell.row));
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

/**
 * The events out at `t` of a loop that sets one off a slot, slots `slot`
 * seconds long from slot 0: `event(j)` for every slot `j` whose event, out
 * at most `longest` slots after its slot began, may still be out, oldest
 * first. Before the first slot there are none.
 */
function eventsOut<E>(t: number, slot: number, longest: number, event: (j: number) => E): E[] {
  const last = Math.floor(t / slot);
  const first = Math.max(0, Math.ceil(last - longest));
  return Array.from({ length: last - first + 1 }, (_, i) => event(first + i));
}

/**
 * Whether slot `j` holds an event, from slot 0 on, when `drew(j)` says
 * whether its draws gave it one: every slot that drew, and in a gap of slots
 * that drew none, every `longest + 1`th, so no more than `longest` slots in a
 * row are empty, by construction rather than by the odds of the draws, and
 * the rest of a gap stays as empty as it drew. A gap counts from slot 0,
 * before which there are none.
 */
export function capGaps(drew: (j: number) => boolean, longest: number): (j: number) => boolean {
  return (j) => {
    if (drew(j)) return true;
    let gap = 1;
    while (j - gap >= 0 && !drew(j - gap)) gap++;
    return gap % (longest + 1) === 0;
  };
}

/** How many draws one event may take from `draws`. */
const DRAWS = 8;

/**
 * Event `n`'s own draws in the stream `key` names (an element's `z`, or one
 * firefly's within it), each uniform in [0, 1): draw `k`, under `DRAWS`, sits
 * beside the event on `hash`'s first axis and the stream on its second. A
 * draw told apart by a salt added to the key would be another stream's draw,
 * which leaves two status lines at z 0 and 1 moving as one.
 */
const draws =
  (n: number, key: number) =>
  (k: number): number =>
    hash(n * DRAWS + k, key);

/** A firefly's brightest flash, in turns: it kindles quicker than it fades, and the rest of its turn is dark. */
const FLASH: SwellShape = [[0.24, 1], [0.6, 0]];

/**
 * Pulse, as a gentle glow on one element of a screen: the colors handed to
 * it, an element's own, warm into `light` and settle back, over and over, the
 * way an indicator breathes while something is waiting. Swing: how far into
 * the light it goes at the top of a beat, 0–1. The element glows as one —
 * every cell it is drawn in at once — and the colors not handed to it, the
 * rest of the screen, stay as they are, so what pulses is what was chosen.
 * Each element keeps a time of its own, a little quicker or slower than
 * another's by `z`, and no beat is quite the last: the rhythm wanders ahead
 * and behind its metronome and each beat goes a little deeper or shallower
 * than the one before. A beat starts and ends in rest, so `t = 0` draws the
 * element untouched.
 */
export function pulse(curve: Curve, glow: ColorRgba, z: number): Loop {
  return lightLoop("pulse", curve, glow, z, () => {
    // How much quicker or slower than `curve.seconds` this element beats.
    const rate = 0.9 + 0.2 * hash(z, 3.1);
    // How far, in beats, the rhythm wanders ahead and behind its metronome. Noise's
    // slope stays within ±2.3 over its 3-beat length, so the wander never turns
    // the beat back.
    const WANDER = 0.1;
    const wander = (t: number): number => WANDER * noise(t / (3 * curve.seconds), 0.5, 0.5 + z);
    const start = wander(0);
    return (t) => {
      const beats = (rate * t) / curve.seconds + wander(t) - start;
      const n = Math.floor(beats);
      // Each beat's own depth, 70% to the whole of the swing; it changes where
      // the beat is at rest, so nothing jumps.
      const depth = 0.7 + 0.3 * smoothstep(-0.5, 0.5, noise(n * 0.37, 2.1, z));
      const phase = 0.5 - 0.5 * Math.cos(2 * Math.PI * (beats - n));
      const level = depth * phase;
      return () => level;
    };
  });
}

/**
 * How many columns a passing light crosses in its period: its pace.
 * Sunlight moves at a speed, not in a time set by how long the row is,
 * so a wider element is crossed for longer, never faster, and no cell's color
 * changes quicker on it from one frame to the next.
 */
const STRIDE = 80;

/** A soft, compact bump: 1 at `d = 0`, 0 from `|d| ≥ 1`, smooth throughout. */
const bump = (d: number): number => (Math.abs(d) >= 1 ? 0 : (1 - d * d) ** 3);

/**
 * Shimmer, as sunlight moving across water. Swing: how far into `light` the
 * brightest glint goes, 0–1. A soft band of light, `width` columns either
 * side of its centre, crosses the element from the first column a frame
 * lists (`Drawn.cells`) to the last, entering and leaving fully off it,
 * `STRIDE` columns in about three quarters of a period. Its passes
 * come the way light comes and goes on water as clouds move: while the sun
 * is out they are bright and follow close on one another, one sometimes
 * catching the last; under cloud they thin to faint ones with the row still
 * for a while between, and the light is never gone for long. Each crosses at its own unhurried pace, drifting a little ahead
 * and behind as it goes. Inside a band the light is a faint glow broken
 * into a glitter path — bright filaments where two ripples cross — carried
 * on a slow current and re-forming as they go, so the glints dance while
 * the band glides. Before the first pass enters, the row is untouched.
 */
export function shimmer(curve: Curve, width: number, glow: ColorRgba, z: number): Loop {
  return lightLoop("shimmer", curve, glow, z, () => {
    const P = curve.seconds;
    // Passes are events on slots of half a period. Whether slot `j` holds one,
    // and how bright, is the sky's: slow noise over the slots, so sunny and
    // cloudy spells each last a few periods, and a pass is likelier and
    // brighter the clearer the sky.
    const SLOT = P / 2;
    const sky = (j: number): number => smoothstep(-0.4, 0.4, noise(j / 7, 3.3, 5.5 + z));
    // Pass `j` at `t`, over a crossing `across` columns long — the element's
    // and the band's either side: how bright its band is and where its centre
    // stands from the element's first column, off the element before it sets
    // off and once it is done. It sets off somewhere in the first `SETS_OFF`
    // of its slot and carries its centre `STRIDE` columns in `LEAST` to
    // `LEAST + SPREAD` periods, give or take its drift, so a pass's centre moves
    // at the same pace however long the crossing.
    const SETS_OFF = 0.7;
    const LEAST = 0.51;
    const SPREAD = 0.4;
    // How long a pass takes over a crossing `across` columns long, from the
    // quickest (`spread` 0) to the slowest (1).
    const crossing = (across: number, spread: number): number => ((P * across) / STRIDE) * (LEAST + SPREAD * spread);
    // Even under cloud about one slot in three draws a pass, a faint one, so a
    // still spell lasts a period or so, the way a cloud's shadow does, and
    // never long enough to read as the light gone out: no more than `DRIEST`
    // slots in a row are empty.
    const DRIEST = 4;
    const present = capGaps((j) => draws(j, z)(0) < 0.35 + 0.6 * sky(j), DRIEST);
    const pass = (j: number, t: number, across: number): { strength: number; centre: number } => {
      const clear = sky(j);
      const draw = draws(j, z);
      const strength = (present(j) ? 1 : 0) * (0.3 + 0.7 * clear * (0.6 + 0.4 * draw(1)));
      const q = clamp01((t - (j + SETS_OFF * draw(3)) * SLOT) / crossing(across, draw(2)));
      // It drifts ahead and behind on slow noise, by nothing at either edge of
      // the element and never enough to turn it back.
      const centre = q * across - width + 0.06 * across * Math.sin(Math.PI * q) * noise(q, 2.7, j + z);
      return { strength, centre };
    };
    // A ripple's crest: a Gaussian ridge, 1 where the field crosses zero and in
    // (0, 1] for any noise, smooth throughout, so a crest sliding through a cell
    // lights it smoothly.
    const ripple = (a: number, b: number, c: number): number => Math.exp(-((noise(a, b, c) / 0.8) ** 2));
    return (t, drawn) => {
      const { left, top, width: wide } = bounds(drawn);
      const across = wide + 2 * width;
      // Every pass that may still be on the element: one is off it by its
      // slowest crossing after it set off.
      const passes = eventsOut(t, SLOT, SETS_OFF + crossing(across, 1) / SLOT, (j) => pass(j, t, across));
      return (cell) => {
        const col = cell.col - left;
        // Where two passes overlap the brighter wins, so light never doubles up.
        let lit = 0;
        for (const { strength, centre } of passes) lit = Math.max(lit, strength * bump((col - centre) / width));
        const row = cell.row - top + z;
        const current = 0.8 * noise(col * 0.05, row * 0.3 + 1.3, t * 0.02);
        const caustic = (ripple(col * 0.21 + current, row * 0.9, t * 0.022) * ripple(col * 0.33 + 9.1 - current, row * 0.7, t * 0.018 + 4.2)) ** 2;
        return lit * (0.1 + 0.6 * caustic);
      };
    };
  });
}

/**
 * Sparkle, as fireflies. Swing: how far into the firefly's `light` a glow
 * goes at its brightest, 0–1. Fireflies keep to a lattice laid from the
 * element's first column and top row as a frame lists its cells
 * (`Drawn.cells`): one every `PER` columns along a row of the lattice, a row
 * of the lattice every `ROWS` rows, each firefly near a home of its own.
 * The lattice does not hang on how wide or deep the element is, so one that
 * grows or shrinks at its last column or bottom row moves no firefly; one
 * whose first column moves, as centred words that change length do, carries
 * its fireflies with it. A firefly flashes — kindles,
 * drifts a few cells glowing, slowing as it fades — then flies on in the
 * dark and flashes again somewhere a few cells off, the way fireflies at
 * dusk are seen: a short lit stroke, then gone, each time a little
 * elsewhere. Each keeps its own irregular time, now and then letting a turn
 * pass dark, so most moments a few are lit, at different brightnesses. Its
 * light is a soft halo several cells wide, brightest where it is, so as it
 * drifts the glow slides between cells rather than hopping. `seconds` is a firefly's
 * turn: its brightest flash, rise and fall, takes `FLASH` of it, and a
 * dimmer one less.
 */
export function sparkle(curve: Curve, glow: ColorRgba, z: number): Loop {
  return lightLoop("sparkle", curve, glow, z, () => {
    // The columns a firefly has to itself along a row of the lattice, and the
    // rows between two rows of it: more than a halo's reach, so a one-row
    // element is lit by one row of fireflies.
    const PER = 8;
    const ROWS = 3;
    const HALO = 5;
    // How far from home a flash may begin, and how far the brightest drifts
    // while lit: the brightest gliding furthest moves its halo's edge the
    // most a frame, so the glide is what holds sparkle under the step bar.
    const HOP = 5;
    const GLIDE = 4;
    const TURN = curve.seconds;
    // How far from its slot's middle a firefly's light can reach a cell: its
    // home's jitter, a hop, a glide, its wander, and its halo; across rows,
    // its wander and its halo, which counts a row as two columns.
    const REACH = 0.7 * PER + HOP + GLIDE + 1.5 + HALO;
    const REACH_ROWS = 0.6 + HALO / 2;
    // The firefly of slot `i` along lattice row `k` at `t`, from the element's
    // first column and top row: where it is, and how bright. Flash `n` is one
    // event: whether it comes, how bright, when in its turn and where are its
    // own. Between flashes the firefly is dark, so where it moves to is never
    // seen moving.
    const firefly = (i: number, k: number, t: number, left: number, top: number): { x: number; y: number; glow: number } => {
      const id = i * 4.9 + k * 31.7 + 0.3 + z;
      const home = i + 0.5 + 0.7 * noise(i * 1.7 + 0.2, 0.3 + k * 2.9, 0.5 + z);
      // Out of step with every other firefly from the first moment.
      const u = t + hash(i + k * 1013, 0.7 + z) * TURN;
      const n = Math.floor(u / TURN);
      const draw = draws(n, id);
      // A dark turn is a flash with no light: it keeps its length, so
      // every flash is timed alike.
      const lit = draw(0) < 0.15 ? 0 : 1;
      const strength = 0.5 + 0.5 * draw(1);
      const at = draw(2) * (1 - lasts(FLASH, strength));
      const s = u / TURN - n - at;
      // While it glows it drifts a few cells one way or the other, as
      // fast as it is bright: quickest at its height, slowing as it
      // fades — the lit stroke a firefly draws on the dusk. A brighter
      // flash lasts longer and draws a longer stroke at the same pace.
      return {
        x:
          left +
          home * PER +
          HOP * (2 * draw(3) - 1) +
          GLIDE * strength * (2 * draw(4) - 1) * given(FLASH, s, strength) +
          1.5 * noise(id, 0.1, t * 0.035),
        y: top + k * ROWS + 0.6 * noise(id, 2.2, t * 0.035),
        glow: lit * swell(FLASH, s, strength),
      };
    };
    return (t, drawn) => {
      // The element's extent only bounds which slots are worked out; where
      // each firefly is never depends on it.
      const { left, top, width, height } = bounds(drawn);
      const [right, bottom] = [left + width - 1, top + height - 1];
      const slot = (col: number): number => (col - left) / PER - 0.5;
      const band = (row: number): number => (row - top) / ROWS;
      const [i0, i1] = [Math.ceil(slot(left - REACH)), Math.floor(slot(right + REACH))];
      const [k0, k1] = [Math.ceil(band(top - REACH_ROWS)), Math.floor(band(bottom + REACH_ROWS))];
      const flies = Array.from({ length: k1 - k0 + 1 }, (_, k) => Array.from({ length: i1 - i0 + 1 }, (_, i) => firefly(i0 + i, k0 + k, t, left, top)));
      return (cell) => {
        // A cell is asked only of the fireflies whose light can reach it, and
        // where two halos overlap the brighter wins, so light never doubles up.
        let shine = 0;
        const [ia, ib] = [Math.max(i0, Math.ceil(slot(cell.col - REACH))), Math.min(i1, Math.floor(slot(cell.col + REACH)))];
        const [ka, kb] = [Math.max(k0, Math.ceil(band(cell.row - REACH_ROWS))), Math.min(k1, Math.floor(band(cell.row + REACH_ROWS)))];
        for (let k = ka; k <= kb; k++)
          for (let i = ia; i <= ib; i++) {
            const fly = flies[k - k0]![i - i0]!;
            shine = Math.max(shine, fly.glow * bump(Math.hypot(cell.col - fly.x, 2 * (cell.row - fly.y)) / HALO));
          }
        return shine;
      };
    };
  });
}

/**
 * How many columns a tide's edge ramps over, from lit behind its front to
 * dark ahead of it: `SHORE_RAMP`, or `SHORE_SHARE` of a wave's reach where
 * that is less, so a wave on a narrow element still lights the shore fully.
 */
const SHORE_RAMP = 16;
const SHORE_SHARE = 0.5;

/**
 * Tide, as moonlight on a shore. Swing: how far into `light` the water by
 * the shore goes at the strongest wave, 0–1. One soft front washes in from
 * the first column a frame lists (`Drawn.cells`), the shore, toward the
 * last, then draws back to the shore. Behind the front the cells are lit,
 * brightest by the shore; ahead of it they are dark; between, the edge is a
 * smooth ramp (`SHORE_RAMP`). Each wave is an event of its own,
 * one to a slot of half a period, as shimmer's passes are: its own reach,
 * from a third of the element to nearly all of it, its own strength and its
 * own moment in its slot. A wave reaching `STRIDE` columns lasts a period,
 * so a wave reaching further lasts longer rather than running faster, and
 * the front moves at one pace on every element; a wave whose ramp is
 * narrowed moves slower by as much, so its edge crosses a cell no quicker. A wave sets off and comes
 * home at the shore, at rest, so nothing jumps between waves; where two
 * waves overlap the brighter wins, so light never doubles up. Before the
 * first wave the shore is dark.
 */
export function tide(curve: Curve, glow: ColorRgba, z: number): Loop {
  return lightLoop("tide", curve, glow, z, () => {
    const P = curve.seconds;
    const SLOT = P / 2;
    const SETS_OFF = 0.6;
    const [NEAREST, FURTHEST] = [0.33, 0.95];
    // A wave reaching `reach` columns: the edge it ramps over, and how long
    // it is out. Its front's quickest is `π · reach / life`, and the ramp's
    // steepest slope is over `ramp`, so life grows as the ramp narrows and
    // the edge crosses a cell at one pace however narrow.
    const ramp = (reach: number): number => Math.min(SHORE_RAMP, SHORE_SHARE * reach);
    const life = (reach: number): number => ((P * reach) / STRIDE) * (SHORE_RAMP / ramp(reach));
    // Wave `j` on an element `width` columns wide at `t`: how strong, how far
    // it reaches, its edge, and where its front stands, in columns from the shore.
    const wave = (j: number, t: number, width: number): { strength: number; reach: number; edge: number; front: number } => {
      const draw = draws(j, z);
      const reach = width * (NEAREST + (FURTHEST - NEAREST) * draw(0));
      const strength = 0.55 + 0.45 * draw(1);
      const s = clamp01((t - (j + SETS_OFF * draw(2)) * SLOT) / life(reach));
      return { strength, reach, edge: ramp(reach), front: reach * (0.5 - 0.5 * Math.cos(2 * Math.PI * s)) };
    };
    return (t, drawn) => {
      const { left, width } = bounds(drawn);
      // Every wave that may still be out: one is home by its life after it
      // set off, and the furthest-reaching lives longest.
      const waves = eventsOut(t, SLOT, SETS_OFF + life(FURTHEST * width) / SLOT, (j) => wave(j, t, width));
      return (cell) => {
        const x = cell.col - left + 0.5;
        let lit = 0;
        for (const { strength, reach, edge, front } of waves) lit = Math.max(lit, strength * (1 - (0.5 * x) / reach) * smoothstep(0, edge, front - x));
        return lit;
      };
    };
  });
}

/**
 * Ember, as a hearth's coals. Swing: how far into `light` the hottest coal
 * goes, 0–1. The element glows low and unevenly — a dim level that varies
 * in soft patches along it and breathes on slow noise — and one hotter
 * patch, a few columns wide and wider on a wider element, wanders along the
 * row. It kindles from rest over its first period, so `t = 0` draws the
 * element untouched.
 */
export function ember(curve: Curve, glow: ColorRgba, z: number): Loop {
  return lightLoop("ember", curve, glow, z, () => {
    const P = curve.seconds;
    // How bright the coals glow at their dimmest, and how much hotter the hot patch is.
    const [LOW, HOT] = [0.45, 0.55];
    return (t, drawn) => {
      const { left, top, width } = bounds(drawn);
      const kindled = smoothstep(0, P, t);
      // The hot patch's half-width grows with the element as its wander does,
      // so it crosses a cell no quicker on a wider one; below 27 columns it
      // holds at 4 while the wander keeps shrinking, so there it crosses slower.
      const reach = Math.max(4, 0.15 * width);
      const centre = (width - 1) * clamp01(0.5 + 0.8 * noise(t / (2 * P), 4.1, 0.5 + z));
      return (cell) => {
        const col = cell.col - left;
        // `z` on an axis time does not run along, so no element replays another's coals later on.
        const coals = LOW * (0.55 + 0.45 * noise(col * 0.15, (cell.row - top) * 0.6 + 7.3 + z, t / P));
        const hot = HOT * bump((col + 0.5 - centre) / reach);
        return kindled * clamp01(coals + hot);
      };
    };
  });
}

/** How many columns dapple's pools drift along the row in a period. */
const DAPPLE_DRIFT = 4;

/**
 * Dapple, as sunlight through leaves. Swing: how far into `light` the
 * brightest pool goes, 0–1. Soft pools of light a few columns wide, from
 * noise over the element's columns and rows shaped into pools, drift slowly
 * along the row and reshape as the leaves sway. The pattern rises in from
 * nothing over the first period, so `t = 0` draws the element untouched.
 */
export function dapple(curve: Curve, glow: ColorRgba, z: number): Loop {
  return lightLoop("dapple", curve, glow, z, () => {
    const P = curve.seconds;
    // How many pools to a column: a pool and the shade beside it span about seven.
    const SCALE = 0.14;
    return (t, drawn) => {
      const { left, top } = bounds(drawn);
      const risen = smoothstep(0, P, t);
      const drift = (DAPPLE_DRIFT * t) / P;
      const sway = t / P;
      return (cell) => risen * smoothstep(-0.05, 0.55, noise((cell.col - left - drift) * SCALE, (cell.row - top) * 0.5 + 2.3 + z, sway));
    };
  });
}

/**
 * How much of each cell shows at `t` in a frame drawing what `Drawn` says: 1
 * is the cell as drawn, 0 is the cell gone to the terminal's ground. Read per
 * cell, so cells can arrive or leave apart, and staged as `Effect` is. One
 * outside [0, 1] is held to it.
 */
export type Visibility = (t: number, drawn: Drawn) => (cell: EffectCell) => number;

/**
 * A cell mixed toward the ground of the terminal the frame is drawn on
 * (`Drawn.terminal`) by how hidden it is: its fill toward the ground, and its ink
 * toward that fill, so an element with fills of its own — a powerline strip —
 * arrives and leaves whole, fill and words together, never as bare colored
 * blocks. Invisible is ink and fill equal to the ground. `swing` scales the
 * hiding — 1 reaches fully invisible. A cell wholly shown is returned as it was.
 */
export function mask(visibility: Visibility, swing: number): Effect {
  return (drawn) => {
    // [LAW:one-source-of-truth] The ground is the terminal `Effected` draws on, never a second one handed here.
    const ground = Oklch.fromRgba(drawn.terminal.backgroundColor);
    return Animation.continuous((t): EffectFrame => {
      const shows = visibility(t, drawn);
      return (look, cell) => {
        const hidden = swing * (1 - clamp01(shows(cell)));
        if (hidden === 0) return look;
        const bg = blend(Oklch.fromRgba(look.bg), ground, hidden);
        return { ...look, fg: blend(Oklch.fromRgba(look.fg), bg, hidden).toRgba(), bg: bg.toRgba() };
      };
    });
  };
}

/**
 * Where each cell falls in a transition's order, in [0, 1]: smooth noise over
 * the element, so neighbouring cells arrive or leave together, in patches
 * with soft edges, as ink spreads or mist thins. `z` places the element in
 * the noise.
 */
function order(z: number): (cell: Placed) => number {
  // The noise is read through slower noise, so the patches reach out in
  // curling tendrils rather than sitting as round blots.
  return (cell) => clamp01(0.5 + 1.1 * fbm(cell.col * 0.09 + 1.4 * noise(cell.col * 0.035, cell.row * 0.2 + 2.6, z + 0.5), cell.row * 0.45, z, 3));
}

/**
 * An effect that runs once: a fade-in or a dissolve-out over its curve's
 * `seconds` from `t = 0`, its own clock as every effect's is — the caller
 * draws it at the time since it began. `done(t)` is true from the moment
 * every cell has arrived or gone, so the caller knows when to stop drawing an
 * element that is leaving, or to drop the effect from one that has arrived.
 *
 * `schedule` is when its frame next changes on that clock, whatever the
 * element draws: what a caller drawing the transition inside an animation —
 * a lifecycle — says its frame does, since the frame it hands over carries
 * no word of its own (`stampValidityFrame`, `../core/animation.ts`). Until done it changes
 * every frame, or on each step of a step sequence (`sampleAndHold`), and from then never.
 * [LAW:one-source-of-truth] `done` is that schedule read as a fact — done
 * from the first moment it never changes again — so no transition carries
 * two answers to when it is over.
 */
export class Transition<E = Effect> {
  constructor(
    readonly effect: E,
    readonly schedule: Animation<unknown>,
  ) {}

  done(t: number): boolean {
    return Animation.done(this.schedule, t);
  }
}

/**
 * `effect` run once over `seconds` as a `Transition`: what it draws until it
 * is done, then held. [LAW:single-enforcer] The one rule for when a
 * transition is done and what it answers after, for a color effect and a
 * glyph effect (`./glyph-effects.ts`) alike.
 */
export function transition<D, F>(seconds: number, effect: (drawn: D) => Animation<F>): Transition<(drawn: D) => Animation<F>> {
  // Moving every frame until `seconds`, then never: the sequence carries the switch. [LAW:one-source-of-truth]
  // Reduced, a one-shot cuts from its start to its end at 0, and its schedule says so too, the one word on
  // when the reduced frames change, so a half that lends this schedule to its frames tells the same validity.
  const schedule: Animation<undefined> = Animation.of({
    ...Animation.sequence(Animation.continuous(() => undefined), seconds, Animation.constant(undefined)),
    reduced: () => Animation.cut(undefined, undefined),
  });
  const ran: Transition<(drawn: D) => Animation<F>> = new Transition(
    (drawn) => {
      const moving = effect(drawn);
      return Animation.of({
        at: (t: number) => moving.at(t),
        validUntil: (t: number, moves?: Reads): number => (ran.done(t) ? Number.POSITIVE_INFINITY : moving.validUntil(t, moves)),
        // Done, the frame settled when the transition did, a switch of the transition's own and no part's, so
        // `moves` has no part to read; until then it is the effect's. A transition whose settling is a paint
        // change says so around it (`Animation.paintOnly`, `./change.ts`).
        validFrom: (t: number, moves?: Reads) => (ran.done(t) ? schedule.validFrom(t) : moving.validFrom(t, moves)),
        // A one-shot, reduced, cuts from its start to its end, whatever the effect it runs would hold as a loop.
        reduced: () => Animation.cut(moving.at(0), moving.at(seconds)),
      });
    },
    schedule,
  );
  return ran;
}

/**
 * `effect` sampled and held on `stepSequence`: drawn at the moment the step in
 * progress began (`StepSequence.validFrom`), so within a step every frame is the frame
 * at its start, and at each step's start it moves on. A continuous effect
 * given a short curve becomes one that steps — a `wheel` turning a sixth of
 * a turn once a second — and at one redraw a second a step shorter than a
 * second is skipped, as frames are. [LAW:no-ambient-temporal-coupling] The
 * held time is a function of `t`, so the same `t` draws the same bytes at
 * any rate. The frame next changes at a step's start, and only one the
 * sampled effect has moved by (`Animation.sampleAndHold`): an effect that moves
 * every frame turns the step sequence at the end of this step, and one that is done
 * and says never leaves the step sequence saying never too.
 *
 * A transition steps the same way, its schedule with it, so a fade-in on a
 * step sequence arrives a step at a time and is done at the first step that starts
 * after it was: an element arriving through it wakes its host on the steps.
 */
export function sampleAndHold(effect: Effect, stepSequence: StepSequence): Effect;
export function sampleAndHold<E extends (drawn: never) => Animation<unknown>>(transition: Transition<E>, stepSequence: StepSequence): Transition<E>;
export function sampleAndHold(stepped: Effect | Transition<(drawn: never) => Animation<unknown>>, stepSequence: StepSequence): Effect | Transition<(drawn: never) => Animation<unknown>> {
  // [LAW:types-are-the-program] An effect is a function and a transition an object: the representation is the discriminator.
  if (typeof stepped === "function") return (drawn) => Animation.sampleAndHold(stepped(drawn), stepSequence);
  const { effect, schedule } = stepped;
  return new Transition((drawn: never) => Animation.sampleAndHold(effect(drawn), stepSequence), Animation.sampleAndHold(schedule, stepSequence));
}

/**
 * Of a transition's `seconds`, how long each cell's own change takes. Under
 * 1, so the last cell to start is done by the transition's end.
 */
const OWN = 0.45;

/**
 * A cell's own change in a transition's frame: how far along the element's
 * order it starts, in [0, 1], and how far through the change it is then, in
 * [0, 1].
 */
interface CellChange {
  readonly along: number;
  readonly progress: number;
}

/**
 * Each cell's own change in a transition, in the frame at `t` listing `cells`: a cell
 * starts as far through the time the others leave it as its `place` falls
 * between the element's first and last, so on any element, however little of
 * the order its cells span, the first starts at 0 and the last settles at
 * `seconds`. [LAW:one-source-of-truth] That is what lets `done` read
 * `seconds` alone. An element whose cells all share one place has no order to
 * stagger, and its change takes the whole of `seconds`.
 *
 * [LAW:no-ambient-temporal-coupling] Worked out from the frame alone, so
 * the same `t` over the same cells draws the same bytes whatever was drawn
 * before — after a seek, in reverse, at any rate — and one transition is
 * safe on any number of elements. An element that gains cells as it moves is
 * spread over the order it has in each frame, so a cell already moving may
 * move its start — back to unmoved, if a new cell comes first. Nothing
 * steadier is there to spread over: the order's whole range would start a
 * small element late and end it early, and the cells a frame hands reach
 * across a wide frame's blank margin.
 */
function ownChange(curve: Curve, place: (cell: Placed) => number): (t: number, cells: readonly Placed[]) => (cell: Placed) => CellChange {
  return (t, cells) => {
    const [first, last] = extent(cells.map(place));
    const stagger = (last > first ? 1 - OWN : 0) * curve.seconds;
    // One phase a frame, shifted per cell, so no cell builds its own.
    const change = WrapMode.once(0, curve.seconds - stagger);
    // A share of the way from the first place to the last, held to the order for a cell the frame does not list.
    return (cell) => {
      const along = last > first ? clamp01((place(cell) - first) / (last - first)) : 0;
      return { along, progress: change(t - along * stagger) };
    };
  };
}

/** The least and greatest of `values`; of none, a frame with no cell to place, both 0. */
function extent(values: readonly number[]): readonly [number, number] {
  let lo = values[0] ?? 0;
  let hi = lo;
  for (const v of values) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  return [lo, hi];
}

/**
 * Fade-in, as ink blooming in water: patches of the element surface first
 * and the rest follows outward from them, each cell rising smoothly over its
 * own part of the duration. Whole at `seconds`.
 */
export function fadeIn(curve: Curve, z: number): Transition {
  requireCurve(curve);
  requireZ("fadeIn", z);
  const risen = ownChange(curve, order(1.7 + z));
  return transition(
    curve.seconds,
    mask((t, drawn) => {
      const of = risen(t, drawn.cells());
      return (cell) => curve.ease(of(cell).progress);
    }, curve.swing),
  );
}

/**
 * The rebound of a dissolve, every constant that makes it feel as it does —
 * patches of what is left rising back before they go: `depth` (the most, as a
 * share of whole, a cell rises again), `from` and `to` (where in its own
 * fade, as a share of it gone, the rising begins and is done), `maskFrom` and
 * `maskTo` (which cells rebound: those whose eddy noise is past `maskFrom`,
 * all of them past `maskTo`) and `late` (how much likelier the later a cell
 * goes: 0 is no more likely, 1 is nothing for the first to go).
 */
const DISSOLVE_SHAPE = { depth: 0.4, from: 0.5, to: 0.95, maskFrom: 0.35, maskTo: 0.75, late: 0.6 } as const;

/**
 * Dissolve-out, as mist lifting: the element thins in drifting patches, each
 * cell fading smoothly over its own part of the duration, until nothing is
 * left at `seconds`. Mist does not lift
 * in one breath: towards the end, patches of what is left — the later a cell
 * goes, the likelier — rise back part way, as the last of it eddies, before
 * they thin away for good.
 */
export function dissolveOut(curve: Curve, z: number): Transition {
  requireCurve(curve);
  requireZ("dissolveOut", z);
  const eddy = order(9.3 + z);
  const faded = ownChange(curve, order(4.2 + z));
  const { depth, from, to, maskFrom, maskTo, late } = DISSOLVE_SHAPE;
  return transition(
    curve.seconds,
    mask((t, drawn) => {
      const of = faded(t, drawn.cells());
      return (cell) => {
        const { along, progress } = of(cell);
        const gone = curve.ease(progress);
        const q = clamp01((gone - from) / (to - from));
        const back = depth * smoothstep(maskFrom, maskTo, eddy(cell)) * (1 - late + late * along) * Math.sin(Math.PI * q) ** 2;
        return 1 - gone + back;
      };
    }, curve.swing),
  );
}

/**
 * The periods, in seconds, of the two noises a segment's stray from the
 * wheel's shared turn rides on. Primes, as every loop's default period is,
 * and none a multiple of another's: a session's loops never come back round
 * to a state they have shown, within any sitting — the first return of the
 * wheel alone is after the product of its three periods.
 */
const STRAY_PERIODS = [211, 337] as const;

/** How far a segment may stray from the shared turn at swing 1, in degrees: half a turn — fully apart. */
const STRAY = 180;

/** The element's own color a slot of `pair` shows, by hex: never the terminal's, whatever its hex (`Drawn.colors`). */
const ownColor = (colors: ReadonlySet<string>, pair: Pair, side: Side): string | undefined =>
  !pair.terminal[side] && colors.has(pair[side].hex) ? pair[side].hex : undefined;

/**
 * The segments `drawn` draws, as the seed each color of each cell turns at: a
 * segment is a region of adjacent cells — beside or above one another — of
 * one color of the element's own, each cell carrying it as its ground or,
 * on the terminal's ground, as its ink, read off `Drawn.all` once a frame.
 * So a panel's ground is one segment whatever words lie on it, a blank
 * carrying the ink keeps a styled paragraph one segment across its spaces
 * and lines, a caption in a bar's color written under the bar turns with
 * it, and a blank in the terminal's ink splits a segment. A seam a separator
 * drew is in none, since its colors are its neighbours' edges: each color
 * of a seam cell turns with the region of that color past the seam on
 * either side — a two-cell rail reads past its other cell — so a powerline
 * cap keeps the color of the cell it caps, a custom separator's handed cap
 * included. A seam's color no region beside it carries — a neighbour's edge
 * the frame does not show — is a region of its own, the seam cells it
 * colors. Any other cell's colors turn with the region covering it: a
 * letter in a neighbour's fill color is a word, not a cap.
 *
 * A region is named by its color and how many regions of that color start
 * before it, in the order the element draws them — a seam's own regions
 * after every other — never by its columns, and its seed is the element's
 * for that name (`Drawn.seed`). So a region that grows along its row renames
 * none, nor does one of another color appearing or leaving, unless that
 * joins two regions of one color into one or parts one into two: two runs
 * of a fill with nothing between them are one segment. A region is renamed
 * only when the count of its color's regions starting before it changes —
 * one appearing, leaving, joining or parting before it, or, over more than
 * one row, one growing up past the row it starts on.
 *
 * [LAW:single-enforcer] Every color of every listed cell is given its region
 * here, once a frame, so a seed has one rule; a cell `Drawn.all` does not
 * list has none, and asking for one is an error.
 */
function segmentsOf(drawn: Drawn): (cell: EffectCell, hex: string) => number {
  const { colors } = drawn;
  const at = (row: number, col: number): string => `${row}:${col}`;
  const listed = drawn.all();
  // Every column a region covers and its color, indexed by both: a listed
  // cell's first, in walk order, then a seam's colors that are regions of their own.
  const covered: { readonly row: number; readonly col: number; readonly hex: string }[] = [];
  const index = new Map<string, number>();
  const cover = ({ row, col, width }: ListedCell, hex: string): number => {
    const first = covered.length;
    for (let c = col; c < col + width; c++) {
      index.set(`${at(row, c)} ${hex}`, covered.length);
      covered.push({ row, col: c, hex });
    }
    return first;
  };
  // The covered column each color a handed cell is asked for turns with: a
  // seam's by its place and the color, any other cell's by its place.
  const seats = new Map<string, number>();
  for (const cell of listed.filter(({ seam }) => !seam)) {
    // The color a cell is a region of: its own ground, else on the terminal's ground its own ink.
    const hex = ownColor(colors, cell.pair, "bg") ?? ownColor(colors, cell.pair, "fg");
    if (hex !== undefined) seats.set(at(cell.row, cell.col), cover(cell, hex));
  }
  const seams = new Set(listed.filter(({ seam }) => seam).flatMap(({ row, col, width }) => Array.from({ length: width }, (_, i) => at(row, col + i))));
  // The column past the seam from `col` in `step`'s direction: where the region a seam's color turns with lies.
  const pastSeam = (row: number, col: number, step: -1 | 1): number => {
    let past = col;
    while (seams.has(at(row, past))) past += step;
    return past;
  };
  // Each color a seam cell shows, once per place: a seam and the unseen
  // neighbour listed at its cell (`Drawn.all`) may share one, and that is one seat.
  const seamColors = new Map(
    listed.filter(({ seam }) => seam).flatMap((cell) => SIDES.flatMap((side) => ownColor(colors, cell.pair, side) ?? []).map((hex): [string, { cell: ListedCell; hex: string }] => [`${at(cell.row, cell.col)} ${hex}`, { cell, hex }])),
  );
  for (const [seat, { cell, hex }] of seamColors) {
    const beside = [pastSeam(cell.row, cell.col - 1, -1), pastSeam(cell.row, cell.col + cell.width, 1)].map((col) => index.get(`${at(cell.row, col)} ${hex}`)).find((i) => i !== undefined);
    seats.set(seat, beside ?? cover(cell, hex));
  }
  // Union-find over the covered columns: two of one color beside or above one another are one region.
  const parent = covered.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  covered.forEach(({ row, col, hex }, i) => {
    for (const j of [index.get(`${at(row, col - 1)} ${hex}`), index.get(`${at(row - 1, col)} ${hex}`)]) {
      if (j !== undefined) parent[find(i)] = find(j);
    }
  });
  // Each region's seed, named as its first column is reached: its color, and how many of that color started before it.
  const before = new Map<string, number>();
  const seeds = new Map<number, number>();
  covered.forEach(({ hex }, i) => {
    const root = find(i);
    if (seeds.has(root)) return;
    const nth = before.get(hex) ?? 0;
    before.set(hex, nth + 1);
    seeds.set(root, drawn.seed(`${hex}:${nth}`));
  });
  return (cell, hex) => {
    const seat = seats.get(cell.seam ? `${at(cell.row, cell.col)} ${hex}` : at(cell.row, cell.col));
    if (seat === undefined) throw new Error(`wheel: the cell at row ${cell.row}, column ${cell.col} was handed in ${hex}, but Drawn.all lists no such cell`);
    return seeds.get(find(seat))!;
  };
}

/**
 * The wheel, as the color of daylight going round: every hue turning the whole
 * way round once a period — far too slowly to be seen moving, so a glance
 * sees a steady palette and an hour's absence a different one — each
 * segment of the element (`segmentsOf`) at its own pace. Swing: how far the
 * segments stray from one another, 0–1, 1 being half a turn apart. A segment
 * keeps its own pace, not its color's, so two regions of one fill turn
 * apart, and the words on it and the seams beside it turn with it. A
 * segment's stray is slow noise at its seed, at `STRAY_PERIODS` in time, so
 * the row never shows one spread of hues twice, and the seed names the
 * segment rather than where it sits, so its pace goes with it wherever a
 * layout moves it. Only the stray reads the seed: a seed in the shared turn
 * would step a renamed segment by `360·t·Δ/P`, without bound in `t`.
 * A color keeps its luminance as it turns (`hueTurned`), so every pair of
 * words reads at the contrast it rested at; at 256 colors a turned color
 * lands on a color the depth writes, one that keeps every pair of words it
 * is drawn in at its floor (`floorOf`) — its resting contrast or WCAG AA,
 * whichever is lower — as `shares` keeps the light's (`turnedBounds`). The
 * turn only happens to the element's own colors (`Drawn.colors`), never the
 * terminal's. On a sixteen-color terminal nothing turns (`staticWhereUnchanged`).
 */
export function wheel(curve: Curve, z: number): Effect {
  requireCurve(curve);
  requireZ("wheel", z);
  const P = curve.seconds;
  // A segment's stray at its seed. The seed is spread over a whole period
  // of two of the noise's axes (`NOISE_PERIOD`): its leading digits across
  // `y`, the next across `z`. Noise is alike only within about a unit, so
  // two segments pace alike only where both coordinates are that close,
  // about one pair in sixteen thousand, where one axis would make it one in
  // a hundred; and a sample all but never falls on a lattice line along `t`,
  // where it would read zero at every multiple of the period. The second
  // noise is read half a period along `y`, another part of the field.
  const stray = (seed: number, t: number): number => {
    const y = seed * NOISE_PERIOD;
    const w = z + ((y * NOISE_PERIOD) % NOISE_PERIOD);
    return noise(t / STRAY_PERIODS[0], y, w) + 0.5 * noise(t / STRAY_PERIODS[1], y + NOISE_PERIOD / 2, w);
  };
  // Measured from where it stood at the start, as pulse's wander is, so the
  // first frame turns nothing and the second has turned only a frame's worth.
  const turned = (seed: number, t: number): number => (360 * t) / P + curve.swing * STRAY * ((stray(seed, t) - stray(seed, 0)) / 1.5);
  // Where a segment's turn stands on the grid of `TURN_STEPS` steps a
  // degree, wrapped to one turn: the angle its colors are turned by.
  const stepOf = (seed: number, t: number): number => {
    const step = Math.round(wrapDegrees(turned(seed, t)) * TURN_STEPS);
    return step === 360 * TURN_STEPS ? 0 : step;
  };
  // A turned color's bounds rest on what a frame draws, never on `t`: settled
  // once for each, and with them every color turned within them, by the color
  // the cell was handed and the step it is turned to — what `choose` reads,
  // so a color a frame turns to a step an earlier frame turned it to is
  // looked up.
  const settled = new WeakMemo<Memo<{ readonly bounds: ReadonlyMap<string, Bounds>; readonly turns: Memo<Memo<Memo<ColorRgba, number>, string | number>> }>, TerminalColors>();
  return staticWhereUnchanged(SIDES, ({ colors }) => colors, (drawn) => {
    const { colors, fills, depth, terminal } = drawn;
    // Whether a slot shows one of the element's colors.
    const own = (pair: Pair, side: Side): boolean => ownColor(colors, pair, side) !== undefined;
    // The color an own color is bounded with, under which its bounds are
    // kept: itself if a fill or beside no own color, else the ground beside
    // it. Where it turns is `segmentsOf`'s, not this.
    const boundWith = (color: ColorRgba, other: ColorRgba, theirs: boolean): string => (fills.has(color.hex) || !theirs ? color.hex : other.hex);
    // The bounds a color turns within, by the color it is bounded with: one
    // bound for every place a frame writes it at; none for a side that does
    // not turn.
    const boundsKey = (pair: Pair, side: Side): string | undefined => {
      const other = side === "fg" ? "bg" : "fg";
      return own(pair, side) ? `${pair[side].hex} ${boundWith(pair[side], pair[other], own(pair, other))}` : undefined;
    };
    const { bounds, turns } = settled.get(terminal, () => new Memo()).get(drawnKey(drawn), () => ({ bounds: turnedBounds(drawn.pairs, depth, boundsKey), turns: new Memo() }));
    // Each pair's bounds key on each side, worked out once a pair: every cell of a segment is handed its one pair.
    const keys = new WeakMemo<Readonly<Record<Side, string | undefined>>, Pair>();
    // 256 colors writes a turned color as one it has an index for; truecolor
    // as one of the two either side of its luminance.
    const indexed = measuredIndexed(depth, terminal);
    // Where each cell's colors turn, read off the frame's listing once.
    const seedAt = segmentsOf(drawn);
    // The bounds are measured from the color the element drew; a layer
    // beneath may have lit it, so they travel with it, and a lit color
    // turns round its own luminance rather than snapping back unturned.
    const choose = (color: ColorRgba, rested: ColorRgba, key: string, step: number): ColorRgba => {
      const turn = hueTurned(color, step / TURN_STEPS);
      const { lo, hi } = bounds.get(key) ?? UNBOUNDED;
      const lit = stop(color) - stop(rested);
      return nearestWithin(turn.looks, color, depth === ColorDepth.TRUECOLOR ? turn.either.map(measured) : indexed, { lo: lo + lit, hi: hi + lit });
    };
    return Animation.continuous((t): EffectFrame => {
      // Each segment's step, once a frame.
      const steps = new Map<number, number>();
      const stepAt = (seed: number): number => steps.get(seed) ?? steps.set(seed, stepOf(seed, t)).get(seed)!;
      return (shown, cell) => {
        const { pair } = cell;
        const key = keys.get(pair, () => ({ fg: boundsKey(pair, "fg"), bg: boundsKey(pair, "bg") }));
        // [LAW:one-source-of-truth] A color is turned once for its bounds, the color it was handed and its step, wherever it falls.
        const turn = (side: Side): ColorRgba => {
          const bound = key[side];
          if (bound === undefined) return shown[side];
          const step = stepAt(seedAt(cell, pair[side].hex));
          return turns.get(bound, () => new Memo()).get(colorKey(shown[side]), () => new Memo()).get(step, () => choose(shown[side], pair[side], bound, step));
        };
        return { ...shown, fg: turn("fg"), bg: turn("bg") };
      };
    });
  });
}

/**
 * How finely the wheel's turn is drawn: steps of a degree. A segment's colors
 * are turned by its angle rounded to the nearest step, so a color the wheel
 * turns is a lookup by the step, which frames share, rather than a search
 * at an angle no two frames share. What that moves: at any instant a turned
 * color is the one the exact angle gives within half a step of it, so a
 * color's change from one 8-bit value to the next arrives at most half a
 * step of turn early or late.
 */
const TURN_STEPS = 16;

/** `degrees` wrapped into [0, 360). */
const wrapDegrees = (degrees: number): number => ((degrees % 360) + 360) % 360;

/** A color turned round the hue circle at its luminance (`hueTurned`). */
interface Turned {
  /** The turned color, the nearest written stands in for. */
  readonly looks: ColorRgba;
  /** The 8-bit colors of the turned hue either side of the luminance, darker first. */
  readonly either: readonly ColorRgba[];
}

/**
 * `color` turned `degrees` round the hue circle at its own relative
 * luminance, and at its own chroma where the gamut has it. WCAG contrast is
 * a ratio of luminances, so a pair of colors each turned this way reads at
 * the contrast it did; one turned at its OKLCH lightness instead does not,
 * since equal lightness is not equal luminance across hues. The lightness
 * is found by bisection, as `ensureContrastToward` finds one, and 8-bit
 * rounding lands the luminance between two colors, so both are kept. At 0
 * degrees the color itself, exactly: an OKLCH round trip can land a step
 * off (`touchedAt`).
 */
function hueTurned(color: ColorRgba, degrees: number): Turned {
  return degrees === 0 ? { looks: color, either: [color] } : atLuminance(color, degrees, relativeLuminance(color));
}

/** `color` with its chroma taken out. */
function greyOf(color: ColorRgba): ColorRgba {
  const { l, h, alpha } = Oklch.fromRgba(color);
  return new Oklch(l, 0, h, alpha).toRgba();
}

/** `color` turned `degrees` round the hue circle and brought to `luminance`: the two 8-bit colors either side of it. */
function atLuminance(color: ColorRgba, degrees: number, luminance: number): Turned {
  const from = Oklch.fromRgba(color);
  const at = Oklch.along(from.c, from.h + degrees, from.alpha);
  // Each end's color is kept from the step that moved the end there, so none is drawn twice.
  let [dim, bright] = [0, 1];
  let [dimColor, brightColor]: (ColorRgba | undefined)[] = [undefined, undefined];
  for (let i = 0; i < 24; i++) {
    const mid = (dim + bright) / 2;
    const color = at(mid);
    if (relativeLuminance(color) < luminance) [dim, dimColor] = [mid, color];
    else [bright, brightColor] = [mid, color];
  }
  const lit = brightColor ?? at(bright);
  return { looks: lit, either: [dimColor ?? at(dim), lit] };
}

/**
 * Where a color sits on WCAG's contrast scale: the log of its contrast with
 * black. Two colors' contrast ratio is `exp` of the gap between their
 * stops, so a contrast to keep is a distance a color may move.
 */
const stop = (color: ColorRgba): number => Math.log(contrastRatio(color, new ColorRgba(0, 0, 0)));

/** Where a color's luminance may land, as `stop`: none is bounded until a pair bounds it. */
interface Bounds {
  readonly lo: number;
  readonly hi: number;
}
const UNBOUNDED: Bounds = { lo: -Infinity, hi: Infinity };
/** Bounds that admit no turn: the color is written as it rests. */
const STILL: Bounds = { lo: Infinity, hi: -Infinity };

/**
 * The widest 8-bit rounding parts `hueTurned`'s two colors, in stops. They
 * are one point of the hue rounded two ways, so they differ by at most a
 * step in each channel, and a channel of a color that dark or light can
 * take a step only so large: worst near a luminance of 0.05, at 3.03% of
 * contrast. Bounds at least this wide admit one of the two whatever the
 * hue; narrower, a color would turn at some hues and snap back to rest at
 * the next, so it holds still.
 */
const ROUNDING_GAP = Math.log(1.031);

/**
 * How far each turned color's luminance may land from the one it rests at,
 * keyed as `turnedAs` keys each side of a pair — none for a side that holds
 * still — so that every pair of `pairs` reads at its floor (`floorOf`) at
 * `depth` however each of its colors lands within its bounds. Bounds
 * narrower than `ROUNDING_GAP` are `STILL`.
 *
 * A pair's contrast to spare above its floor, as a gap between stops, is
 * shared out evenly between its sides that turn: the lighter may land that
 * much darker, the darker that much lighter, and never further. So a color
 * bounded once for every pair it is drawn in is bounded by each of them at
 * once, and every way a frame writes it — the wheel turns it at each place
 * it falls — lands within them. A pair whose floor is 1:1 holds however it
 * is drawn, and bounds nothing.
 */
function turnedBounds(pairs: readonly Pair[], depth: ColorDepth, turnedAs: (pair: Pair, side: Side) => string | undefined): ReadonlyMap<string, Bounds> {
  const bounds = new Map<string, Bounds>();
  for (const pair of pairs.filter((pair) => floorOf(pair, depth) > 1)) {
    const spare = Math.log(contrastRatio(pair.fg, pair.bg)) - Math.log(floorOf(pair, depth));
    const share = spare / SIDES.filter((side) => turnedAs(pair, side) !== undefined).length;
    for (const side of SIDES) {
      const key = turnedAs(pair, side);
      if (key === undefined) continue;
      const [mine, theirs] = [stop(pair[side]), stop(pair[side === "fg" ? "bg" : "fg"])];
      const { lo, hi } = bounds.get(key) ?? UNBOUNDED;
      bounds.set(key, mine >= theirs ? { lo: Math.max(lo, mine - share), hi } : { lo, hi: Math.min(hi, mine + share) });
    }
  }
  return new Map([...bounds].map(([key, { lo, hi }]) => [key, hi - lo < ROUNDING_GAP ? STILL : { lo, hi }]));
}

/** A color a turn may be written as, with what `nearestWithin` reads of it. */
interface Measured {
  readonly color: ColorRgba;
  readonly looks: Oklch;
  readonly stop: number;
}
const measured = (color: ColorRgba): Measured => ({ color, looks: Oklch.fromRgba(color), stop: stop(color) });

/** `ColorSpec.indexed`'s colors, measured once for each terminal and depth. */
const measuredMemo = new WeakMemo<readonly Measured[], readonly (readonly [ColorSpec, ColorRgba])[]>();
function measuredIndexed(depth: ColorDepth, terminal: TerminalColors): readonly Measured[] {
  return measuredMemo.get(ColorSpec.indexed(depth, terminal), (indexed) => indexed.map(([, color]) => measured(color)));
}

/**
 * The color that looks nearest `color` (OKLab's ΔE): `rest`, or one of
 * `candidates` whose luminance is within `bounds`. `rest` is what the bounds
 * are measured from, so it is always offered; ties go to it, then to the
 * earlier.
 */
function nearestWithin(color: ColorRgba, rest: ColorRgba, candidates: readonly Measured[], { lo, hi }: Bounds): ColorRgba {
  return nearestOf(color, [measured(rest), ...candidates.filter(({ stop }) => stop >= lo && stop <= hi)])!.color;
}

/** Of `offered`, the one that looks nearest `color` (OKLab's ΔE), ties to the earlier; none when nothing is offered. */
function nearestOf(color: ColorRgba, offered: readonly Measured[]): Measured | undefined {
  const looks = Oklch.fromRgba(color);
  let best: [Measured, number] | undefined;
  for (const candidate of offered) {
    const apart = looks.deltaE(candidate.looks);
    if (best === undefined || apart < best[1]) best = [candidate, apart];
  }
  return best?.[0];
}

/** What a stop's float arithmetic can cost: a pair at its floor sits exactly on its bound. */
const MEASURE = 1e-9;

/**
 * The stops a color written at `depth` can land on: everything between black
 * and white in truecolor, and otherwise what the depth has an index for, so a
 * sixteen-color terminal's reach is its slots.
 */
function reachOf(depth: ColorDepth, terminal: TerminalColors): readonly [bottom: number, top: number] {
  return depth === ColorDepth.TRUECOLOR ? [0, Math.log(21)] : extent(measuredIndexed(depth, terminal).map((candidate) => candidate.stop));
}

/**
 * Where each ground of `pairs` may land so that every ink drawn on it keeps
 * room to read on the side of it the ink rested on: a light ink caps its ground
 * at the floor below the lightest the depth writes, a dark one bars it from the
 * floor above the darkest. Where a ground rests is always within: a depth also
 * writes the terminal's own color, which at sixteen colors lies past its
 * terminal's reach, and a ground no layer moved comes back as it was. These are
 * what the depth's reach leaves, so a ground any one effect moves is inside them.
 */
function groundBounds(pairs: readonly Pair[], depth: ColorDepth, terminal: TerminalColors): ReadonlyMap<string, Bounds> {
  const [bottom, top] = reachOf(depth, terminal);
  const bounds = new Map<string, Bounds>();
  for (const pair of pairs) {
    const [gap, rests] = [Math.log(floorOf(pair, depth)), stop(pair.bg)];
    const { lo, hi } = bounds.get(pair.bg.hex) ?? UNBOUNDED;
    bounds.set(pair.bg.hex, stop(pair.fg) >= rests ? { lo, hi: Math.min(hi, Math.max(rests, top - gap)) } : { lo: Math.max(lo, Math.min(rests, bottom + gap)), hi });
  }
  return bounds;
}

/**
 * Several effects on one element, as one effect: each layer is handed the look
 * the one before it left and the same cell, so later layers are on top, and each
 * recognises a cell by what the element drew (`EffectCell.pair`), never by the
 * color it is handed. A hue a layer turned onto another of the element's
 * colors is not mistaken for it, and turns once. It changes when the soonest
 * layer does, and with no layers it leaves every cell as drawn.
 *
 * Every word reads at its floor (`floorOf`), whatever the layers did and in
 * whatever order. Each loop proves that for colors as the element drew them,
 * and a color another layer moved voids the proof: light lands at another
 * luminance on a turned hue. So once the layers have moved a cell, its ground
 * lands where its inks can still read (`groundBounds`), a function of the color
 * alone so one fill stays one fill, and an ink that does not read on it slides
 * to the luminance that does, on the side of the ground it stands on while that
 * side has room. A layer that takes an ink across its ground crosses it here too:
 * nothing reads at the crossing, so the word jumps it. [LAW:single-enforcer]
 * Both are measured as `Effected` writes them, and both hand back what they were
 * given where it already holds, so a layer that proved its own floor is drawn as
 * it would be alone. A frame that takes a ground past its bounds is the one
 * exception, whatever its ink reads: a swap of ink and ground lands at the floor,
 * since a bound cannot ask what one cell's ink does without splitting a fill.
 * The floor outranks a color being the terminal's: a terminal
 * ink is moved here where a ground under it left it unreadable. The rule is the
 * same for one layer as for five: a veil (`veiled`, or a transition's `effect`)
 * stops at the floor here, so a transition goes in an `Effected` around this
 * one, as a lifecycle places it.
 */
export function layered(...effects: readonly Effect[]): Effect {
  // What a frame's pairs settle — where each ground may land, and where each
  // pair a layer moved to some colors lands — kept for every frame drawing
  // those pairs, so a pair moved to colors an earlier frame moved it to lands
  // by lookup. [LAW:one-source-of-truth] A landing is a function of the pair,
  // the colors and what the frame draws, never of the frame.
  const settled = new WeakMemo<Memo<{ readonly grounds: ReadonlyMap<string, Bounds>; readonly landed: Memo<Memo<Memo<CellColors, string | number>, string | number>> }>, TerminalColors>();
  return (drawn) => {
    const { depth, terminal } = drawn;
    const { grounds, landed } = settled.get(terminal, () => new Memo()).get(drawnKey(drawn), () => ({ grounds: groundBounds(drawn.pairs, depth, terminal), landed: new Memo() }));
    const words = new Set(drawn.pairs.map(pairKey));
    const offered = depth === ColorDepth.TRUECOLOR ? undefined : measuredIndexed(depth, terminal);
    // `color` as itself if it is within the first of `bounds`, else the nearest
    // color the depth writes there, else the same of the next; as itself where
    // none has any. In truecolor that is its hue at the bound's luminance, or a
    // grey there: a color keeps its chroma only so near black or white, and a
    // bound may be at either. `rested` is always offered, since a depth also
    // writes the terminal's own color, which it has no index for, and the
    // color a pair rested in is the one a bound was measured from.
    const landing = (color: ColorRgba, rested: ColorRgba, ...bounds: readonly Bounds[]): ColorRgba => {
      const at = stop(color);
      for (const { lo, hi } of bounds) {
        const inside = (stop: number): boolean => stop >= lo - MEASURE && stop <= hi + MEASURE;
        if (inside(at)) return color;
        const aim = 0.05 * Math.exp(Math.min(hi, Math.max(lo, at))) - 0.05;
        const found = nearestOf(color, [measured(rested), ...(offered ?? [color, greyOf(color)].flatMap((from) => atLuminance(from, 0, aim).either.map(measured)))].filter(({ stop }) => inside(stop)));
        if (found !== undefined) return found.color;
      }
      return color;
    };
    const floored = (pair: Pair, moved: CellColors): CellColors => {
      // [LAW:single-enforcer] Every measure below reads the colors as `Effected`
      // writes them: rounded to the depth, and a translucent one laid on what is
      // beneath it, so a color that passes here cannot draw as one that fails.
      const ground = landing(Effected.shows(pair, moved, depth, terminal).bg, pair.bg, grounds.get(pair.bg.hex) ?? UNBOUNDED);
      const { fg } = Effected.shows(pair, { fg: moved.fg, bg: ground }, depth, terminal);
      const floor = floorOf(pair, depth);
      if (!words.has(pairKey(pair)) || contrastRatio(fg, ground) >= floor) return { fg, bg: ground };
      const gap = Math.log(floor);
      const [above, below]: readonly Bounds[] = [{ lo: stop(ground) + gap, hi: Infinity }, { lo: -Infinity, hi: stop(ground) - gap }];
      // The side it stands on, not the one it rested on: a painter's ink may
      // stand across the ground, and aiming it back would strobe it there and
      // back each time a move took it under the floor.
      const [near, far] = stop(fg) >= stop(ground) ? [above, below] : [below, above];
      return { fg: landing(fg, pair.fg, near!, far!), bg: ground };
    };
    return Animation.map(Animation.all(effects.map((effect) => effect(drawn))), (frames): EffectFrame => (look, cell) => {
      const moved = frames.reduce((under, frame) => frame(under, cell), look);
      const colors = landed.get(pairKey(cell.pair), () => new Memo()).get(colorKey(moved.fg), () => new Memo()).get(colorKey(moved.bg), () => floored(cell.pair, moved));
      return { ...moved, ...colors };
    });
  };
}

/** One step of a signal: the ink it draws, and how long it is held, in seconds. */
export interface ColorStep {
  readonly color: ColorRgba;
  readonly seconds: number;
}

/**
 * A signal: every cell's ink stepping through `steps`' colors on a step sequence,
 * one color a step, looping, for the time it is handed — a gauge's
 * chevrons in bright changing colors. The ground is left as the cell draws
 * it, and the words stay legible on it: each step's ink is written as the
 * color nearest the step's (OKLab's ΔE) that the depth draws and that
 * reads on the cell's ground, as `Effected` writes it, at the cell's floor
 * (`floorOf`) — its resting contrast or `LEGIBLE`, whichever is lower, the
 * floor every loop here keeps. In truecolor that is the step itself, or its
 * hue and chroma at the lightness nearest it that reaches the floor
 * (`ensureContrast`, the one slide a template's `ensureContrast` makes too);
 * below truecolor, the nearest of the colors the depth has an index for, so on a
 * sixteen-color terminal it steps from slot to slot, the one effect here
 * that does (`staticWhereUnchanged`). A cell whose ground no offered color reads
 * on keeps the ink it rested in.
 *
 * The search is settled once for each ground and step — below truecolor,
 * which colors read on a ground once for that ground — so a frame
 * inside a step redoes none, and nor does a later pass of the step sequence: at sixty
 * frames a second a one-second step is sixty identical frames, and the
 * frame changes when the step sequence does: the signal is the step sequence mapped to inks.
 * [LAW:no-ambient-temporal-coupling] The step sequence is `core/easing.ts`'s, and
 * nothing here reads a clock.
 */
export function steppedInk(steps: readonly ColorStep[]): Effect {
  const rhythm = stepSequence(steps.map((step) => step.seconds));
  // A copy, as `stepSequence` keeps of the steps: what the signal plays stays what
  // `steps` said whatever the caller does to its array.
  const inks = steps.map((step) => step.color);
  const legible = legibleInks();
  return (drawn) => {
    const inkOn = legible(drawn);
    return Animation.map(rhythm, (i): EffectFrame => {
      const step = inks[i]!;
      return (look, { pair }) => ({ ...look, fg: inkOn(step, pair) });
    });
  };
}

/**
 * `legibleInk` for the frame `Drawn` describes, of an ink on a cell's pair:
 * settled once for each terminal, depth, pair and ink, so a frame drawing
 * what an earlier one drew redoes no search. [LAW:single-enforcer] Every
 * effect that writes an ink of the caller's choosing writes it through
 * here — `steppedInk`'s steps and `gradient`'s ramp alike — so none of them
 * leaves a word unreadable. Below truecolor which of the depth's colors
 * read on a pair does not depend on the ink, so it is settled once for each
 * pair: a ramp, whose every frame offers inks no frame offered before,
 * then costs a nearest-color scan a cell, not a contrast test of the whole
 * palette.
 */
function legibleInks(): (drawn: Drawn) => (ink: ColorRgba, pair: Pair) => ColorRgba {
  const settled = new WeakMemo<{ readonly inks: Memo<ColorRgba>; readonly readable: Memo<readonly Measured[]> }, TerminalColors>();
  return ({ depth, terminal }) => {
    const memo = settled.get(terminal, () => ({ inks: new Memo(), readable: new Memo() }));
    return (ink, pair) => {
      const key = `${depth} ${pairKey(pair)}`;
      const legibleOf = (offered: readonly Measured[]): readonly Measured[] => legibleAmong(pair, offered, depth, terminal);
      return memo.inks.get(`${key} ${ink.hex}`, () => {
        const offered =
          depth === ColorDepth.TRUECOLOR
            ? legibleOf([ink, ensureContrast(ink, pair.bg, floorOf(pair, depth))].map(measured))
            : memo.readable.get(key, () => legibleOf(measuredIndexed(depth, terminal)));
        return nearestOf(ink, offered)?.color ?? pair.fg;
      });
    };
  };
}

/**
 * Of `offered`, the colors that read on `pair`'s ground at `pair`'s floor,
 * as `Effected` writes them (`shows`). [LAW:one-source-of-truth] Measured the
 * way `shares` and `wheel` measure: the written colors, at the catalogue's
 * floor. An ink none of them is nearest stays `pair`'s own.
 */
function legibleAmong(pair: Pair, offered: readonly Measured[], depth: ColorDepth, terminal: TerminalColors): readonly Measured[] {
  const floor = floorOf(pair, depth);
  return offered.filter(({ color }) => {
    const shown = Effected.shows(pair, { fg: color, bg: pair.bg }, depth, terminal);
    return contrastRatio(shown.fg, shown.bg) >= floor;
  });
}

/**
 * A text attribute turned on and off on a step sequence: each pass, the cell as its
 * element drew it for `off` seconds, then with `attribute` on for `on`.
 */
export interface Blink {
  readonly attribute: keyof CellAttributes;
  readonly off: number;
  readonly on: number;
}

/**
 * `spec.attribute` blinking: off, the cell as drawn, so that step's frame is
 * the identity and writes the element's own bytes; on, the attribute set.
 * It changes when its step sequence does, at a step's end, and never between.
 * A blink and a bold pulse are this one function at two specs
 * (`ATTRIBUTE_DEFAULTS`) [LAW:one-type-per-behavior].
 */
export function blink({ attribute, off, on }: Blink): Effect {
  const rhythm = stepSequence([off, on]);
  const frames: readonly EffectFrame[] = [(look) => look, (look) => ({ ...look, attributes: turnedOn(look.attributes, attribute) })];
  return () => Animation.map(rhythm, (i) => frames[i]!);
}

/**
 * `attributes` with `name` on. An underline on is a kind: the one the cell
 * already draws, so a curly one blinks curly, or a single one.
 */
function turnedOn(attributes: CellAttributes, name: keyof CellAttributes): CellAttributes {
  return name === "underline"
    ? { ...attributes, underline: attributes.underline || "single" }
    : { ...attributes, [name]: true };
}

/** The names of the effects that move an attribute. */
export type AttributeLoopName = "blink" | "boldPulse";

/**
 * Each attribute effect's spec: a blink hides the words for half of each
 * second, as a terminal's own blink does, and a bold pulse holds them bold
 * for the last three tenths of each second.
 */
export const ATTRIBUTE_DEFAULTS = {
  blink: { attribute: "conceal", off: 0.5, on: 0.5 },
  boldPulse: { attribute: "bold", off: 0.7, on: 0.3 },
} as const satisfies Readonly<Record<AttributeLoopName, Blink>>;

/**
 * What a catalogue effect is made for: the element it is drawn on, at `z` in
 * the noise, so two elements under one effect drawn from noise do not move in
 * lockstep. An effect on a step sequence alone (a blink) draws no noise, and keeps
 * every element in step, as a terminal's own blink does. How
 * wide the element is, the effect reads off each frame (`Drawn.cells`).
 */
export interface EffectTarget {
  readonly z: number;
}

/** The names of the loops that light an element's colors, each casting its light in `LOOP_LIGHTS`. */
export type LightLoopName = "shimmer" | "pulse" | "sparkle" | "tide" | "ember" | "dapple";

/** The names of the effects that loop: those that light, and the wheel, which turns hues. */
export type LoopName = LightLoopName | "wheel";

/** The names of the effects that run once. */
export type TransitionName = "fade" | "dissolve";

/**
 * Every effect in the catalogue by its name in `EFFECT_CURVES`, each made the
 * one way: for an element, at its signed-off curve unless handed another,
 * with the light and the width it was signed off with. A loop comes lit on
 * the element's own colors (`onColors`); a transition comes as itself, to
 * be told when it is done. [LAW:types-are-the-program] Keyed by the two
 * name types, which `EFFECT_CURVES` is held to as well: a curve signed off
 * does not compile until it is named a loop or a transition, and then not
 * until it has an entry here making one. A picker walking a section's names
 * offers an effect added here with no change of its own.
 */
export const EFFECT_CATALOGUE: {
  readonly loops: Readonly<Record<LoopName, (element: EffectTarget, curve?: Curve) => Effect>>;
  readonly transitions: Readonly<Record<TransitionName, (element: EffectTarget, curve?: Curve) => Transition>>;
  readonly attributes: Readonly<Record<AttributeLoopName, (element: EffectTarget) => Effect>>;
} = {
  loops: {
    shimmer: (element, curve = EFFECT_CURVES.shimmer) => onColors(shimmer(curve, SHIMMER_WIDTH, EFFECT_LIGHTS[LOOP_LIGHTS.shimmer], element.z)),
    pulse: (element, curve = EFFECT_CURVES.pulse) => onColors(pulse(curve, EFFECT_LIGHTS[LOOP_LIGHTS.pulse], element.z)),
    sparkle: (element, curve = EFFECT_CURVES.sparkle) => onColors(sparkle(curve, EFFECT_LIGHTS[LOOP_LIGHTS.sparkle], element.z)),
    wheel: (element, curve = EFFECT_CURVES.wheel) => wheel(curve, element.z),
    tide: (element, curve = EFFECT_CURVES.tide) => onColors(tide(curve, EFFECT_LIGHTS[LOOP_LIGHTS.tide], element.z)),
    ember: (element, curve = EFFECT_CURVES.ember) => onColors(ember(curve, EFFECT_LIGHTS[LOOP_LIGHTS.ember], element.z)),
    dapple: (element, curve = EFFECT_CURVES.dapple) => onColors(dapple(curve, EFFECT_LIGHTS[LOOP_LIGHTS.dapple], element.z)),
  },
  transitions: {
    fade: (element, curve = EFFECT_CURVES.fade) => fadeIn(curve, element.z),
    dissolve: (element, curve = EFFECT_CURVES.dissolve) => dissolveOut(curve, element.z),
  },
  attributes: {
    blink: () => blink(ATTRIBUTE_DEFAULTS.blink),
    boldPulse: () => blink(ATTRIBUTE_DEFAULTS.boldPulse),
  },
};
