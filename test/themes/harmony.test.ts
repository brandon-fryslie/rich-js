/**
 * A palette's harmony hues: each accent turned round the OKLCH hue wheel,
 * with its lightness and chroma kept and the accent's suffixes. Answered on
 * demand by `Palette.get`, and so by every path a role name is resolved through.
 */
import { describe, it, expect } from "vitest";
import { createEngine } from "@promptctl/go-template-js";
import { ColorRgba, contrastRatio } from "../../src/core/color.js";
import { IDENTITY, Oklch } from "../../src/core/oklch.js";
import { RichText } from "../../src/core/text.js";
import { paletteFuncs, richTextFuncs } from "../../src/template-bindings/index.js";
import { adjustPalette } from "../../src/themes/adjust.js";
import { BASE_KEYS, PALETTE_ROLES, buildPalette, type BaseColors } from "../../src/themes/buildPalette.js";
import { ColorRefError, resolveColorRef } from "../../src/themes/colorRef.js";
import type { AccentRole, HarmonyRole, Palette } from "../../src/themes/palette.js";
import { getThemePalette, listThemePalettes } from "../../src/themes/registry.js";
import { derivedFrom } from "./derived-palette.js";

const ACCENTS = ["primary", "secondary", "accent", "success", "warning", "error"] as const;
const SUFFIXES = ["-darken-1", "-darken-2", "-darken-3", "-lighten-1", "-lighten-2", "-lighten-3", "-muted"] as const;

/** Each harmony hue and the turn the ticket's formula gives it, stated independently of the code. */
const TURNS: ReadonlyArray<readonly [string, number]> = [
  ["complement", 180],
  ["split-1", 150],
  ["split-2", 210],
  ["fan-0-1-1", 180],
  ["fan-0-3-2", 180],
  ["fan-90-4-1", 135],
  ["fan-90-4-2", 165],
  ["fan-90-4-3", 195],
  ["fan-90-4-4", 225],
  ["fan-120-3-1", 120],
  ["fan-120-3-3", 240],
  ["fan-360-5-1", 0],
  ["fan-360-5-2", 90],
  ["fan-360-5-5", 360],
  ["fan-7-1-1", 180],
];

const registry = listThemePalettes().map((name) => [`${name} (registry)`, getThemePalette(name)] as const);
const derived = listThemePalettes().map((name) => [`${name} (buildPalette)`, derivedFrom(getThemePalette(name))] as const);
const palettes: ReadonlyArray<readonly [string, Palette]> = [...registry, ...derived];

/** The color the formula names: `color` turned `turn` degrees, L and C kept, chroma reduced only to reach sRGB. */
const turned = (color: ColorRgba, turn: number): Oklch => {
  const { l, c, h } = Oklch.fromRgba(color);
  return new Oklch(l, c, h + turn);
};

/** Hue difference in degrees, the short way round. */
const hueGap = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180);

const engine = (palette: Palette) =>
  createEngine<RichText>({
    fromString: (s) => new RichText(s),
    isT: (v) => v instanceof RichText,
    toString: (rt) => rt.plain,
    funcs: { ...richTextFuncs(), ...paletteFuncs(() => palette) },
  });
const evaluate = (palette: Palette, source: string): string => engine(palette).parse(source).evaluate({}).map((f) => f.plain).join("");

describe("a harmony hue is its accent turned round the OKLCH wheel", () => {
  const cases = palettes.flatMap(([source, palette]) =>
    ACCENTS.filter((hue) => Oklch.fromRgba(palette.get(hue)).c > 0.02).flatMap((hue) =>
      TURNS.map(([harmony, turn]) => ({ source, palette, hue, harmony, turn })),
    ),
  );

  it.each(cases)("$hue-$harmony in $source", ({ palette, hue, harmony, turn }) => {
    const want = turned(palette.get(hue), turn);
    const got = palette.get(`${hue}-${harmony}` as HarmonyRole)!;
    // The formula's colour exactly, through the one gamut map there is.
    expect(got.hex).toBe(want.toRgba().hex);
    // And what that means: lightness kept, chroma kept or the most sRGB
    // allows, the hue the formula asked for — all within 8-bit rounding.
    const seen = Oklch.fromRgba(got);
    expect(Math.abs(seen.l - want.l)).toBeLessThan(0.01);
    expect(seen.c).toBeLessThan(want.c + 0.01);
    const rounding = (Math.atan2(0.006, seen.c) * 180) / Math.PI;
    expect(hueGap(seen.h, want.h)).toBeLessThan(rounding + 0.5);
  });
});

describe("the named harmony hues are points on the fan", () => {
  const cases = palettes.flatMap(([source, palette]) => ACCENTS.map((hue) => ({ source, palette, hue })));
  it.each(cases)("$hue in $source", ({ palette, hue }) => {
    const at = (name: string) => palette.get(`${hue}-${name}` as HarmonyRole)!.hex;
    expect(at("complement")).toBe(at("fan-0-1-1"));
    expect(at("split-1")).toBe(at("fan-60-2-1"));
    expect(at("split-2")).toBe(at("fan-60-2-2"));
  });
});

describe("one fan's hues are distinct wherever the accent has chroma", () => {
  const cases = palettes.flatMap(([source, palette]) =>
    ACCENTS.filter((hue) => Oklch.fromRgba(palette.get(hue)).c > 0.02).map((hue) => ({ source, palette, hue })),
  );
  it.each(cases)("$hue-fan-90-4-n in $source", ({ palette, hue }) => {
    const fan = [1, 2, 3, 4].map((n) => palette.get(`${hue}-fan-90-4-${n}` as HarmonyRole)!.hex);
    expect(new Set(fan).size).toBe(4);
  });
});

describe("a grey accent has no hue to turn", () => {
  const base = getThemePalette("gruvbox");
  const grey = new ColorRgba(128, 128, 128);
  const palette = buildPalette("grey", base.dark, { ...baseColors(base), primary: grey });
  it.each(TURNS.map(([harmony]) => harmony))("primary-%s is the grey, and so is every member of its family", (harmony) => {
    expect(palette.get(`primary-${harmony}` as HarmonyRole)!.hex).toBe(grey.hex);
    for (const suffix of SUFFIXES) {
      expect(palette.get(`primary-${harmony}${suffix}` as HarmonyRole)!.hex).toBe(palette.get(`primary${suffix}`).hex);
    }
    expect(palette.get(`text-primary-${harmony}` as HarmonyRole)!.hex).toBe(palette.get("text-primary").hex);
  });
});

describe("a harmony hue's family relates to it as an accent's family relates to the accent", () => {
  // The harmony hue stood in for another accent slot of the same palette —
  // one no ground is derived from, so the grounds its text is held on are the
  // same — derives the same ladder, muted form and held text.
  const cases = derived.flatMap(([source, palette]) =>
    ACCENTS.flatMap((hue) => ["complement", "split-2", "fan-90-4-1"].map((harmony) => ({ source, palette, hue, harmony }))),
  );
  it.each(cases)("$hue-$harmony in $source", ({ palette, hue, harmony }) => {
    const slot: AccentRole = hue === "accent" ? "secondary" : "accent";
    const name = `${hue}-${harmony}`;
    const stoodIn = buildPalette(palette.name, palette.dark, { ...baseColors(palette), [slot]: palette.get(name as HarmonyRole)! });
    for (const suffix of SUFFIXES) {
      expect(palette.get(`${name}${suffix}` as HarmonyRole)!.hex, suffix).toBe(stoodIn.get(`${slot}${suffix}`).hex);
    }
    expect(palette.get(`text-${name}` as HarmonyRole)!.hex).toBe(stoodIn.get(`text-${slot}`).hex);
  });
});

describe("text on a harmony hue reads where text-primary is promised to", () => {
  const cases = palettes.flatMap(([source, palette]) =>
    ACCENTS.flatMap((hue) => TURNS.map(([harmony]) => ({ source, palette, name: `${hue}-${harmony}` }))),
  );
  it.each(cases)("text-$name in $source", ({ palette, name }) => {
    const text = palette.get(`text-${name}` as HarmonyRole)!;
    for (const ground of ["background", "surface", "panel"] as const) {
      expect(contrastRatio(text, palette.get(ground)), ground).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(text, palette.get(`${name}-muted` as HarmonyRole)!), "muted").toBeGreaterThanOrEqual(4.5);
  });
});

describe("every path a role name is resolved through answers a harmony name alike", () => {
  const names = ["primary-complement", "secondary-split-1-lighten-2", "text-accent-fan-90-4-2", "error-fan-360-7-3-muted"];
  const cases = palettes.slice(0, 6).flatMap(([source, palette]) => names.map((name) => ({ source, palette, name })));
  it.each(cases)("$name in $source", ({ palette, name }) => {
    const hex = palette.get(name as HarmonyRole)!.hex;
    expect(resolveColorRef(palette, name).hex).toBe(hex);
    expect(evaluate(palette, `{{ color "${name}" }}`)).toBe(hex);
    expect(evaluate(palette, `{{ ramp 0 "linear" 0 "${name}" 1 "${name}" }}`)).toBe(hex);
  });
});

describe("an adjusted palette's harmony hues come from its own accents", () => {
  const key = { ...IDENTITY, hueShift: 40, chromaScale: 1.2 };
  const cases = registry.map(([source, palette]) => ({ source, adjusted: adjustPalette(palette, key) }));
  it.each(cases)("$source", ({ adjusted }) => {
    for (const hue of ACCENTS) {
      for (const [harmony, turn] of TURNS) {
        expect(adjusted.get(`${hue}-${harmony}` as HarmonyRole)!.hex).toBe(turned(adjusted.get(hue), turn).toRgba().hex);
      }
    }
    // Its stored roles are still the closed set.
    expect([...adjusted.vars.keys()]).toEqual(PALETTE_ROLES);
  });
});

describe("a name the formulas cannot answer is a miss on every path", () => {
  const palette = getThemePalette("gruvbox");
  const misses = [
    "teal-complement",
    "primary-split-0",
    "primary-split-3",
    "primary-fan-+90-4-2",
    "primary-fan-90-04-2",
    "primary-fan-090-4-2",
    "primary-fan-90.5-4-2",
    "primary-fan-361-4-2",
    "primary-fan-90-0-1",
    "primary-fan-90-4-0",
    "primary-fan-90-4-5",
    "primary-fan-90-4",
    "primary-fan-9007199254740993-2-1",
    "primary-complement-lighten-4",
    "primary-complement-text",
    "text-primary-complement-muted",
    "text-primary-complement-lighten-1",
    "primary-complement-",
  ];
  it.each(misses)("%s", (name) => {
    expect(palette.get(name)).toBeUndefined();
    expect(() => resolveColorRef(palette, name)).toThrow(ColorRefError);
    expect(() => resolveColorRef(palette, name)).toThrow(JSON.stringify(name));
    expect(() => evaluate(palette, `{{ color "${name}" }}`)).toThrow(JSON.stringify(name));
  });
});

describe("HarmonyRole types a harmony name", () => {
  it("admits the names and refuses an unknown accent", () => {
    const names: HarmonyRole[] = ["primary-complement", "text-warning-split-2", "accent-fan-90-4-2-lighten-1", "error-split-1-muted"];
    // @ts-expect-error — teal is not an accent role
    const notOne: HarmonyRole = "teal-complement";
    expect(names.map((name) => getThemePalette("gruvbox").get(name))).not.toContain(undefined);
    expect(notOne).toBe("teal-complement");
  });
});

function baseColors(palette: Palette): BaseColors {
  return Object.fromEntries(BASE_KEYS.map((role) => [role, palette.get(role)])) as unknown as BaseColors;
}
