import type { ColorRgba } from "../core/color.js";
import { IDENTITY, Oklch } from "../core/oklch.js";
import { pattern } from "../core/pattern.js";
import { ACCENT_KEYS, accentRules, heldAccentText, type AccentMember, type At, type Rule } from "./accent-family.js";
import type { AccentRole, Palette } from "./palette.js";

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

/** A name and the names an accent's suffixes make of it. */
type Family<H extends string> = H | AccentMember<H>;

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

/** Each accent's family rules: what a harmony hue's suffixes and `text-` are derived by. */
const FAMILIES: { readonly [A in AccentRole]: Readonly<Record<AccentMember<A>, Rule>> } = {
  primary: accentRules("primary"),
  secondary: accentRules("secondary"),
  accent: accentRules("accent"),
  success: accentRules("success"),
  warning: accentRules("warning"),
  error: accentRules("error"),
};

/** The rule `hue`'s family derives `role` by, where `role` is a member of it. */
function familyRule(hue: AccentRole, role: string): Rule | undefined {
  const rules: Readonly<Partial<Record<string, Rule>>> = FAMILIES[hue];
  return Object.hasOwn(rules, role) ? rules[role] : undefined;
}

/** An accent or a member of its family: what a harmony name's suffixes may make of its hue. */
type FamilyRole = AccentRole | AccentMember<AccentRole>;

/** A harmony name, read: which accent it turns, how far, and which member of that accent's family it names. */
export interface Harmony {
  readonly hue: AccentRole;
  /** Degrees round the OKLCH hue wheel from `hue`. */
  readonly turn: number;
  /** The member of `hue`'s family the name asks for (`primary`, `primary-lighten-2`, `text-primary`, …). */
  readonly member: FamilyRole;
}

/** A name read as a harmony name: the hue it names, why it names none, or not written as one at all. */
export type HarmonyRead =
  | { readonly kind: "hue"; readonly harmony: Harmony }
  | { readonly kind: "miss"; readonly reason: string }
  | { readonly kind: "other" };

/**
 * Fan hue `n` = complement − spread/2 + (n−1)·spread/(count−1), written about
 * the fan's middle. A fan of one has its single hue at that middle: its
 * numerator is 0, and `max` keeps the step it multiplies finite.
 */
const turnOf = ({ spread, count, n }: Fan): number => 180 + (n - 1 - (count - 1) / 2) * (spread / Math.max(count - 1, 1));

const FAN_SHAPE = "a fan is fan-<spread>-<count>-<n>";

/**
 * What a fan must be, each with what to say when it is not: every name is
 * read through all of them, a named hue's row included.
 * [LAW:dataflow-not-control-flow] The rules are data; the first one a fan
 * breaks is the reason it names no hue.
 */
const FAN_RULES: ReadonlyArray<readonly [(fan: Fan) => boolean, string]> = [
  [(fan) => [fan.spread, fan.count, fan.n].every(Number.isSafeInteger), `${FAN_SHAPE}, three integers no larger than ${Number.MAX_SAFE_INTEGER}`],
  [({ count, n }) => n >= 1 && n <= count, `${FAN_SHAPE} and n runs from 1 to count`],
  [({ spread }) => spread <= 360, `${FAN_SHAPE} and spread is at most 360`],
  [({ spread, count }) => count === 1 || (spread > 0 && spread < 360), `a fan of more than one hue spreads over more than 0° and less than 360°, so no two of its hues meet`],
];

// An integer written plainly — no sign, no leading zero, no fraction — so
// each number has one spelling.
const PLAIN_INT = pattern(/^(0|[1-9]\d*)$/);

/** The fan a harmony hue word names (`complement`, `split-2`, `fan-90-4-2`), or why it names none. */
function fanOf(word: string): Fan | string {
  if (Object.hasOwn(NAMED, word)) return NAMED[word as keyof typeof NAMED];
  const [head, ...numbers] = word.split("-");
  return head === "fan" && numbers.length === 3 && numbers.every((number) => PLAIN_INT.test(number))
    ? { spread: Number(numbers[0]), count: Number(numbers[1]), n: Number(numbers[2]) }
    : `${JSON.stringify(word)} is not a harmony hue: one of ${Object.keys(NAMED).join(", ")}, or ${FAN_SHAPE}, three integers written plainly`;
}

// A name written as a harmony name: an accent, a harmony word, the pieces that
// follow it up to the first word (a fan's numbers, a split's index), and the rest.
const HARMONY_WORDS: readonly string[] = [...new Set([...Object.keys(NAMED), "fan"].map((name) => name.replace(/-.*$/, "")))];
const HARMONY_NAME = pattern(
  new RegExp(`^(?<text>text-)?(?<accent>${ACCENT_KEYS.join("|")})-(?<word>(?:${HARMONY_WORDS.join("|")})(?:-[^a-z-][^-]*)*)(?<rest>-.*)?$`),
);
type HarmonyGroups = { readonly text?: string; readonly accent: AccentRole; readonly word: string; readonly rest?: string };

/**
 * Read `name` as a harmony name. [LAW:parse-dont-validate] The one reading of
 * the names: `Palette.get` answers the hue it finds, and `resolveColorRef`
 * says why a name written as one names none.
 */
export function readHarmony(name: string): HarmonyRead {
  const groups = HARMONY_NAME.exec(name)?.groups as HarmonyGroups | undefined;
  if (groups === undefined) return { kind: "other" };
  const { text = "", accent, word, rest = "" } = groups;
  const fan = fanOf(word);
  if (typeof fan === "string") return { kind: "miss", reason: fan };
  const broken = FAN_RULES.find(([holds]) => !holds(fan));
  if (broken !== undefined) return { kind: "miss", reason: broken[1] };
  const member = `${text}${accent}${rest}`;
  // [LAW:one-source-of-truth] The accent's family rules are the list of
  // suffixes a harmony hue takes, so `text-` carries none, as on an accent.
  const isMember = (role: string): role is FamilyRole => role === accent || familyRule(accent, role) !== undefined;
  if (!isMember(member)) return { kind: "miss", reason: `a harmony hue takes the suffixes ${accent} takes: ${suffixesOf(accent)}` };
  return { kind: "hue", harmony: { hue: accent, turn: turnOf(fan), member } };
}

/** The suffixes and prefix `accent`'s family carries, as an author writes them. */
const suffixesOf = (accent: AccentRole): string =>
  Object.keys(FAMILIES[accent]).map((role) => (role.startsWith(accent) ? role.slice(accent.length) : role.slice(0, -accent.length))).join(", ");

/** Why `name`, written as a harmony name, names no hue; `""` for any other name. */
export function harmonyHint(name: string): string {
  const read = readHarmony(name);
  return read.kind === "miss" ? ` — as a harmony name: ${read.reason}` : "";
}

/**
 * The color `harmony` names on `palette`. Its base is `palette`'s accent
 * turned; every other member is that accent's own family rule, read with the
 * base standing where the accent stood and every other role — the background,
 * the grounds its text is held on — the palette's. Its `text-` is held as the
 * accent's is (`heldAccentText`).
 */
export function harmonyColor(palette: Palette, { hue, turn, member }: Harmony): ColorRgba {
  const base = Oklch.fromRgba(palette.get(hue)).applyKey({ ...IDENTITY, hueShift: turn }).toRgba();
  const at: At = (role) => (role === hue ? base : (familyRule(hue, role)?.(at, palette.dark) ?? palette.get(role)));
  return member === `text-${hue}` ? heldAccentText(at, hue) : at(member);
}
