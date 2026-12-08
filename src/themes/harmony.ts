import type { ColorRgba } from "../core/color.js";
import { IDENTITY, Oklch } from "../core/oklch.js";
import { pattern } from "../core/pattern.js";
import { ACCENT_KEYS, accentRules, heldAccentText, type At, type Rule } from "./accent-family.js";
import type { AccentRole, Palette, PaletteRole, Shade } from "./palette.js";

/**
 * Harmony hues: an accent hue turned round the OKLCH hue wheel, its lightness
 * and chroma kept, chroma given up only as far as sRGB requires
 * (`Oklch.toRgba`'s bisection), so the hue is the one the formula asked for.
 * A grey accent has no hue to turn, and its harmony hues are that grey.
 *
 * [LAW:one-source-of-truth] The one statement of the harmony names: the types
 * below and the parse read the same `NAMED` table. They are answered by
 * `Palette.get` and never stored, so a palette's roles stay the closed set
 * `PALETTE_ROLES`, and a transposed palette's harmony hues come from its own
 * transposed accents.
 */

/** `count` hues spread evenly across `spread` degrees centred on the complement; the `n`th, counted from 1. */
interface Fan {
  readonly spread: number;
  readonly count: number;
  readonly n: number;
}

// [LAW:one-source-of-truth] The named harmony hues are points on the fan,
// named because they are the common cases — never a second formula.
const NAMED = {
  complement: { spread: 0, count: 1, n: 1 },
  "split-1": { spread: 60, count: 2, n: 1 },
  "split-2": { spread: 60, count: 2, n: 2 },
} as const satisfies Record<string, Fan>;

/** A name and the names its accent's suffixes make of it. */
type Family<H extends string> = H | `${H}${Shade}` | `${H}-muted` | `text-${H}`;

/**
 * A harmony hue of an accent: the hue opposite it, the split complements 30°
 * either side of that (`split-1` the lower angle), or hue `n` of `count`
 * spread evenly across `spread` degrees centred on the complement.
 */
export type HarmonyHue = keyof typeof NAMED | `fan-${number}-${number}-${number}`;

/** A named harmony hue of an accent, with its suffixes: every palette answers each of these. */
export type NamedHarmonyRole = Family<`${AccentRole}-${keyof typeof NAMED}`>;

/**
 * A harmony hue of an accent with that accent's suffixes: `primary-complement`,
 * `secondary-split-1-lighten-2`, `accent-fan-90-4-2-muted`, `text-error-split-2`.
 * A fan's numbers are integers written plainly, 1 ≤ n ≤ count, and a fan of
 * more than one hue spreads over more than 0° and less than a full turn, so no
 * two of its hues meet; a fan of one is the complement. Not a `PaletteRole`:
 * a palette answers these on demand (`Palette.get`) rather than holding them.
 */
export type HarmonyRole = Family<`${AccentRole}-${HarmonyHue}`>;

// An integer written plainly — no sign, no leading zero, no fraction — so
// each number has one spelling.
const INT = "0|[1-9]\\d*";
const HARMONY_NAME = pattern(
  new RegExp(
    `^(?<text>text-)?(?<accent>${ACCENT_KEYS.join("|")})-` +
      `(?:(?<named>${Object.keys(NAMED).join("|")})|fan-(?<spread>${INT})-(?<count>${INT})-(?<n>${INT}))(?<rest>.*)$`,
  ),
);
type HarmonyGroups = { text?: string; accent: AccentRole; named?: keyof typeof NAMED; spread: string; count: string; n: string; rest: string };

/** Each accent's family rules: what a harmony hue's suffixes and `text-` are derived by. */
const FAMILIES: { readonly [A in AccentRole]: Readonly<Partial<Record<PaletteRole, Rule>>> } = {
  primary: accentRules("primary"),
  secondary: accentRules("secondary"),
  accent: accentRules("accent"),
  success: accentRules("success"),
  warning: accentRules("warning"),
  error: accentRules("error"),
};

/** A harmony name, read: which accent it turns, how far, and which member of that accent's family it names. */
export interface Harmony {
  readonly hue: AccentRole;
  /** Degrees round the OKLCH hue wheel from `hue`. */
  readonly turn: number;
  /** The member of `hue`'s family the name asks for (`primary`, `primary-lighten-2`, `text-primary`, …). */
  readonly member: PaletteRole;
}

/**
 * Fan hue `n` = complement − spread/2 + (n−1)·spread/(count−1), written about
 * the fan's middle. A fan of one has its single hue at that middle: its
 * numerator is 0, and `max` keeps the step it multiplies finite.
 */
const turnOf = ({ spread, count, n }: Fan): number => 180 + (n - 1 - (count - 1) / 2) * (spread / Math.max(count - 1, 1));

/** A fan whose hues are each a different hue: more than one spreads over (0°, 360°), so its ends never meet. */
const inRange = ({ spread, count, n }: Fan): boolean =>
  [spread, count, n].every(Number.isSafeInteger) && n >= 1 && n <= count && spread <= 360 && (count === 1 || (spread > 0 && spread < 360));

/**
 * Read `name` as a harmony name, or `undefined` when it is not one: an unknown
 * accent, a harmony that is not complement, split-1, split-2 or a fan in
 * range, or a suffix no member of the accent's family carries.
 * [LAW:parse-dont-validate] The one reading of the names; `Palette.get` is its
 * only caller, and `resolveColorRef` turns its absence into `ColorRefError`.
 */
export function parseHarmony(name: string): Harmony | undefined {
  const groups = HARMONY_NAME.exec(name)?.groups as HarmonyGroups | undefined;
  if (groups === undefined) return undefined;
  const { text = "", accent, named, spread, count, n, rest } = groups;
  const fan: Fan = named === undefined ? { spread: Number(spread), count: Number(count), n: Number(n) } : NAMED[named];
  const member = `${text}${accent}${rest}`;
  // [LAW:one-source-of-truth] The accent's family rules are the list of
  // suffixes a harmony hue takes, so `text-` carries none, as on an accent.
  const inFamily = member === accent || Object.hasOwn(FAMILIES[accent], member);
  return inRange(fan) && inFamily ? { hue: accent, turn: turnOf(fan), member: member as PaletteRole } : undefined;
}

// A miss that reads as an attempt at a harmony name: an accent, then one of
// the harmony words.
const HARMONY_SHAPED = pattern(
  new RegExp(`^(text-)?(${ACCENT_KEYS.join("|")})-(${[...new Set([...Object.keys(NAMED), "fan"].map((word) => word.split("-")[0]))].join("|")})`),
);

/** What a harmony name may be, for a miss that reads as an attempt at one; `""` for any other. */
export function harmonyHint(name: string): string {
  return HARMONY_SHAPED.test(name)
    ? " — a harmony name is <accent>-complement, -split-1, -split-2 or -fan-<spread>-<count>-<n>, its integers written plainly with" +
        " 1 ≤ n ≤ count and, for more than one hue, 0 < spread < 360; it takes the accent's -darken-1…3, -lighten-1…3, -muted or text-"
    : "";
}

/**
 * The colour `harmony` names on `palette`. Its base is `palette`'s accent
 * turned; every other member is that accent's own family rule, read with the
 * base standing where the accent stood and every other role — the background,
 * the grounds its text is held on — the palette's. Its `text-` is held as the
 * accent's is (`heldAccentText`).
 */
export function harmonyColor(palette: Palette, { hue, turn, member }: Harmony): ColorRgba {
  const base = Oklch.fromRgba(palette.get(hue)).applyKey({ ...IDENTITY, hueShift: turn }).toRgba();
  const family = FAMILIES[hue];
  const at: At = (role) => (role === hue ? base : (family[role]?.(at, palette.dark) ?? palette.get(role)));
  return member === `text-${hue}` ? heldAccentText(at, hue) : at(member);
}
