import {
  ColorDepth, ColorSpec, ColorRgba, contrastRatio, ensureContrast,
  getThemePalette, listThemePalettes, parseRgbHex, rgbToHsl, hslToRgb, type BaseColors,
} from "@promptctl/rich-js";

export const roles = ["primary", "secondary", "accent", "success", "warning", "error", "foreground", "background"] as const;
export type Role = typeof roles[number];
export const themes = listThemePalettes();
export const depths = [
  { name: "Truecolor", value: ColorDepth.TRUECOLOR },
  { name: "256 colors", value: ColorDepth.EIGHT_BIT },
  { name: "ANSI 16", value: ColorDepth.STANDARD },
];

function colors(fn: (role: Role) => ColorRgba): BaseColors {
  return {
    primary: fn("primary"), secondary: fn("secondary"), accent: fn("accent"),
    success: fn("success"), warning: fn("warning"), error: fn("error"),
    background: fn("background"), foreground: fn("foreground"),
  };
}

export function seed(name: string) {
  const source = getThemePalette(name);
  if (!source) throw new Error(`Unknown palette ${name}. Choose ${themes.join(", ")}`);
  return colors(role => source.get(role).compositeOver(source.get("background")));
}

// [LAW:one-source-of-truth] Preview and scores use the same reference RGB
// values after terminal quantization. Exports retain the authored colors.
export function audit(base: BaseColors, depth: ColorDepth) {
  const shown = (color: ColorRgba) => ColorSpec.fromRgba(color).downgrade(depth).getTruecolor();
  const preview = colors(role => shown(base[role]));
  const ratio = (role: Role) => contrastRatio(preview[role], preview.background);
  const low = roles.filter(role => role !== "background" && ratio(role) < 4.5);
  const fix = () => colors(role => {
    if (!low.includes(role)) return base[role];
    const better = ensureContrast(base[role], base.background, 4.5, depth);
    if (contrastRatio(shown(better), preview.background) >= 4.5) return better;
    // A value just above 4.5 can round below it. Choose the more legible pole.
    const poles = [parseRgbHex("000000"), parseRgbHex("ffffff")];
    return poles.sort((a, b) => contrastRatio(shown(b), preview.background) - contrastRatio(shown(a), preview.background))[0]!;
  });
  return { preview, low, ratio, fix };
}

export function shift(color: ColorRgba, component: "h" | "s" | "l", direction: number) {
  const hsl = rgbToHsl(color);
  const next = component === "h" ? hsl.h + direction * 12 : Math.min(1, Math.max(0, hsl[component] + direction * 0.05));
  return hslToRgb({ ...hsl, [component]: next });
}

export function exportTheme(base: BaseColors, format: "module" | "kitty") {
  if (format === "kitty") {
    const slots = ["background", "error", "success", "warning", "primary", "accent", "secondary", "foreground"] as const;
    return [`background ${base.background.hex}`, `foreground ${base.foreground.hex}`, `cursor ${base.accent.hex}`,
      ...slots.map((role, i) => `color${i} ${base[role].hex}`)].join("\n");
  }
  const dark = rgbToHsl(base.background).l < 0.5;
  return ['import { buildPalette, parseRgbHex } from "@promptctl/rich-js";', "",
    `export default buildPalette("custom", ${dark}, {`,
    ...roles.map(role => `  ${role}: parseRgbHex("${base[role].hex.slice(1)}"),`), "});"].join("\n");
}
