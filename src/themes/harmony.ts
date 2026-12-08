import type { ColorRgba } from "../core/color.js";
import { IDENTITY, Oklch } from "../core/oklch.js";
import { pattern } from "../core/pattern.js";
import { ACCENT_KEYS, accentRules, heldAccentText, type At, type Rule } from "./accent-family.js";
import type { AccentRole, Palette, PaletteRole } from "./palette.js";

/**
 * Harmony hues: an accent hue turned round the OKLCH hue wheel, its lightness
 * and chroma kept, chroma given up only as far as sRGB requires
 * (`Oklch.toRgba`'s bisection), so the hue is the one the formula asked for.
 * A grey accent has no hue to turn, and its harmony hues are that grey.
 *
 * The names (`HarmonyRole` in `palette.ts`) are read here and answered by
 * `Palette.get`, never stored: a palette's roles stay the closed set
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
const NAMED: { readonly [name: string]: Fan } = {
  complement: { spread: 0, count: 1, n: 1 },
  "split-1": { spread: 60, count: 2, n: 1 },
  "split-2": { spread: 60, count: 2, n: 2 },
};

// An integer written plainly — no sign, no leading zero, no fraction — so one
// name is one colour.
const INT = "(0|[1-9]\\d*)";
const HARMONY_NAME = pattern(
  new RegExp(`^(text-)?(${ACCENT_KEYS.join("|")})-(?:(${Object.keys(NAMED).join("|")})|fan-${INT}-${INT}-${INT})(.*)$`),
);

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
 * Fan hue `n` = complement − spread/2 + (n−1)·spread/(count−1). Written about
 * the fan's middle, so a single hue (count 1, whose offset is 0) needs no
 * division by zero to sit on the complement.
 */
const turnOf = ({ spread, count, n }: Fan): number => 180 + (n - 1 - (count - 1) / 2) * (spread / Math.max(count - 1, 1));

const inRange = ({ spread, count, n }: Fan): boolean =>
  [spread, count, n].every(Number.isSafeInteger) && spread <= 360 && count >= 1 && n >= 1 && n <= count;

/**
 * Read `name` as a harmony name, or `undefined` when it is not one: an unknown
 * accent, a harmony that is not complement, split-1, split-2 or a fan in
 * range, or a suffix no member of the accent's family carries.
 * [LAW:parse-dont-validate] The one reading of the names; `Palette.get` is its
 * only caller, and `resolveColorRef` turns its absence into `ColorRefError`.
 */
export function parseHarmony(name: string): Harmony | undefined {
  const match = HARMONY_NAME.exec(name);
  if (match === null) return undefined;
  const [, text = "", accent, named, spread, count, n, rest] = match as unknown as [string, string | undefined, AccentRole, string | undefined, string, string, string, string];
  const fan = named === undefined ? { spread: Number(spread), count: Number(count), n: Number(n) } : NAMED[named]!;
  const member = `${text}${accent}${rest}`;
  // [LAW:one-source-of-truth] The accent's family rules are the list of
  // suffixes a harmony hue takes, so `text-` carries none, as on an accent.
  const inFamily = member === accent || Object.hasOwn(FAMILIES[accent], member);
  return inRange(fan) && inFamily ? { hue: accent, turn: turnOf(fan), member: member as PaletteRole } : undefined;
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
