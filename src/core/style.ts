/**
 * Immutable style descriptors — colors, text attributes, links, metadata.
 */

import {
  ALL_UNDERLINES,
  COLOR_NAMES,
  ColorSpec,
  ColorDepth,
  SURFACE_BLACK,
  type UnderlineSupport,
} from "./color.js";
import { shiftAnchor, type Anchor } from "./anchor.js";
import { Memo } from "./memo.js";
import { pattern } from "./pattern.js";
import type { BidiStamp } from "./text-order.js";

// [LAW:one-way-deps] `core/style` depends only on `core/color`. The substrate
// a translucent color is flattened over is `SURFACE_BLACK`, defined beside
// `compositeOver`.

// --- Attribute definitions ---

/**
 * Canonical text-attribute inventory. Single source of truth consumed by
 * `Style.parse` / `Style.toString` and the template bindings — adding an
 * attribute here propagates to every styling surface without a second
 * list to keep in sync. [LAW:one-source-of-truth]
 */
export const ATTRIBUTE_NAMES = [
  "bold",
  "dim",
  "italic",
  "blink",
  "rapidBlink",
  "reverse",
  "conceal",
  "strike",
  "frame",
  "encircle",
  "overline",
] as const;

export type AttributeName = (typeof ATTRIBUTE_NAMES)[number];

/**
 * The lines a terminal draws under a cell. It draws one, so a style holds one:
 * the later of two styles laid together (`Style.add`) decides it whole.
 */
export const UNDERLINE_KINDS = ["single", "double", "curly", "dotted", "dashed"] as const;

export type UnderlineKind = (typeof UNDERLINE_KINDS)[number];

/** A style's underline: a kind, `false` for none, or unset so a style beneath shows through. */
export type Underline = UnderlineKind | false | undefined;

/**
 * Each underline kind's SGR code, its `n` in kitty's `4:n`, the word a definition spells it with, and
 * the attribute its code is written after — Rich's order, where `21` follows
 * `9` — so a byte pinned against the reference holds. A curly, dotted or
 * dashed one is `styled`: kitty's `4:n`, which a terminal without it gets as
 * `4` (`UnderlineSupport`).
 *
 * [LAW:one-source-of-truth] The encoder, `decodeAnsi`, `Style.parse`,
 * `Style.toString` and the template bindings all read this table.
 */
export const UNDERLINE: Readonly<Record<UnderlineKind, { readonly sgr: string; readonly sub: number; readonly styled: boolean; readonly spelling: string; readonly after: AttributeName }>> = {
  single: { sgr: "4", sub: 1, styled: false, spelling: "underline", after: "italic" },
  double: { sgr: "21", sub: 2, styled: false, spelling: "doubleUnderline", after: "strike" },
  curly: styledUnderline(3, "curlyUnderline"),
  dotted: styledUnderline(4, "dottedUnderline"),
  dashed: styledUnderline(5, "dashedUnderline"),
};

/** A styled kind's row: its code is `4:n` by construction, so the code and `n` cannot disagree. */
function styledUnderline(sub: number, spelling: string) {
  return { sgr: `4:${sub}`, sub, styled: true, spelling, after: "italic" } as const;
}

/**
 * An underline option as a style holds it, `true` being a single one.
 *
 * [LAW:parse-dont-validate] An untyped caller — a playground frame, plain
 * JavaScript — can hand anything; it fails here, naming the value, rather
 * than as an undefined table row when the style is encoded.
 */
function parseUnderline(option: UnderlineKind | boolean | undefined): Underline {
  if (option === true) return "single";
  if (option === false || option === undefined || (UNDERLINE_KINDS as readonly unknown[]).includes(option)) return option;
  throw new TypeError(`Style underline must be one of ${UNDERLINE_KINDS.join(", ")}, true or false, got ${JSON.stringify(option)}`);
}

/** Every word a definition may spell an underline with, the short ones included, and its kind. */
export const UNDERLINE_SPELLINGS: ReadonlyMap<string, UnderlineKind> = new Map([
  ...UNDERLINE_KINDS.map((kind): [string, UnderlineKind] => [UNDERLINE[kind].spelling, kind]),
  ["u", "single"],
  ["uu", "double"],
]);

/**
 * Each text attribute as a style sets it: on, off, or unset — and an unset
 * one lets a style laid beneath (`Style.add`) show through — and the underline.
 */
export type Attributes = { readonly [A in AttributeName]: boolean | undefined } & { readonly underline: Underline };

// The SGR parameter that turns each attribute on. `ansi.ts` reads it back.
export const ATTRIBUTE_SGR: Record<AttributeName, number> = {
  bold: 1,
  dim: 2,
  italic: 3,
  blink: 5,
  rapidBlink: 6,
  reverse: 7,
  conceal: 8,
  strike: 9,
  frame: 51,
  encircle: 52,
  overline: 53,
};


/**
 * Canonical short-attribute aliases (`b` → `bold`, `i` → `italic`, …).
 * Single source of truth consumed by `Style.parse` and the template
 * bindings — adding an alias here makes it available everywhere.
 * [LAW:one-source-of-truth]
 */
export const ATTRIBUTE_SHORT_ALIASES: Readonly<Record<string, AttributeName>> = {
  b: "bold",
  d: "dim",
  i: "italic",
  s: "strike",
  r: "reverse",
  o: "overline",
};

// --- Types ---

/**
 * The shapes a terminal draws its own cursor in (DECSCUSR): a whole cell, a
 * line under it, or a bar at its left edge — an insertion point between two
 * cells.
 */
export type CaretShape = "block" | "underline" | "bar";

/**
 * The terminal's cursor on a cell: its shape, and the side of the cell the
 * insertion point is on — the right in a right-to-left run, where the glyph
 * the next character goes before ends. A mark is made on the glyph's leading
 * edge (`caretMark`) and only ordering a row turns it (`caretMarkOn`, from
 * `orient`): the side is read off the level the glyph is shown at, so no caller
 * states a physical edge for it to disagree with. A mark stands on one cell.
 * One value per pair, so two styles holding the same mark compare equal.
 */
export interface CaretMark {
  readonly shape: CaretShape;
  readonly side: "left" | "right";
  // [LAW:types-are-the-program] Only `caretMark` makes one, so a literal that
  // would compare unequal to its twin does not type-check.
  readonly [caretMarkBrand]: true;
}

declare const caretMarkBrand: unique symbol;

const mark = (shape: CaretShape, side: CaretMark["side"]): CaretMark => Object.freeze({ shape, side }) as CaretMark;

const CARET_MARKS: Readonly<Record<CaretShape, Readonly<Record<CaretMark["side"], CaretMark>>>> = {
  block: { left: mark("block", "left"), right: mark("block", "right") },
  underline: { left: mark("underline", "left"), right: mark("underline", "right") },
  bar: { left: mark("bar", "left"), right: mark("bar", "right") },
};

/** The caret in `shape` on the glyph the next character goes before, at its leading edge once the row is ordered. */
export function caretMark(shape: CaretShape): CaretMark {
  return CARET_MARKS[shape].left;
}

/** The one `CaretMark` for `shape` on `side`: what ordering a row sets, at the level its glyph is shown at. */
export function caretMarkOn(shape: CaretShape, side: CaretMark["side"]): CaretMark {
  return CARET_MARKS[shape][side];
}

/**
 * A right-to-left row a text drew without placing it, and the width it laid
 * the row out in, so whoever fills the row puts it at its start edge there.
 * Compared by identity: one stamp is one text's row, so a row a holder composed
 * around it (a `Tree`'s guides) is never mistaken for one.
 */
export interface RowEdge {
  readonly width: number;
  /** The row's cells as its text drew them: a window or crop cut from it is no longer the row, and is never moved. */
  readonly length: number;
}

export interface StyleOptions {
  color?: string | ColorSpec;
  bgcolor?: string | ColorSpec;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  /** A kind, or `true` for a single underline, as Rich spells it; `false` for none. */
  underline?: UnderlineKind | boolean;
  /** The underline's own color; unset, it is the glyph's. */
  underlineColor?: string | ColorSpec;
  blink?: boolean;
  rapidBlink?: boolean;
  reverse?: boolean;
  conceal?: boolean;
  strike?: boolean;
  frame?: boolean;
  encircle?: boolean;
  overline?: boolean;
  link?: string;
  meta?: Record<string, unknown>;
  anchor?: Anchor;
  boxFrame?: object;
  bidi?: BidiStamp;
  caret?: CaretMark;
  textEnd?: true;
  edge?: RowEdge;
  /**
   * The validity interval the style's cells are in, both ends or neither: a cell saying
   * only when it next changes would claim, by default, that it always was,
   * and a timeline run backwards past its change would never wake for it.
   * [LAW:types-are-the-program] Absent, the cells never change.
   */
  validity?: ValidityInterval;
}

/** A validity interval: since when a sample has been what it is, and until when it stays so, on one clock. */
export interface ValidityInterval {
  readonly validFrom: number;
  readonly validUntil: number;
}

/** The validity interval of a cell that never changes: always was, and always will be. */
export const NEVER_CHANGES: ValidityInterval = { validFrom: Number.NEGATIVE_INFINITY, validUntil: Number.POSITIVE_INFINITY };

/** The moments both `a` and `b` hold through: the later `validFrom` and the sooner `validUntil`. */
export function intersection(a: ValidityInterval, b: ValidityInterval): ValidityInterval {
  return { validFrom: Math.max(a.validFrom, b.validFrom), validUntil: Math.min(a.validUntil, b.validUntil) };
}

export class StyleSyntaxError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "StyleSyntaxError";
  }
}

// [LAW:one-source-of-truth] The single source for parsed Style instances.
const styleParseMemo = new Memo<Style>();

// --- Style ---

export class Style {
  readonly color: ColorSpec | undefined;
  readonly bgcolor: ColorSpec | undefined;
  readonly bold: boolean | undefined;
  readonly dim: boolean | undefined;
  readonly italic: boolean | undefined;
  readonly underline: Underline;
  readonly underlineColor: ColorSpec | undefined;
  readonly blink: boolean | undefined;
  readonly rapidBlink: boolean | undefined;
  readonly reverse: boolean | undefined;
  readonly conceal: boolean | undefined;
  readonly strike: boolean | undefined;
  readonly frame: boolean | undefined;
  readonly encircle: boolean | undefined;
  readonly overline: boolean | undefined;
  readonly link: string | undefined;
  readonly meta: Readonly<Record<string, unknown>> | undefined;
  /**
   * Where this style's cells sat in the output of whatever drew them; see
   * `./anchor.ts`. It draws nothing, and it makes two styles that draw alike
   * unequal, because they came from different places.
   */
  readonly anchor: Anchor | undefined;
  /**
   * The drawing of a box these cells are the frame of (`Box.frame`), compared
   * by identity. A frame is told by what drew it, never by its glyphs, as a
   * strip's seam is (`JOIN`, `./strip.ts`): a box may draw its frame in blanks,
   * and what it draws in ink an element's own content may draw too. It is a
   * drawing and not a box, so two panels of one `ROUNDED` are two frames, and
   * it is no `Anchor`: a frame's cells say whose they are and not where, since
   * a table draws its top rule before it knows its height. It draws nothing.
   */
  readonly boxFrame: object | undefined;
  /**
   * What drawing said of these cells' direction, compared by identity, as a
   * link is a fact the encoder turns into bytes: `Segment` never holds a control
   * the library wrote, so no cut of a row can unbalance one, and what survives a
   * cut still names its stamp (`./seal.ts`). It draws nothing.
   */
  readonly bidi: BidiStamp | undefined;
  /**
   * These cells are where the terminal's own cursor stands, as this marks it: a
   * painter that shows it (`Renderer.caret`, `./paint.ts`) puts it on the
   * first such cell of the frame. It draws nothing — the painter is what turns
   * it into bytes, as the encoder does a link — so a field drawn under a
   * painter that shows no cursor draws its caret itself.
   */
  readonly caret: CaretMark | undefined;
  /**
   * These cells hold no character: they are the insertion point past the
   * text's end, a blank a field adds there, whether a caret stands on it or
   * not. Ordering a row stands them at the level of the character before
   * them, beside the last one typed, where UAX #9 would send a neutral to the
   * paragraph's end (`./orient.ts`). A typed space is a character, so it is
   * never one. It draws nothing.
   */
  readonly textEnd: true | undefined;
  /**
   * These cells are a right-to-left row its text left unplaced (`RowEdge`),
   * which `Segment.leadingFill` reads. Like an anchor, a position travelling
   * up on the frame rather than an option travelling down. It draws nothing.
   */
  readonly edge: RowEdge | undefined;
  /**
   * The validity interval this style's cells are in, on the timeline of whoever drew the
   * frame: since when what they show has been what it is (`validFrom`), and
   * when it next changes (`validUntil`) — both `t` for a cell drawn by
   * something that moves every frame, and `-Infinity`/`Infinity` for one
   * that never changes. It draws nothing. Whatever draws for a handed time
   * stamps its cells with it (`placedRender`, `Effected`), the stamp rides up
   * through every container as the anchor does (`./anchor.ts`), and whoever
   * holds the composed frame reads it off (`Segment.validUntil`, and
   * `Segment.validFrom` for a host running its timeline backwards), so a
   * host knows when to draw again without asking each container. Two styles
   * laid together are in the intersection of their validity intervals. It is a
   * look's hold: a crop that drops the cells drops it, so content out of view
   * wakes no host for it. A change to which cells exist, which would move the
   * ones in view, is told to the frame instead (`RenderOptions.onValidity`).
   */
  readonly validity: ValidityInterval;

  constructor(options: StyleOptions = {}) {
    const validity = options.validity ?? NEVER_CHANGES;
    const { validFrom, validUntil } = validity;
    // [LAW:parse-dont-validate] A time or never, settled where the style is
    // made: NaN and the far infinity fail here, so no reader of a frame meets one.
    if (!(validUntil > Number.NEGATIVE_INFINITY)) {
      throw new RangeError(`Style validUntil must be a time in seconds or Infinity, got ${validUntil}`);
    }
    if (!(validFrom < Number.POSITIVE_INFINITY)) {
      throw new RangeError(`Style validFrom must be a time in seconds or -Infinity, got ${validFrom}`);
    }
    this.validity = validity;
    this.color = resolveColor(options.color);
    this.bgcolor = resolveBackground(options.bgcolor);
    this.bold = options.bold;
    this.dim = options.dim;
    this.italic = options.italic;
    this.underline = parseUnderline(options.underline);
    this.underlineColor = resolveColor(options.underlineColor);
    this.blink = options.blink;
    this.rapidBlink = options.rapidBlink;
    this.reverse = options.reverse;
    this.conceal = options.conceal;
    this.strike = options.strike;
    this.frame = options.frame;
    this.encircle = options.encircle;
    this.overline = options.overline;
    // As the reference's `self._link`, read only for truth: an empty URL is no link.
    this.link = options.link || undefined;
    this.meta = options.meta;
    this.anchor = options.anchor;
    this.boxFrame = options.boxFrame;
    this.bidi = options.bidi;
    this.caret = options.caret;
    this.textEnd = options.textEnd;
    this.edge = options.edge;
  }

  get isNull(): boolean {
    return (
      this.color === undefined &&
      this.bgcolor === undefined &&
      this.bold === undefined &&
      this.dim === undefined &&
      this.italic === undefined &&
      this.underline === undefined &&
      this.underlineColor === undefined &&
      this.blink === undefined &&
      this.rapidBlink === undefined &&
      this.reverse === undefined &&
      this.conceal === undefined &&
      this.strike === undefined &&
      this.frame === undefined &&
      this.encircle === undefined &&
      this.overline === undefined &&
      this.link === undefined &&
      this.meta === undefined &&
      this.anchor === undefined &&
      this.boxFrame === undefined &&
      this.bidi === undefined &&
      this.caret === undefined &&
      this.textEnd === undefined &&
      this.edge === undefined &&
      this.validity.validUntil === Number.POSITIVE_INFINITY &&
      this.validity.validFrom === Number.NEGATIVE_INFINITY
    );
  }

  get transparentBackground(): boolean {
    return this.bgcolor === undefined || this.bgcolor.isDefault;
  }

  get backgroundStyle(): Style {
    return new Style({ bgcolor: this.bgcolor });
  }

  /**
   * This style with `overrides` in place of its own fields.
   *
   * [LAW:one-source-of-truth] The field list is the class's own fields, so a
   * field added to `Style` is carried by every copy without being named here.
   */
  private with(overrides: StyleOptions): Style {
    return new Style({ ...this, ...overrides });
  }

  get withoutColor(): Style {
    return this.with({ color: undefined, bgcolor: undefined, underlineColor: undefined });
  }


  // [LAW:types-are-the-program] Structural clone helper — pure rearrangement
  // of fields, no policy. Sanitization of the URL is the trust boundary's
  // job (see RichText in text.ts); Style stays a faithful container so
  // callers that have already sanitized are not silently re-mutated.
  withLink(link: string | undefined): Style {
    return this.with({ link });
  }


  clearMetaAndLinks(): Style {
    return this.with({ link: undefined, meta: undefined });
  }


  /**
   * The same look, drawn from the place `anchor` names, or from nowhere.
   */
  withAnchor(anchor: Anchor | undefined): Style {
    return this.with({ anchor });
  }

  /** The same look, as the frame of the drawing `boxFrame` names, or of none. */
  withBoxFrame(boxFrame: object | undefined): Style {
    return this.with({ boxFrame });
  }

  /** The same look, its cells' direction as `bidi` says. */
  withBidi(bidi: BidiStamp | undefined): Style {
    return this.with({ bidi });
  }

  /** The same look, the terminal's cursor standing on its cells as `caret` marks it, or not. */
  withCaret(caret: CaretMark | undefined): Style {
    return this.with({ caret });
  }

  /** The same look, its cells the insertion point past the text's end (`textEnd`). */
  get asTextEnd(): Style {
    return this.with({ textEnd: true });
  }

  /** The same look, its cells the unplaced right-to-left row `edge` names, or placed. */
  withEdge(edge: RowEdge | undefined): Style {
    return this.with({ edge });
  }

  /** The style's text attributes, each as it sets it. */
  get attributes(): Attributes {
    // [LAW:one-source-of-truth] Keyed by `ATTRIBUTE_NAMES`, whose every name is a key here: the cast is that list's own claim.
    return { ...Object.fromEntries(ATTRIBUTE_NAMES.map((name) => [name, this[name]])), underline: this.underline } as Attributes;
  }

  /**
   * The same style with each attribute `attributes` names set as it says —
   * on, off, or unset — and every other field as it was.
   */
  withAttributes(attributes: Partial<Attributes>): Style {
    // Only the attribute names are read: a wider object — a `Style`, say —
    // satisfies the type and must not carry its colors or anchor in with it.
    return this.with(Object.fromEntries([...ATTRIBUTE_NAMES, "underline" as const].filter((name) => name in attributes).map((name) => [name, attributes[name]])));
  }


  /**
   * This style with its motion taken out, what reduced motion draws: `blink`
   * and `rapidBlink`, the motion a terminal makes on its own, unset, and every
   * other field as it was. A style that does not blink is its own.
   */
  reduced(): Style {
    return this.blink || this.rapidBlink ? this.withAttributes({ blink: undefined, rapidBlink: undefined }) : this;
  }

  /**
   * This style on the cell `cells` to the right: its anchor shifted along its
   * row, or the style itself when it has no anchor.
   */
  shiftedBy(cells: number): Style {
    return this.anchor ? this.withAnchor(shiftAnchor(this.anchor, cells)) : this;
  }

  /**
   * Merges two styles. `other`'s values take priority.
   */
  add(other: Style | undefined): Style {
    if (!other || other.isNull) return this;
    if (this.isNull) return other;

    return new Style({
      color: other.color ?? this.color,
      bgcolor: other.bgcolor ?? this.bgcolor,
      bold: other.bold ?? this.bold,
      dim: other.dim ?? this.dim,
      italic: other.italic ?? this.italic,
      underline: other.underline ?? this.underline,
      underlineColor: other.underlineColor ?? this.underlineColor,
      blink: other.blink ?? this.blink,
      rapidBlink: other.rapidBlink ?? this.rapidBlink,
      reverse: other.reverse ?? this.reverse,
      conceal: other.conceal ?? this.conceal,
      strike: other.strike ?? this.strike,
      frame: other.frame ?? this.frame,
      encircle: other.encircle ?? this.encircle,
      overline: other.overline ?? this.overline,
      link: other.link ?? this.link,
      meta:
        other.meta && this.meta
          ? { ...this.meta, ...other.meta }
          : other.meta ?? this.meta,
      anchor: other.anchor ?? this.anchor,
      boxFrame: other.boxFrame ?? this.boxFrame,
      bidi: other.bidi ?? this.bidi,
      caret: other.caret ?? this.caret,
      textEnd: other.textEnd ?? this.textEnd,
      edge: other.edge ?? this.edge,
      // Cells under both change when either does.
      validity: intersection(this.validity, other.validity),
    });
  }

  equals(other: Style): boolean {
    if (this === other) return true;
    return (
      this.color?.name === other.color?.name &&
      this.bgcolor?.name === other.bgcolor?.name &&
      this.bold === other.bold &&
      this.dim === other.dim &&
      this.italic === other.italic &&
      this.underline === other.underline &&
      this.underlineColor?.name === other.underlineColor?.name &&
      this.blink === other.blink &&
      this.rapidBlink === other.rapidBlink &&
      this.reverse === other.reverse &&
      this.conceal === other.conceal &&
      this.strike === other.strike &&
      this.frame === other.frame &&
      this.encircle === other.encircle &&
      this.overline === other.overline &&
      this.link === other.link &&
      anchorsEqual(this.anchor, other.anchor) &&
      this.boxFrame === other.boxFrame &&
      this.bidi === other.bidi &&
      this.caret === other.caret &&
      this.textEnd === other.textEnd &&
      this.edge === other.edge &&
      this.validity.validUntil === other.validity.validUntil &&
      this.validity.validFrom === other.validity.validFrom
    );
  }

  /**
   * The colors this style puts on screen at `colorSystem`: each flattened
   * onto what lies beneath it — the background onto the terminal's black, the
   * foreground onto that background — then downgraded to the depth. The one
   * account of what a style draws: `toSgrCodes` encodes exactly these, and a
   * renderable choosing between two ways of drawing measures them.
   */
  drawnColors(colorSystem?: ColorDepth): {
    readonly color: ColorSpec | undefined;
    readonly bgcolor: ColorSpec | undefined;
    readonly underlineColor: ColorSpec | undefined;
  } {
    // [LAW:dataflow-not-control-flow] Always resolve a substrate and flatten
    // alpha before downgrade. Opaque colors short-circuit inside compositeOver,
    // so the same code path runs every render — the alpha value is the data,
    // not a branch.
    const surface = SURFACE_BLACK;
    const bgFlat = this.bgcolor?.flattenAlpha(surface);
    const fgSubstrate = bgFlat?.getTruecolor(undefined, false) ?? surface;
    const fgFlat = this.color?.flattenAlpha(fgSubstrate);
    // An underline is ink on the same background as the glyph.
    const underlineFlat = this.underlineColor?.flattenAlpha(fgSubstrate);
    const at = (c: ColorSpec): ColorSpec =>
      colorSystem !== undefined ? c.downgrade(colorSystem) : c;
    return {
      color: fgFlat === undefined ? undefined : at(fgFlat),
      bgcolor: bgFlat === undefined ? undefined : at(bgFlat),
      underlineColor: underlineFlat === undefined ? undefined : at(underlineFlat),
    };
  }

  /** The underline `support` draws for this style's: a kind it cannot draw is a single one. */
  drawnUnderline(support: UnderlineSupport): UnderlineKind | undefined {
    const kind = this.underline || undefined;
    return kind === undefined || support.styles || !UNDERLINE[kind].styled ? kind : "single";
  }

  /**
   * Returns the SGR parameter list this style emits (e.g. `"1;31;48;2;0;0;255"`),
   * or `""` when the style has no SGR contribution. Excludes OSC 8 link bytes —
   * links are not SGR. The segment encoder (`segmentToString`) wraps it in
   * `\x1b[...m`; styled text reaches the wire only through that encoder.
   *
   * [LAW:one-source-of-truth] One computation of SGR codes.
   */
  toSgrCodes(colorSystem: ColorDepth, underlines: UnderlineSupport = ALL_UNDERLINES): string {
    if (this.isNull) return "";

    // Attributes, then foreground, then background: Python Rich 9d8f9a3's
    // `_make_ansi_codes` order, so a byte pinned against the reference holds.
    // An attribute set false writes nothing, as there. It overrides an
    // inherited attribute when styles combine, and every styled run is written
    // after a reset, so no off code is ever needed. The underline color comes
    // last, after everything the reference writes.
    const drawn = this.drawnColors(colorSystem);
    const underline = this.drawnUnderline(underlines);
    const after = underline === undefined ? undefined : UNDERLINE[underline].after;
    // A plain loop: this runs for every segment written, so it builds one array.
    const codes: string[] = [];
    for (const name of ATTRIBUTE_NAMES) {
      if (this[name] === true) codes.push(`${ATTRIBUTE_SGR[name]}`);
      if (name === after) codes.push(UNDERLINE[underline!].sgr);
    }
    if (drawn.color) codes.push(...drawn.color.getAnsiCodes(true));
    if (drawn.bgcolor) codes.push(...drawn.bgcolor.getAnsiCodes(false));
    if (underlines.color && underline !== undefined && drawn.underlineColor !== undefined) {
      codes.push(drawn.underlineColor.getUnderlineCode());
    }
    return codes.join(";");
  }

  /**
   * The look as a canonical string that round-trips through `Style.parse()`:
   * colors, attributes and the link, which is all a style string can spell.
   * What a style carries beyond its look — `meta`, `anchor`, `boxFrame`, `bidi`, `caret`, `textEnd`, `edge`, `validity` —
   * has no spelling and is not here, so two styles that differ only there
   * read alike; `equals` tells them apart.
   */
  toString(): string {
    if (this.isNull) return "none";
    const parts: string[] = [];

    // Negated attributes first
    for (const name of ATTRIBUTE_NAMES) {
      if (this[name] === false) parts.push(`not ${name}`);
    }
    if (this.underline === false) parts.push(`not ${UNDERLINE.single.spelling}`);
    // Positive attributes
    for (const name of ATTRIBUTE_NAMES) {
      if (this[name] === true) parts.push(name);
    }
    if (this.underline) parts.push(UNDERLINE[this.underline].spelling);

    if (this.color) parts.push(this.color.name);
    if (this.bgcolor) parts.push(`on ${this.bgcolor.name}`);
    if (this.underlineColor) parts.push(`${UNDERLINE_COLOR_WORD} ${this.underlineColor.name}`);
    if (this.link) parts.push(`link ${this.link}`);

    return parts.join(" ") || "none";
  }

  // --- Static methods ---

  static null(): Style {
    return NULL_STYLE;
  }

  static fromColor(color?: ColorSpec, bgcolor?: ColorSpec): Style {
    return new Style({ color, bgcolor });
  }

  static fromMeta(meta: Record<string, unknown>): Style {
    return new Style({ meta });
  }

  static pickFirst(...args: (Style | undefined)[]): Style {
    for (const a of args) {
      if (a !== undefined) return a;
    }
    throw new Error("All arguments are undefined");
  }

  static combine(styles: (Style | undefined)[]): Style {
    let result: Style = NULL_STYLE;
    for (const s of styles) {
      if (s) result = result.add(s);
    }
    return result;
  }

  static chain(...styles: (Style | undefined)[]): Style {
    return Style.combine(styles);
  }

  static normalize(definition: string): string {
    return definition.trim().replace(/\s+/g, " ");
  }

  /**
   * Parse a space-separated style definition. Memoized (`Memo`).
   *
   * A definition only: `"bold red"` parses, `"repr.number"` does not. Names
   * belong to a `Theme`, and `Theme.resolve` is where one is looked up.
   */
  static parse(definition: string): Style {
    const normalized = Style.normalize(definition);
    if (normalized === "" || normalized === "none") return NULL_STYLE;

    return styleParseMemo.get(normalized, parseStyleDefinition);
  }
}

export const NULL_STYLE = new Style();

// --- StyleStack ---

export class StyleStack {
  private readonly stack: Style[];

  constructor(base: Style = NULL_STYLE) {
    this.stack = [base];
  }

  get current(): Style {
    return this.stack[this.stack.length - 1]!;
  }

  push(style: Style): void {
    this.stack.push(this.current.add(style));
  }

  pop(): Style {
    if (this.stack.length <= 1) {
      throw new Error("Cannot pop the base style from StyleStack");
    }
    return this.stack.pop()!;
  }
}

// --- Theme ---

const STYLE_NAME_RE = pattern(/^[a-z][a-z0-9._-]*$/);

/**
 * A `Style` added over a style name or definition a render has yet to
 * resolve. Which it is cannot be told before then: a theme's names shadow
 * definitions (`Theme.resolve`), so the addition waits for the render whose
 * theme says what `under` stands for, and draws as `under` resolved with
 * `over` added on top.
 */
export interface LayeredStyle {
  readonly under: string;
  readonly over: Style;
}

/** A style as a RichText stores it, base or span: resolved when it is drawn. */
export type TextStyle = string | Style | LayeredStyle;

/**
 * `over` added to `base`, the outer style winning as `Style.add` has it. A
 * `Style` base takes the addition now, and so does `""`, the definition that
 * adds nothing; any other string keeps it as a `LayeredStyle` for the render
 * that resolves the string.
 */
export function layerStyle(base: TextStyle, over: Style): TextStyle {
  if (base instanceof Style) return base.add(over);
  if (base === "") return over;
  if (typeof base === "string") return { under: base, over };
  return { under: base.under, over: base.over.add(over) };
}

export class Theme {
  private readonly styles: ReadonlyMap<string, Style>;

  constructor(
    definitions: Record<string, string> = {},
    options?: { inherit?: boolean },
  ) {
    const inherited = options?.inherit !== false ? Object.entries(DEFAULT_STYLES) : [];
    const defined = Object.entries(definitions).map(([name, def]): [string, Style] => {
      if (!STYLE_NAME_RE.test(name)) {
        throw new Error(
          `Invalid style name: "${name}" (must be lowercase, start with letter, contain only letters, digits, ".", "-", "_")`,
        );
      }
      return [name, Style.parse(def)];
    });
    this.styles = new Map([...inherited, ...defined]);
  }

  get(name: string): Style | undefined {
    return this.styles.get(name);
  }

  /**
   * The style a `TextStyle` stands for under this theme: a name this theme
   * defines, otherwise a definition for `Style.parse`, which throws
   * `StyleSyntaxError` when the string is neither. A `LayeredStyle` is its
   * `under` resolved here with its `over` added on top.
   *
   * [LAW:one-source-of-truth] The theme is the one map from names to styles.
   * The lookup stays outside `Style.parse`'s process-wide cache on purpose:
   * cached there, the first console to resolve `repr.number` would decide it
   * for every console after it, whatever theme each was given.
   */
  resolve(style: TextStyle): Style {
    if (style instanceof Style) return style;
    if (typeof style !== "string") return this.resolve(style.under).add(style.over);
    return this.styles.get(style) ?? Style.parse(style);
  }

  has(name: string): boolean {
    return this.styles.has(name);
  }
}

// --- Parse helpers ---

const ATTRIBUTE_SET: ReadonlySet<string> = new Set<string>(ATTRIBUTE_NAMES);

// The keyword a definition spells an underline's own color with.
const UNDERLINE_COLOR_WORD = "underlineColor";

const UNDERLINE_WORDS: readonly string[] = UNDERLINE_KINDS.map((kind) => UNDERLINE[kind].spelling);

// What `not` may take: an attribute or an underline.
const NEGATABLE_WORDS: readonly string[] = [...ATTRIBUTE_NAMES, ...UNDERLINE_WORDS];

// The words each position of a definition can hold: a bare token is a keyword,
// an attribute, an underline or a color name; `on` and `underlineColor` take a
// color name; `not` an attribute or an underline. The short aliases are left
// out, since `b` is no help to someone who typed `bolt` and a one-letter name
// sits one edit from every other short word.
// [LAW:one-source-of-truth] Derived from the lists the parser accepts from; the
// keywords are the four `parseStyleDefinition` reads before anything else.
const FOREGROUND_WORDS: readonly string[] = ["not", "on", "link", UNDERLINE_COLOR_WORD, ...NEGATABLE_WORDS, ...COLOR_NAMES];

/**
 * Optimal string alignment distance: insertions, deletions, substitutions, and
 * swaps of two neighbouring letters each cost one edit, so `cyna` is as near
 * `cyan` as `rd` is to `red`. Kept to three rows, since only the two before the
 * current one are ever read.
 */
function editDistance(a: string, b: string): number {
  let before: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const swap = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1];
      current[j] = Math.min(
        previous[j]! + 1,
        current[j - 1]! + 1,
        previous[j - 1]! + Number(a[i - 1] !== b[j - 1]),
        swap ? before[j - 2]! + 1 : Infinity,
      );
    }
    [before, previous] = [previous, current];
  }
  return previous[b.length]!;
}

/**
 * The ` (did you mean …?)` clause for a word no position accepted, or `""`
 * when nothing in `words` is a plausible typo of it.
 *
 * Plausible means within one edit per three letters, at least one, which lets
 * `rd` reach `red` and keeps `hello` from reaching `yellow`. Every name tied
 * for nearest is offered: `gold` is one edit from `bold` and from three
 * `goldN` colors, and choosing among them would be a guess the reader cannot
 * tell from a finding. Case is not an edit, because the color parser ignores
 * it: `Cyna` is as near `cyan` as `cyna` is.
 *
 * This runs on every render that meets the bad style, since only successful
 * parses are cached. Two words differ by at least their difference in length,
 * so a name outside the budget on length alone is never measured — which is
 * also what keeps a long garbage token from costing length × length per name.
 */
function nearMiss(word: string, words: readonly string[]): string {
  const typed = word.toLowerCase();
  const budget = Math.max(1, Math.floor(typed.length / 3));
  const scored = words
    .filter((name) => Math.abs(name.length - typed.length) <= budget)
    .map((name) => ({ name, distance: editDistance(typed, name) }));
  const nearest = Math.min(budget, ...scored.map((s) => s.distance));
  const names = scored
    .filter((s) => s.distance === nearest)
    .map((s) => `"${s.name}"`)
    .sort();
  return names.length === 0 ? "" : ` (did you mean ${names.join(" or ")}?)`;
}

/**
 * A style token read as a color. The color parser's own error is the reason
 * the token failed, so it rides along twice: in the message, for a reader with
 * only the text, and as `cause`, for code that wants the original error.
 *
 * [LAW:single-enforcer] Both color positions in a definition rewrap here, and
 * the near miss is named here rather than by the color parser: only a
 * definition knows whether the token could also have been an attribute.
 */
function parseStyleColor(token: string, failure: string, words: readonly string[]): ColorSpec {
  try {
    return ColorSpec.parse(token);
  } catch (cause) {
    throw new StyleSyntaxError(`${failure} "${token}"${nearMiss(token, words)}: ${String(cause)}`, {
      cause,
    });
  }
}

function parseStyleDefinition(definition: string): Style {
  const tokens = definition.split(/\s+/);
  const opts: StyleOptions = {};

  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i]!;

    // "not <attr>"
    if (token === "not") {
      i++;
      const next = tokens[i];
      if (!next) {
        throw new StyleSyntaxError(`Expected attribute after "not" in style definition`);
      }
      i++;
      // `not` a kind takes that kind off, so a different one the definition
      // already drew stays, as Rich's `underline not underline2` keeps its
      // line. With none drawn, the style holds no underline at all: one field
      // cannot say "any kind but this one" to a style beneath.
      const negated = UNDERLINE_SPELLINGS.get(next);
      if (negated !== undefined) {
        if (opts.underline === undefined || opts.underline === false || opts.underline === true || opts.underline === negated) opts.underline = false;
        continue;
      }
      const attrName = ATTRIBUTE_SHORT_ALIASES[next] ?? next;
      if (!ATTRIBUTE_SET.has(attrName)) {
        throw new StyleSyntaxError(`Invalid attribute: "${next}"${nearMiss(next, NEGATABLE_WORDS)}`);
      }
      (opts as Record<string, boolean>)[attrName] = false;
      continue;
    }

    // "underlineColor <color>"
    if (token === UNDERLINE_COLOR_WORD) {
      i++;
      const next = tokens[i];
      if (!next) {
        throw new StyleSyntaxError(`Expected color after "${UNDERLINE_COLOR_WORD}" in style definition`);
      }
      opts.underlineColor = parseStyleColor(next, "Invalid underline color", COLOR_NAMES);
      i++;
      continue;
    }

    const underline = UNDERLINE_SPELLINGS.get(token);
    if (underline !== undefined) {
      opts.underline = underline;
      i++;
      continue;
    }

    // "on <color>"
    if (token === "on") {
      i++;
      const next = tokens[i];
      if (!next) {
        throw new StyleSyntaxError(`Expected color after "on" in style definition`);
      }
      opts.bgcolor = parseStyleColor(next, "Invalid background color", COLOR_NAMES);
      i++;
      continue;
    }

    // "link <url>"
    if (token === "link") {
      i++;
      const url = tokens[i];
      if (url) {
        opts.link = url;
      }
      i++;
      continue;
    }

    // Attribute (full name)
    const resolvedAttr = ATTRIBUTE_SHORT_ALIASES[token] ?? token;
    if (ATTRIBUTE_SET.has(resolvedAttr)) {
      (opts as Record<string, boolean>)[resolvedAttr] = true;
      i++;
      continue;
    }

    // Must be a color
    opts.color = parseStyleColor(token, "Invalid style definition", FOREGROUND_WORDS);
    i++;
  }

  return new Style(opts);
}

function resolveColor(c: string | ColorSpec | undefined): ColorSpec | undefined {
  if (c === undefined) return undefined;
  if (c instanceof ColorSpec) return c;
  return ColorSpec.parse(c);
}

// A fully transparent background draws nothing over whatever lies beneath it,
// so it is no background: a style added on top of another keeps that one's,
// which is what Textual's `#00000000` means. A transparent foreground is not
// the same, it draws its glyph in whatever lies beneath it — the background,
// or `SURFACE_BLACK` when there is none — so it stays a color.
function resolveBackground(c: string | ColorSpec | undefined): ColorSpec | undefined {
  const spec = resolveColor(c);
  return spec?.value?.alpha === 0 ? undefined : spec;
}

// --- DEFAULT_STYLES ---
// [LAW:one-source-of-truth] Single canonical mapping of semantic names to styles

export const DEFAULT_STYLES: Readonly<Record<string, Style>> = {
  none: NULL_STYLE,
  reset: new Style({
    color: ColorSpec.default(),
    bgcolor: ColorSpec.default(),
    underlineColor: ColorSpec.default(),
    bold: false,
    dim: false,
    italic: false,
    underline: false,
    blink: false,
    rapidBlink: false,
    reverse: false,
    conceal: false,
    strike: false,
    frame: false,
    encircle: false,
    overline: false,
  }),
  bold: new Style({ bold: true }),
  dim: new Style({ dim: true }),
  italic: new Style({ italic: true }),
  underline: new Style({ underline: true }),
  blink: new Style({ blink: true }),
  rapidBlink: new Style({ rapidBlink: true }),
  reverse: new Style({ reverse: true }),
  conceal: new Style({ conceal: true }),
  strike: new Style({ strike: true }),
  doubleUnderline: new Style({ underline: "double" }),
  curlyUnderline: new Style({ underline: "curly" }),
  dottedUnderline: new Style({ underline: "dotted" }),
  dashedUnderline: new Style({ underline: "dashed" }),
  frame: new Style({ frame: true }),
  encircle: new Style({ encircle: true }),
  overline: new Style({ overline: true }),

  // Table
  "table.header": new Style({ bold: true }),
  "table.footer": new Style({ bold: true }),
  "table.cell": NULL_STYLE,
  "table.title": new Style({ italic: true }),
  "table.caption": new Style({ italic: true, dim: true }),

  // Repr/highlighting — Rich 15.0.0's `rich.default_styles`, in its order
  "repr.ellipsis": Style.parse("yellow"),
  "repr.indent": Style.parse("dim green"),
  "repr.error": Style.parse("bold red"),
  "repr.str": Style.parse("not bold not italic green"),
  "repr.brace": Style.parse("bold"),
  "repr.comma": Style.parse("bold"),
  "repr.ipv4": Style.parse("bold bright_green"),
  "repr.ipv6": Style.parse("bold bright_green"),
  "repr.eui48": Style.parse("bold bright_green"),
  "repr.eui64": Style.parse("bold bright_green"),
  "repr.tag_start": Style.parse("bold"),
  "repr.tag_name": Style.parse("bold bright_magenta"),
  "repr.tag_contents": Style.parse("default"),
  "repr.tag_end": Style.parse("bold"),
  "repr.attrib_name": Style.parse("not italic yellow"),
  "repr.attrib_equal": Style.parse("bold"),
  "repr.attrib_value": Style.parse("not italic magenta"),
  "repr.number": Style.parse("bold not italic cyan"),
  "repr.number_complex": Style.parse("bold not italic cyan"),
  "repr.bool_true": Style.parse("italic bright_green"),
  "repr.bool_false": Style.parse("italic bright_red"),
  "repr.none": Style.parse("italic magenta"),
  "repr.url": Style.parse("not bold not italic underline bright_blue"),
  "repr.uuid": Style.parse("not bold bright_yellow"),
  "repr.call": Style.parse("bold magenta"),
  "repr.path": Style.parse("magenta"),
  "repr.filename": Style.parse("bright_magenta"),

  // Log
  "log.time": Style.parse("cyan dim"),
  "log.message": NULL_STYLE,
  "log.path": Style.parse("dim"),
  "log.line_no": Style.parse("cyan"),
  "log.level": NULL_STYLE,

  // Rule
  "rule.line": Style.parse("bright_green"),
  "rule.text": NULL_STYLE,

  // Strip
  "strip.separator": Style.parse("bright_black"),
  "strip.rail": Style.parse("bright_black"),

  // JSON
  "json.brace": Style.parse("bold"),
  "json.bool_true": Style.parse("italic bright_green"),
  "json.bool_false": Style.parse("italic bright_red"),
  "json.key": Style.parse("bold blue"),
  "json.null": Style.parse("italic magenta"),
  "json.number": Style.parse("bold not italic cyan"),
  "json.str": Style.parse("not bold not italic green"),

  // Syntax
  "syntax.keyword": Style.parse("bold magenta"),
  "syntax.constant": Style.parse("italic bright_magenta"),
  "syntax.string": Style.parse("green"),
  "syntax.number": Style.parse("cyan"),
  "syntax.comment": Style.parse("dim italic"),
  "syntax.line_number": Style.parse("dim"),
  // Ink and ground both from the fixed 256-color greys: the terminal theme's
  // own foreground is dark on a light theme and would vanish on grey27. At 16
  // colors `Syntax` draws it without the pair (`groundedStyle`).
  "syntax.line_number.highlight": Style.parse("bold grey93 on grey27"),

  // Markdown
  "markdown.h1": Style.parse("bold underline"),
  "markdown.h2": Style.parse("underline magenta"),
  "markdown.h3": Style.parse("bold magenta"),
  "markdown.h4": Style.parse("italic magenta"),
  "markdown.h5": Style.parse("italic"),
  "markdown.h6": Style.parse("dim"),
  // A fixed cyan, not the theme's: `cyan` is dark enough on some themes to
  // sink into grey11. Bold, as Rich's is: at 16 colors a renderable draws it
  // without its pair (`groundedStyle`), and bold is what still marks code.
  "markdown.code": Style.parse("bold dark_turquoise on grey11"),
  "markdown.em": Style.parse("italic"),
  "markdown.strong": Style.parse("bold"),
  "markdown.s": Style.parse("strike"),
  "markdown.kbd": Style.parse("bold bright_yellow"),
  "markdown.block_quote": Style.parse("magenta"),
  "markdown.hr": Style.parse("dim"),
  "markdown.item": NULL_STYLE,
  "markdown.item.bullet": Style.parse("bold"),
  "markdown.item.number": Style.parse("cyan"),
  "markdown.link": Style.parse("bright_blue"),
  "markdown.link_url": Style.parse("underline blue"),
  "markdown.table.border": Style.parse("cyan"),
  "markdown.table.header": Style.parse("not bold cyan"),

  // Progress
  "progress.description": NULL_STYLE,
  "progress.percentage": Style.parse("magenta"),
  "progress.remaining": Style.parse("cyan"),
  "progress.elapsed": Style.parse("yellow"),
  "progress.spinner": Style.parse("green"),
  "progress.download": Style.parse("green"),
  "progress.filesize": Style.parse("green"),
  "progress.filesize.total": Style.parse("green"),
  "progress.data.speed": Style.parse("red"),

  // Bar
  "bar.back": Style.parse("grey23"),
  "bar.complete": Style.parse("rgb(249,38,114)"),
  "bar.finished": Style.parse("rgb(114,156,31)"),
  "bar.pulse": Style.parse("rgb(249,38,114)"),

  // Scrollbar
  "scrollbar.thumb": NULL_STYLE,
  "scrollbar.track": Style.parse("grey37"),

  // Tree
  "tree": NULL_STYLE,
  "tree.guide": NULL_STYLE,

  // Status
  "status.spinner": Style.parse("green"),
  "status.message": NULL_STYLE,

  // Prompt
  "prompt": NULL_STYLE,
  "prompt.choices": Style.parse("bold magenta"),
  "prompt.default": Style.parse("bold cyan"),
  "prompt.invalid": Style.parse("red"),
  "prompt.invalid.choice": Style.parse("red"),

  // Inspect
  "inspect.attr": Style.parse("yellow italic"),
  "inspect.attr.dunder": Style.parse("yellow italic dim"),
  "inspect.callable": Style.parse("bold magenta"),
  "inspect.error": Style.parse("bold red"),
  "inspect.help": Style.parse("cyan"),
  "inspect.doc": Style.parse("dim"),
  "inspect.value.border": Style.parse("green"),

  // Traceback
  "traceback.border": Style.parse("red"),
  "traceback.text": Style.parse("red"),
  "traceback.title": Style.parse("bold red"),
  "traceback.exc_type": Style.parse("bold bright_red"),
  "traceback.exc_value": NULL_STYLE,
  "traceback.offset": Style.parse("bold bright_red"),

  // Scope
  "scope.border": Style.parse("blue"),
  "scope.key": Style.parse("italic"),
  "scope.key.special": Style.parse("dim italic"),

  // Pretty
  "pretty": NULL_STYLE,

  // ISO8601
  "iso8601.date": Style.parse("blue"),
  "iso8601.time": Style.parse("magenta"),
  "iso8601.timezone": Style.parse("yellow"),
  // The parts ISO8601Highlighter lays inside a date or time. Rich's theme names
  // none of them, so they draw nothing; they are here so a theme can set them
  // and so none reaches `onStyleError` as an unknown name.
  "iso8601.year": NULL_STYLE,
  "iso8601.month": NULL_STYLE,
  "iso8601.day": NULL_STYLE,
  "iso8601.week": NULL_STYLE,
  "iso8601.hour": NULL_STYLE,
  "iso8601.minute": NULL_STYLE,
  "iso8601.second": NULL_STYLE,
  "iso8601.frac": NULL_STYLE,
  "iso8601.ms": NULL_STYLE,
  "iso8601.hyphen": NULL_STYLE,
};

/**
 * The theme a render resolves names against when nothing supplied one — what
 * a renderable sees outside a `Console`, as in `renderToString`.
 */
export const DEFAULT_THEME = new Theme();

function anchorsEqual(a: Anchor | undefined, b: Anchor | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.owner === b.owner && a.row === b.row && a.col === b.col && anchorsEqual(a.inner, b.inner);
}
