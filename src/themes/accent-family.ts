import { type ColorRgba, blendRgb } from "../core/color.js";
import { alphaBlend, contrastFor, ensureContrastToward, shiftLightness } from "./colorMath.js";
import type { AccentRole, PaletteRole, Shade, ShadedRole } from "./palette.js";
import { textFloor } from "./text-on.js";

/**
 * An accent hue's family — its lightness ladder, its muted form and its
 * `text-` colour — and the rungs every shaded role climbs, following Textual's
 * `ColorSystem`. [LAW:one-source-of-truth] The one statement of these rules:
 * `buildPalette` derives a palette's stored accent families from them, and a
 * palette's harmony hues (`harmony.ts`) derive theirs from the very same
 * rules, read with the harmony hue standing where the accent stood.
 *
 * Its own module, rather than `buildPalette`'s, because `Palette` answers
 * harmony names and so must reach these rules, while `buildPalette` builds
 * `Palette`s at run time. [LAW:one-way-deps] At run time this depends on
 * neither: it reads only role *types* from `palette.ts`, so `palette.ts →
 * harmony.ts → here` closes no cycle.
 */

/** Every accent role, the list `AccentRole` is read off. Here, below `palette.ts`, so `harmony.ts` reads it at import with no cycle. */
export const ACCENT_KEYS = ["primary", "secondary", "accent", "success", "warning", "error"] as const;

/** How far a `*-muted` role is blended toward its opposite base role. */
export const MUTED_BLEND = 0.7;
const TEXT_ALPHA = 0.66;
const LADDER_STEP = 0.075;

/** A role's color in the palette being derived. */
export type At = (role: PaletteRole) => ColorRgba;
/** How one role is derived from the roles it reads. */
export type Rule = (at: At, dark: boolean) => ColorRgba;

/** The six rungs around `root`, each `-darken-3`…`-lighten-3` one `LADDER_STEP` apart. */
export function ladder<R extends ShadedRole>(root: R, rung: (step: number) => Rule): Record<`${R}${Shade}`, Rule> {
  const rungs = (["darken", "lighten"] as const).flatMap((direction) =>
    ([1, 2, 3] as const).map((n) => {
      return [`${root}-${direction}-${n}`, rung((direction === "darken" ? -n : n) * LADDER_STEP)];
    }),
  );
  return Object.fromEntries(rungs) as Record<`${R}${Shade}`, Rule>;
}

/** `root`'s ladder: the root moved `LADDER_STEP` of CIE L* per rung. */
export const lightness = <R extends ShadedRole>(root: R): Record<`${R}${Shade}`, Rule> =>
  ladder(root, (step) => (at) => shiftLightness(at(root), step));

/** The roles an accent's family holds besides the accent itself. */
export type AccentMember<A extends AccentRole> = `${A}${Shade}` | `${A}-muted` | `text-${A}`;

/**
 * An accent's family, each rule reading only the accent and `background`:
 * `*-muted` the accent blended 70% toward the background, `text-*` contrast
 * text tinted 66% with the accent — before `heldAccentText` holds it to read.
 */
export function accentRules<A extends AccentRole>(accent: A): Record<AccentMember<A>, Rule> {
  return {
    ...lightness(accent),
    [`${accent}-muted`]: ((at) => blendRgb(at(accent), at("background"), MUTED_BLEND)) as Rule,
    [`text-${accent}`]: ((at) => alphaBlend(at(accent), contrastFor(at("background")), TEXT_ALPHA)) as Rule,
  } as Record<AccentMember<A>, Rule>;
}

/**
 * Text Textual promises legible on several grounds: `color` moved in lightness
 * toward the palette's own text side until it clears its `floor` on each, in turn.
 * The grounds of one palette sit on one side of its text, so a step that clears
 * a later ground loses none of the earlier ones. The last ground is the
 * promise: where no lightness on the text side clears it, the color that does
 * is on the other side, and the earlier grounds are the ones given up. Every
 * bundled palette clears all of them (test/themes/text-on-grounds.test.ts).
 *
 * [LAW:single-enforcer] The one rule for a palette's fixed text, for the
 * palettes derived from a tint and the authored ones alike.
 */
export function heldOn(color: ColorRgba, grounds: readonly ColorRgba[], floor: (ground: ColorRgba) => number, side: ColorRgba): ColorRgba {
  return grounds.reduce((held, ground) => ensureContrastToward(held, ground, floor(ground), side), color);
}

/** The three grounds Textual promises a palette's fixed text reads on, as drawn. */
export const textGrounds = (at: At): ColorRgba[] =>
  (["background", "surface", "panel"] as const).map((role) => at(role).compositeOver(at("background")));

/**
 * `text-<accent>` as the palette hands it out: `at`'s `text-<accent>` held to
 * read on the three grounds and, last, on its own `<accent>-muted`, at the
 * floor `textOn` holds `text-<accent>` to.
 */
export function heldAccentText(at: At, accent: AccentRole): ColorRgba {
  const muted = at(`${accent}-muted`).compositeOver(at("background"));
  return heldOn(at(`text-${accent}`), [...textGrounds(at), muted], () => textFloor(`text-${accent}`), contrastFor(at("background")));
}
