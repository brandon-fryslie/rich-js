import type { ColorRgba } from "../core/color.js";
import { Memo } from "../core/memo.js";
import { harmonyColor, parseHarmony } from "./harmony.js";

export type AccentRole = "primary" | "secondary" | "accent" | "success" | "warning" | "error";
export type BaseRole = AccentRole | "background" | "foreground";
export type ShadedRole = BaseRole | "panel" | "boost" | "surface" | "primary-background" | "secondary-background";
export type Shade = `-${"darken" | "lighten"}-${1 | 2 | 3}`;

/**
 * Every role every palette has. [LAW:one-source-of-truth] This type is the one
 * statement of the set: `buildPalette`'s rules are a total map over it, so a
 * role added here does not compile until it can be derived, and the runtime
 * list is read off those rules.
 *
 * Textual's `$text`, `$text-muted` and `$text-disabled` are not here: they are
 * rules over the ground the text sits on, not colors, and a palette holding one
 * would hold it for a single ground. `textOn` in `text-on.ts` draws them.
 */
export type PaletteRole =
  | ShadedRole
  | `${ShadedRole}${Shade}`
  | `${AccentRole}-muted`
  | `text-${AccentRole}`
  | "background-muted"
  | "foreground-muted"
  | "foreground-disabled"
  | "surface-active"
  | "border"
  | "border-blurred"
  | "block-cursor-background"
  | "block-cursor-foreground"
  | "block-cursor-blurred-background"
  | "block-cursor-blurred-foreground"
  | "block-hover-background"
  | "button-foreground"
  | "button-color-foreground"
  | "footer-background"
  | "footer-foreground"
  | "footer-description-background"
  | "footer-description-foreground"
  | "footer-item-background"
  | "footer-key-background"
  | "footer-key-foreground"
  | "input-cursor-background"
  | "input-cursor-foreground"
  | "input-selection-background"
  | "link-background"
  | "link-background-hover"
  | "link-color"
  | "link-color-hover"
  | `markdown-h${1 | 2 | 3 | 4 | 5 | 6}-${"background" | "color"}`
  | "scrollbar"
  | "scrollbar-active"
  | "scrollbar-hover"
  | "scrollbar-background"
  | "scrollbar-background-active"
  | "scrollbar-background-hover"
  | "scrollbar-corner-color";

/**
 * A harmony hue of an accent: the hue opposite it, the split complements 30°
 * either side of that (`split-1` the lower angle), or hue `n` of `count`
 * spread evenly across `spread` degrees centred on the complement — the
 * numbers integers written plainly, spread 0–360, 1 ≤ n ≤ count.
 */
export type HarmonyHue = "complement" | "split-1" | "split-2" | `fan-${number}-${number}-${number}`;

type Harmony = `${AccentRole}-${HarmonyHue}`;

/**
 * A palette names a harmony hue of each accent with that accent's suffixes:
 * `primary-complement`, `secondary-split-1-lighten-2`, `accent-fan-90-4-2-muted`,
 * `text-error-split-2`. Not a `PaletteRole`: a palette answers these on demand
 * (`Palette.get`) rather than holding them, so `vars` stays the closed set.
 */
export type HarmonyRole = Harmony | `${Harmony}${Shade}` | `${Harmony}-muted` | `text-${Harmony}`;

/** A color for each role: what proves a palette complete. */
export type PaletteRoles = Readonly<Record<PaletteRole, ColorRgba>>;

/**
 * A semantic palette: a named map from role → ColorRgba, holding every
 * `PaletteRole`.
 *
 * Distinct from `ColorTable` (the integer-indexed quantization LUT used by
 * the downgrade pipeline). Palettes carry aesthetic intent — `primary`,
 * `accent`, `error`, etc. — and are the foundation of the theming system.
 *
 * Storage is uniformly ColorRgba; consumers that load from hex JSON
 * parse to ColorRgba at load time. `get` is a bare lookup — turning an
 * author-written *reference* (a name, or a `#RRGGBB` literal) into a color
 * is `resolveColorRef`'s job in `colorRef.ts`, so a Palette never has to
 * know about the syntax callers write.
 *
 * Every color a Palette hands out is opaque or fully transparent. A theme's translucent variable
 * (Textual's `boost`, a hover overlay) is a tint meant for that theme's own
 * background, and a color leaving the palette no longer knows which
 * background that was: the SGR writer would composite it over the terminal's
 * black, which is not the theme's background, and draw a tint the theme never
 * meant.
 * So it is drawn onto `background` here, once, and the writer, the exporters
 * and the contrast choosers all read the color it has there. On any other
 * surface it keeps that color: the tint does not follow what is under it.
 * The exception is a fully transparent color, Textual's "no background": it
 * draws nothing on any surface, so it needs none and is handed out as it is,
 * and a `Style` reads it as no background at all.
 *
 * @throws RangeError when `background` is translucent.
 */
export class Palette {
  readonly name: string;
  readonly dark: boolean;
  readonly vars: ReadonlyMap<PaletteRole, ColorRgba>;
  readonly #draw: (color: ColorRgba) => ColorRgba;
  readonly #harmonies = new Memo<ColorRgba>();

  constructor(name: string, dark: boolean, roles: PaletteRoles) {
    this.name = name;
    this.dark = dark;
    // [LAW:single-enforcer] Every palette is built through here, so this is
    // where "a palette color is opaque or draws nothing" holds.
    this.#draw = drawnOn(name, roles.background);
    this.vars = new Map(
      (Object.entries(roles) as [PaletteRole, ColorRgba][]).map(([role, color]) => [role, this.#draw(color)]),
    );
  }

  /**
   * The color `role` names: one of this palette's roles, or a harmony hue of
   * one of its accents (`HarmonyRole`), worked out from this palette's own
   * colors the first time it is asked for. `undefined` for any other name, a
   * harmony name whose numbers are out of range (`primary-fan-90-4-5`)
   * included.
   */
  get(role: PaletteRole): ColorRgba;
  get(role: HarmonyRole): ColorRgba | undefined;
  get(role: string): ColorRgba | undefined;
  get(role: string): ColorRgba | undefined {
    return this.vars.get(role as PaletteRole) ?? this.#harmony(role);
  }

  #harmony(name: string): ColorRgba | undefined {
    const harmony = parseHarmony(name);
    // [LAW:single-enforcer] Drawn as every stored role is, so a harmony hue
    // too is opaque or draws nothing.
    return harmony === undefined ? undefined : this.#harmonies.get(name, () => this.#draw(harmonyColor(this, harmony)));
  }

  /** This palette's roles, each put through `color`: what a new palette is built from. */
  mapRoles(color: (color: ColorRgba, role: PaletteRole) => ColorRgba): PaletteRoles {
    return Object.fromEntries([...this.vars].map(([role, was]) => [role, color(was, role)])) as PaletteRoles;
  }
}

/**
 * A palette color as it is drawn: composited onto the palette's own
 * `background`, which has nothing under it and so must itself be opaque.
 * [LAW:one-source-of-truth] The one statement of what a translucent palette
 * color means; `buildPalette` draws its base colors through it before
 * deriving from them.
 */
export function drawnOn(name: string, background: ColorRgba): (color: ColorRgba) => ColorRgba {
  if (background.alpha !== 1) {
    throw new RangeError(
      `palette ${JSON.stringify(name)}: background is the surface its translucent colors are drawn on, so it must be opaque; got ${background.hex}`,
    );
  }
  // A fully transparent color is not a tint: it draws nothing on any surface.
  return (color) => (color.alpha === 0 ? color : color.compositeOver(background));
}
