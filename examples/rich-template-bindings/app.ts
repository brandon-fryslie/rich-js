/**
 * Template Bindings — Interactive TUI Demo
 *
 * Side-by-side textarea layout:
 *   left  — editable template box (3 content rows, wraps long templates,
 *            cursor tracked in 2D, border turns cyan when focused)
 *   right — live rendered output box, updates on every keystroke
 *
 * Each TextInput is drawn inside its row's Panel, and takes focus and keys
 * there: WidgetApp finds a widget wherever the view nests it. Each
 * combinedItem reads input.value / cursorPosition / focused (all MobX
 * observables), so the app repaints on every change.
 *
 * PageUp / PageDown — navigate sections
 *                  (Ctrl+P / Ctrl+N are reserved for cursor up/down inside
 *                  the editable templates, per readline conventions)
 * Tab / Shift+Tab  — cycle inputs
 * Ctrl+C           — exit
 */

import {
  RichText,
  Style,
  Rule,
  Panel,
  Layout,
  Padding,
  Group,
  Segment,
  type Renderable,
  type RenderOptions,
  asCodePoint,
  asCellCol,
  cellLen,
  cellFit,
  MONOKAI,
  NORD,
  GRUVBOX,
  DRACULA,
  TOKYO_NIGHT,
  FLEXOKI,
  CATPPUCCIN_MOCHA,
  CATPPUCCIN_LATTE,
  ROSE_PINE,
  ROSE_PINE_DAWN,
  SOLARIZED_DARK,
  SOLARIZED_LIGHT,
  ATOM_ONE_DARK,
  ColorDepth,
  type TerminalTheme,
} from "@promptctl/rich-js";
import {
  WidgetApp,
  StaticItem,
  TextInput,
  charGreedyWrap,
  type WrapStrategy,
  type WrapRow,
} from "@promptctl/rich-js/widgets";
import type { TerminalHost } from "@promptctl/rich-js/host";
import { createEngine, type Engine } from "@promptctl/go-template-js";
import {
  withAnimation,
  templateFrame, type TemplateFrame,
  richTextFuncs,
  createRichTextEngine,
  paletteFuncs,
  colorFuncs,
  ensureContrastFunc,
  renderTemplate,
} from "@promptctl/rich-js/template-bindings";
import { makeAutoObservable } from "mobx";

// ─── Engines ───────────────────────────────────────────────────────────────
//
// Two registrations, split by what needs a theme:
//
//   richTextFuncs()          — the color sinks `fg`/`bg`, the palette-free
//                              color math (`darken`, `mix`, `contrastOn`, the
//                              OKLCH axes…), text attributes, `link`.
//   paletteFuncs(getPalette) — `color`, which turns a palette variable name
//                              into a `#RRGGBB` value, and `ramp`, whose
//                              stops are palette names.
//
// `paletteFuncs` takes a *getter*, not a palette: templates are parsed once and
// evaluated many times, so a captured palette would freeze a live theme picker
// to whatever was current at construction. Every engine here has a fixed theme,
// but the getter is the shape the API asks for and costs nothing.

function makeEngine(theme: TerminalTheme): Engine<RichText> {
  return createEngine<RichText>({
    fromString: (s) => new RichText(s),
    isT: (v) => v instanceof RichText,
    toString: (rt) => rt.plain,
    funcs: {
      ...richTextFuncs(),
      ...paletteFuncs(() => theme.palette),
    },
  });
}

// A deliberately *sink-free* engine: `colorFuncs()` (the palette-free color
// math) plus `color` — and nothing that can paint. Every expression it can
// evaluate therefore produces a color *value*, which lands in the output as
// the literal `#RRGGBB` text it is. That is the point of §4 below: colors are
// ordinary values that flow through the template language, hold in `$vars`, and
// only become style when a sink (`fg`/`bg`) consumes them.

function makeCalculatorEngine(theme: TerminalTheme): Engine<RichText> {
  return createEngine<RichText>({
    fromString: (s) => new RichText(s),
    isT: (v) => v instanceof RichText,
    toString: (rt) => rt.plain,
    funcs: {
      ...colorFuncs(),
      ...paletteFuncs(() => theme.palette),
    },
  });
}

// `ensureContrast` measures its contrast floor on the colors the terminal will
// DRAW, so text that would lose its floor once the terminal rounds text and
// background independently is replaced by the nearest 256-color entry that
// clears it. An engine drawn at one depth throughout passes it once —
// `richTextFuncs(() => ({ depth, terminal }))`. This one shows the other shape: `ensureContrastFunc`
// registered over the key alone, for a host whose destination is not the engine's
// (cc-candybar swaps it per segment).
function makeEngineDrawnAt(theme: TerminalTheme, depth: ColorDepth): Engine<RichText> {
  return createEngine<RichText>({
    fromString: (s) => new RichText(s),
    isT: (v) => v instanceof RichText,
    toString: (rt) => rt.plain,
    funcs: {
      ...richTextFuncs(),
      ...paletteFuncs(() => theme.palette),
      ensureContrast: ensureContrastFunc(() => ({ depth, terminal: theme })),
    },
  });
}

// The fourth shape: `withAnimation(config, frame)` registers `frames`,
// `stepped`, `tween`, `loop` and `glyphs`, which draw for a moment and say
// when what they drew changes — through the two engine hooks it installs
// beside them: `emitted` stamps the cells that depend on an animated value
// with its validity, and `decided` tells the frame of one a decision read but
// drew no cell for. The frame is the host's to hand in: a demo row notes
// here the frame it is drawn in (`templateFrame`), the time and the reader's
// preferences both, and every template it evaluates reads it — templates
// compile once, so the frame is read when one is evaluated, never captured
// when it is built.

function makeAnimatedEngine(theme: TerminalTheme, frame: () => TemplateFrame): Engine<RichText> {
  return createEngine<RichText>(
    withAnimation(
      {
        fromString: (s) => new RichText(s),
        isT: (v) => v instanceof RichText,
        toString: (rt) => rt.plain,
        funcs: { ...richTextFuncs(), ...paletteFuncs(() => theme.palette) },
      },
      frame,
    ),
  );
}

const gruvboxEngine    = makeEngine(GRUVBOX);
const gruvbox256Engine = makeEngineDrawnAt(GRUVBOX, ColorDepth.EIGHT_BIT);

const tokyoEngine      = makeEngine(TOKYO_NIGHT);
const gruvboxCalcEngine = makeCalculatorEngine(GRUVBOX);

// The third shape, and the one you reach for first: `createRichTextEngine()`
// is `makeEngine` minus the palette — `richTextFuncs()` wired to RichText in a
// single call, no `createEngine` boilerplate and no theme to thread. It paints
// and it does color math; what it cannot do is resolve a palette variable,
// because `color` lives in `paletteFuncs`. Colors arrive as literals instead.
const themelessEngine = createRichTextEngine();

const GALLERY_THEMES: [string, Engine<RichText>][] = [
  ["GRUVBOX",          makeEngine(GRUVBOX)],
  ["DRACULA",          makeEngine(DRACULA)],
  ["NORD",             makeEngine(NORD)],
  ["TOKYO_NIGHT",      makeEngine(TOKYO_NIGHT)],
  ["CATPPUCCIN_MOCHA", makeEngine(CATPPUCCIN_MOCHA)],
  ["CATPPUCCIN_LATTE", makeEngine(CATPPUCCIN_LATTE)],
  ["ROSE_PINE",        makeEngine(ROSE_PINE)],
  ["ROSE_PINE_DAWN",   makeEngine(ROSE_PINE_DAWN)],
  ["SOLARIZED_DARK",   makeEngine(SOLARIZED_DARK)],
  ["SOLARIZED_LIGHT",  makeEngine(SOLARIZED_LIGHT)],
  ["MONOKAI",          makeEngine(MONOKAI)],
  ["FLEXOKI",          makeEngine(FLEXOKI)],
  ["ATOM_ONE_DARK",    makeEngine(ATOM_ONE_DARK)],
];

// ─── Styles ────────────────────────────────────────────────────────────────

const dimStyle      = Style.parse("dim");
const cyanStyle     = Style.parse("cyan");
const cyanBoldStyle = Style.parse("bold cyan");

// ─── State ─────────────────────────────────────────────────────────────────

class AppState {
  sectionIdx = 0;
  constructor() { makeAutoObservable(this); }
  prev(n: number): void { this.sectionIdx = (this.sectionIdx + n - 1) % n; }
  next(n: number): void { this.sectionIdx = (this.sectionIdx + 1) % n; }
}

// ─── Template-atom wrap strategy ────────────────────────────────────────────
//
// `WrapStrategy` that breaks at `{{ ... }}` atom boundaries instead of mid-
// character. Atoms wider than the budget fall back to char-break (tags) or
// last-space (text). The widget consumes this through its `wrap` option;
// everything below "what to break on" lives in the widget itself.

const templateAtomWrap: WrapStrategy = (line, { firstWidth, continuationWidth }) => {
  if (line.length === 0) return [{ start: asCodePoint(0), end: asCodePoint(0) }];

  // Tokenize: each {{...}} is one atom; text runs between are atoms.
  const atoms: { text: string; start: number }[] = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] === "{" && line[i + 1] === "{") {
      let j = i + 2;
      while (j < line.length - 1 && !(line[j] === "}" && line[j + 1] === "}")) j++;
      const end = j < line.length - 1 ? j + 2 : line.length;
      atoms.push({ text: line.slice(i, end), start: i });
      i = end;
    } else {
      let j = i;
      while (j < line.length && !(line[j] === "{" && line[j + 1] === "{")) j++;
      atoms.push({ text: line.slice(i, j), start: i });
      i = j;
    }
  }

  // Coalesce a pure-whitespace leading atom with the atom that follows so
  // the wrap doesn't emit a row whose content is invisible. Mid-line
  // whitespace runs (e.g. ` → `) are left alone — only the leading edge
  // is special, because that's where indentation lives.
  if (atoms.length >= 2 && /^\s+$/.test(atoms[0]!.text)) {
    atoms[0] = { text: atoms[0]!.text + atoms[1]!.text, start: atoms[0]!.start };
    atoms.splice(1, 1);
  }

  const rows: WrapRow[] = [];
  let buf = "";
  let bufStart = -1;
  let isFirst = true;

  const emitBuf = (): void => {
    rows.push({ start: asCodePoint(bufStart), end: asCodePoint(bufStart + buf.length) });
    isFirst = false;
    buf = "";
    bufStart = -1;
  };

  const placeOverflow = (text: string, textStart: number): void => {
    // A tag has no break points of its own — every position inside `{{ ... }}`
    // is equally bad — so "break wherever it stops fitting" is not a fallback
    // here, it is the right answer. That is exactly the library's built-in
    // strategy, so use it rather than restating it.
    if (text.startsWith("{{") && text.endsWith("}}")) {
      for (const row of charGreedyWrap(text, {
        firstWidth: asCellCol(isFirst ? firstWidth : continuationWidth),
        continuationWidth,
      })) {
        rows.push({ start: asCodePoint(textStart + row.start), end: asCodePoint(textStart + row.end) });
        isFirst = false;
      }
      return;
    }
    // Text runs do have break points, so retreat to the last space in the
    // chunk char-greedy would have taken.
    let p = 0;
    while (p < text.length) {
      const cap = asCellCol(isFirst ? firstWidth : continuationWidth);
      const slice = text.slice(p);
      if (cellLen(slice) === 0) break;
      let chunk = cellFit(slice, cap);
      if (chunk.length === 0) chunk = [...slice][0]!; // force-take first code point
      const lastSpace = chunk.lastIndexOf(" ");
      if (lastSpace > 0) chunk = chunk.slice(0, lastSpace + 1);
      rows.push({ start: asCodePoint(textStart + p), end: asCodePoint(textStart + p + chunk.length) });
      isFirst = false;
      p += chunk.length;
    }
  };

  for (const atom of atoms) {
    const cap = isFirst ? firstWidth : continuationWidth;
    if (buf === "") {
      if (cellLen(atom.text) <= cap) {
        buf = atom.text;
        bufStart = atom.start;
      } else placeOverflow(atom.text, atom.start);
    } else if (cellLen(buf) + cellLen(atom.text) <= cap) {
      buf += atom.text;
    } else {
      emitBuf();
      if (cellLen(atom.text) <= continuationWidth) {
        buf = atom.text;
        bufStart = atom.start;
      } else placeOverflow(atom.text, atom.start);
    }
  }
  if (buf !== "") emitBuf();
  return rows.length === 0 ? [{ start: asCodePoint(0), end: asCodePoint(0) }] : rows;
};

// ─── Two-column row composition ─────────────────────────────────────────────
//
// `Padding([0,0,0,2])` for the screen-edge indent, `Layout.splitRow` for the
// multi-line side-by-side merge, `Panel` for each titled box. Each row is
// reconstructed every frame so the left Panel's border can track
// `input.focused` reactively via the StaticItem render callback.
//
// (Not `Columns`: that one is a single-row chip grid — it intentionally
// emits only the first visual line of each item, so it doesn't compose with
// multi-line Panel content. `Layout` is the right primitive here, with
// `_renderRow` doing the line-by-line merge.)

function buildRowSegments(
  input: TextInput,
  label: string,
  engine: Engine<RichText>,
  scope: () => unknown,
  options: RenderOptions,
): Segment[] {
  const outputRenderable: Renderable = {
    render: (opts) => renderTemplate(engine, input.value, scope(), opts),
  };
  const borderStyle = input.focused ? cyanStyle : dimStyle;

  const row = new Layout();
  row.splitRow(
    new Layout(new Panel(input, {
      title: label,
      borderStyle,
      bottomRightAccessory: (body) => input.scrollIndicatorText(body),
    })),
    new Layout(new Panel(outputRenderable, { title: "output", borderStyle: dimStyle })),
  );
  return [...new Padding(row, [0, 0, 0, 2]).render(options)];
}

// ─── Demo row ──────────────────────────────────────────────────────────────

interface DemoRow {
  combinedItem: StaticItem;
  input: TextInput;
  spacer: StaticItem;
}

// ─── Section ───────────────────────────────────────────────────────────────

interface Section {
  view: Renderable;
}

// ─── Section definitions ───────────────────────────────────────────────────
//
// Three pipe-first / reuse-first scenes. Every styled span uses pipe form
// ("x | a | b"); composition reads left-to-right. Reusable styles are named
// once at the top of each template and applied many times in the body —
// edit one `$var` and every site downstream updates.

// ─── §1 — Push (commit-stream Panel) ───────────────────────────────────────
// Two synthetic "commits" share eight `$` definitions — five style specs and
// three colors. The user can recolor every author name by editing `$who`
// once, exactly the way `$sha` governs every SHA. Colors name-once/use-many
// like any other value because `color` *returns* one instead of applying it.

const PUSH_TMPL =
`{{- $sha    := "#7c7c7c" -}}
{{- $when   := "italic dim" -}}
{{- $branch := "italic on #2d2d2d bold" -}}
{{- $hot    := "underline #00d9ff bold" -}}
{{- $linkfx := "underline cyan" -}}
{{- $who    := color "text-primary" -}}
{{- $topic  := color "text-accent" -}}
{{- $flaky  := color "text-warning" -}}
{{ "abc1234" | style $sha }}  {{ "2026-05-13 21:42" | style $when }}  {{ "bmf" | fg $who | bold }}
  {{ " feat/sunrise " | style $branch }} → {{ "rework demo into three scenes" | fg $topic }}
  {{ "ci " | dim }}{{ "✓ 1458 passed" | fg (color "text-success") }}  ·  {{ "△ 1 flaky" | fg $flaky }}  ·  {{ "open run" | style $linkfx | link "https://example.com/run/42" }}
  {{ "deploy " | dim }}{{ "preview.app/sunrise" | style $hot }}
{{ "e8c19d2" | style $sha }}  {{ "2026-05-13 21:38" | style $when }}  {{ "alice" | fg $who | bold }}
  {{ " feat/measurements " | style $branch }} → {{ "tighten widget measure() contract" | fg $topic }}
  {{ "more" | style $linkfx | link "https://example.com/run/41" }}`;

// ─── §2 — Theme matrix (same notice, every theme) ──────────────────────────
// One reusable `$bg` feeds both `contrastOn $bg` (pick readable ink for it)
// and `bg $bg` (paint it) — edit it once, both shift consistently. That pairing
// is only expressible because `contrastOn` hands back a color instead of
// consuming it. The same template source renders once per theme below.

const NOTICE_TMPL =
`{{- $bg     := "#1a1a2e" -}}
{{- $badge  := "bold" -}}
{{- $linkfx := "underline" -}}
{{ " ⚠ HEADS UP " | fg (contrastOn $bg) | bg $bg }}  {{ "deploy paused" | fg (color "text-warning") | style $badge }}  {{ "30s ago" | dim }}
{{ "  retries exhausted — " | fg (color "foreground-muted") }}{{ "see incident" | fg (color "text-accent") | style $linkfx | link "https://example.com/incident/8" }}`;

// ─── §3 — Ramps (lightness, mixing, the color-spec vocabulary) ────────────
// The "value" axis of the binding. A ramp used to need one spec-grammar
// production per step (`"primary-darken-3"`, `"accent 50%"`); now each step is
// the same function applied with a different number, so the ramp is a fold over
// data rather than a list of hand-spelled strings.

const RAMP_LUM =
`{{- $p := color "primary" -}}
{{ "███" | fg (darken $p 3) }}{{ "███" | fg (darken $p 2) }}{{ "███" | fg (darken $p 1) }}{{ "███" | fg $p }}{{ "███" | fg (lighten $p 1) }}{{ "███" | fg (lighten $p 2) }}{{ "███" | fg (lighten $p 3) }}  primary  ↓3 ↓2 ↓1  ·  ↑1 ↑2 ↑3`;

const RAMP_MIX =
`{{- $bg := "#282828" -}}
{{- $a  := color "accent" -}}
{{ "█████" | fg (mix $bg $a 25) }}{{ "█████" | fg (mix $bg $a 50) }}{{ "█████" | fg (mix $bg $a 75) }}{{ "█████" | fg (mix $bg $a 100) }}  mix $bg → accent @ 25 · 50 · 75 · 100`;

// `ramp` is the one function whose input is a *number*: a measurement mapped
// onto ordered stops, interpolated in OKLCH (`linear`) or held until the next
// stop (`step`, a threshold cascade as data). Stops are palette names, resolved
// against the live palette on every evaluation, so the ramp recolors with the
// theme like every other color here.
const RAMP_STOPS =
`{{- define "cell" }}{{ $c := ramp . "linear" 0 "surface" 50 "warning" 80 "error" }}{{ printf " %3d%% " . | bg $c | fg (contrastOn $c) }}{{ end -}}
{{ template "cell" 0 }}{{ template "cell" 25 }}{{ template "cell" 50 }}{{ template "cell" 65 }}{{ template "cell" 80 }}{{ template "cell" 100 }}  ramp · "linear" 0 surface · 50 warning · 80 error`;

const RAMP_STEPS =
`{{- define "cell" }}{{ printf " %3d%% " . | bg (ramp . "step" 0 "surface" 50 "warning" 80 "error") }}{{ end -}}
{{ template "cell" 0 }}{{ template "cell" 25 }}{{ template "cell" 50 }}{{ template "cell" 65 }}{{ template "cell" 80 }}{{ template "cell" 100 }}  ramp · "step" — the same stops as a threshold cascade`;

// `fg`/`bg` accept the whole `ColorSpec.parse` vocabulary, not just the hex the
// color math produces: `"red"` and `"color(203)"` are *symbolic* colors the
// terminal resolves against its own theme, so they can be painted but not
// darkened. One sink, every color that can mean something in a terminal.
const RAMP_FORMS =
`{{ "hex #ff6b6b" | fg "#ff6b6b" }}  ·  {{ "rgb(255,107,107)" | fg "rgb(255,107,107)" }}  ·  {{ "color(203)" | fg "color(203)" }}  ·  {{ "bright_blue" | fg "bright_blue" }}`;

// ─── §4 — Color values (compute → name → paint) ───────────────────────────
//
// The redesign in one scene. `color` and everything in `colorFuncs()` take
// colors and return colors, carried across the template seam as `#RRGGBB`
// strings — so a color holds in a `$var`, prints, and only becomes *style*
// when a sink (`fg`/`bg`) consumes it.
//
// The first row proves it by removing the sinks entirely: `gruvboxCalcEngine`
// registers `colorFuncs()` + `color` and nothing that can paint, so every
// expression lands in the output as the literal hex it evaluates to. The two
// rows below it feed those same expressions to a sink.

const CALC_TMPL =
`{{- $p := color "primary" -}}
color "primary"                  → {{ $p }}
darken $p 3                      → {{ darken $p 3 }}
lighten $p 2                     → {{ lighten $p 2 }}
mix (color "background") $p 50   → {{ mix (color "background") $p 50 }}
contrastOn (color "surface")     → {{ contrastOn (color "surface") }}
ensureContrast "#4b6a8a" $p 4.5      → {{ ensureContrast "#4b6a8a" $p 4.5 }}
shiftHue $p 120                  → {{ shiftHue $p 120 }}
scaleChroma $p 0.2               → {{ scaleChroma $p 0.2 }}
scaleLightness $p 1.25           → {{ scaleLightness $p 1.25 }}
shiftLightness $p -0.08          → {{ shiftLightness $p -0.08 }}`;

// Every swatch picks its own ink with `contrastOn`, so a computed background
// can never end up with unreadable text on it — the old `"auto"` spec form,
// now an ordinary call whose result you can also hold in a `$var`.
const SWATCH_TMPL =
`{{- $p := color "primary" -}}
{{- $d := darken $p 3 -}}
{{- $l := lighten $p 2 -}}
{{- $h := shiftHue $p 120 -}}
{{- $g := scaleChroma $p 0.2 -}}
{{ " darken 3 " | bg $d | fg (contrastOn $d) }}{{ " base " | bg $p | fg (contrastOn $p) }}{{ " lighten 2 " | bg $l | fg (contrastOn $l) }}{{ " hue +120 " | bg $h | fg (contrastOn $h) }}{{ " chroma ×0.2 " | bg $g | fg (contrastOn $g) }}`;

// `contrastOn` maximizes legibility (black or white); `ensureContrast` keeps the
// color recognizably itself and only slides its OKLCH lightness until it
// clears WCAG AA — so the "after" swatch is still blue, just a legible blue.
const READABLE_TMPL =
`{{- $bg  := color "surface" -}}
{{- $raw := "#4b6a8a" -}}
{{ "  raw #4b6a8a on surface  " | bg $bg | fg $raw }}  {{ "  ensureContrast → clears AA  " | bg $bg | fg (ensureContrast $raw $bg 4.5) }}`;

// Same color math, same sinks, no palette: every color is a literal, and
// `contrastOn` still picks the ink. This is what `createRichTextEngine()` gets
// you in one call.
const NO_PALETTE_TMPL =
`{{- $base := "#8f5fd0" -}}
{{ "  base  " | bg $base | fg (contrastOn $base) }}{{ "  darken 3  " | bg (darken $base 3) | fg (contrastOn (darken $base 3)) }}{{ "  hue +120  " | bg (shiftHue $base 120) | fg (contrastOn (shiftHue $base 120)) }}`;

// ─── §5 — Frames (content on a step sequence) ──────────────────────────────
//
// `frames <seconds> <frame> …` draws the frame in progress at the moment the
// template is evaluated, looping, every frame at the width of the widest so
// nothing beside it moves. Holds are seconds, not frame counts: the same
// template plays at this demo's thirty frames a second and at a statusline's
// one. A frame is any fragment, so each carries its own color.

const GAUGE_TMPL =
`{{- $up  := color "success" -}}
{{- $hot := color "warning" -}}
{{- $max := color "error" -}}
{{ "effort " | dim }}{{ frames 1 ("›" | fg $up | bold) 1 ("››" | fg $hot | bold) 1 ("›››" | fg $max | bold) }}{{ " max" | dim }}`;

const STEP_TMPL =
`{{ "waiting" | dim }}{{ frames 0.4 "." 0.4 ".." 0.4 "..." }}  {{ frames 0.5 ("█" | fg (color "primary")) 0.5 " " }}  {{ "each step its own length: " | dim }}{{ frames 2 ("long" | fg (color "accent")) 0.25 ("blink" | fg (color "warning")) }}`;

// `stepped <seconds> <color> …` is the color in progress at the moment, a
// color value like any other, so it goes wherever a color goes: here into
// `ensureContrast`, which keeps each step readable on the ground the template
// names, and then into `fg`.
const SIGNAL_TMPL =
`{{- $bg  := color "surface" -}}
{{- $ink := ensureContrast (stepped 1 "#ff5555" 1 "#f1fa8c" 1 "#50fa7b") $bg 4.5 -}}
{{ "effort " | dim }}{{ frames 1 "›" 1 "››" 1 "›››" | fg $ink | bg $bg | bold }}{{ " max" | dim }}`;

// ─── §6 — Motion (tween, loop, glyphs) ─────────────────────────────────────
//
// `tween <seconds> <ease> <start> <from> <to>` is a number on its way to a
// target and `loop <seconds> <start>` the way through a period, each from a
// moment the template names; both are numbers, so a `$` variable carries
// either into `ramp`, and a ramp read at a moving number is a moving color.
// `glyphs <name> <start>` runs a glyph effect over the piped fragment. Here
// every row's `.since` is the start of the current four-second cycle, the
// way a statusline's state would say when its value last changed.

const TWEEN_TMPL =
`{{- $muted := "dim" -}}
{{- $pct := 85 | tween 0.8 "back-out" .since 20 -}}
{{- $ink := ramp $pct "linear" 0 "success" 50 "warning" 100 "error" -}}
{{ "context " | style $muted }}{{ "■■■" | fg $ink }} {{ printf "%3.0f%%" $pct | fg $ink | bold }}{{ " used" | style $muted }}`;

// A loop started a step later per cell: the ramp's colors travel the row.
const SCROLL_TMPL =
`{{- define "cell" -}}{{- $p := loop 2 . -}}{{- $ink := ramp $p "linear" 0 "primary" 0.5 "accent" 1 "primary" -}}{{ "██" | fg $ink }}{{- end -}}
{{ template "cell" 0 }}{{ template "cell" 0.15 }}{{ template "cell" 0.3 }}{{ template "cell" 0.45 }}{{ template "cell" 0.6 }}{{ template "cell" 0.75 }}`;

const GLYPHS_TMPL =
`{{- $muted := "dim" -}}
{{ "deploying " | glyphs "typewriter" .since | bold }}{{ "watching " | glyphs "wave" 0 | style $muted }}{{ "resolved" | glyphs "scramble" .since | style $muted }}`;


// ─── Section list ──────────────────────────────────────────────────────────

const SECTION_NAMES = ["Push", "Theme Matrix", "Ramps", "Color Values", "Frames", "Motion"];

// ─── Always-visible header ─────────────────────────────────────────────────

const navHintItem = new StaticItem({
  id: "nav-hint",
  render: () => [new Segment("  PgUp/PgDn: sections · Tab: focus · arrows/Ctrl+A·E·U·K: edit · Ctrl+C: exit", dimStyle)],
});

// ─── Demo entry ────────────────────────────────────────────────────────────
//
// runDemo takes the host main.ts builds — in the docs card, the card's
// terminal — as a parameter rather than building its own.

export interface DemoHandle {
  stop(): void;
  /** Settles once the demo has stopped and handed the terminal back. */
  readonly done: Promise<void>;
}

export function runDemo(host: TerminalHost): DemoHandle {
  let drawnIn: TemplateFrame = { time: 0 };

  const animatedEngine = makeAnimatedEngine(TOKYO_NIGHT, () => drawnIn);

  let nextId = 0;

  const uid = (p: string): string => `${p}-${nextId++}`;

  function makeSpacerItem(): StaticItem {
    return new StaticItem({ id: uid("sp"), render: () => [new Segment("")] });
  }

  // A row `reduced` is drawn as for a reader who wants no motion, as any
  // container asks it of what it holds: its frame says `reducedMotion`, and
  // every template in it is drawn reduced.
  function makeDemoRow(label: string, template: string, engine: Engine<RichText>, scope: () => unknown = () => ({}), reduced = false): DemoRow {
    const input = new TextInput({
      value: template,
      id: uid("ti"),
      multiline: true,
      wrap: templateAtomWrap,
      minRows: 1,
      maxRows: 10,
      scrollIndicator: "indices",
    });
    const combinedItem = new StaticItem({
      id: uid("row"),
      render: (opts) => {
        const drawn = reduced ? { ...opts, reducedMotion: true } : opts;
        drawnIn = templateFrame(drawn);
        return buildRowSegments(input, label, engine, scope, drawn);
      },
    });

    return { combinedItem, input, spacer: makeSpacerItem() };
  }

  function makeSection(title: string, rows: DemoRow[], extraVisibleItems: StaticItem[] = []): Section {
    const headerItem = new StaticItem({
      id: uid("hdr"),
      render: (opts) => new Rule(new RichText(title, { style: cyanBoldStyle }), { style: cyanBoldStyle }).render(opts),
    });
    const headerSpacer  = makeSpacerItem();
    const trailingSpacer = makeSpacerItem();

    return {
      view: new Group(
        headerItem, headerSpacer,
        ...rows.flatMap((r) => [r.combinedItem, r.spacer]),
        ...extraVisibleItems,
        trailingSpacer,
      ),
    };
  }

  const pushRow = makeDemoRow("edit a $var → every use updates", PUSH_TMPL, tokyoEngine);

  const pushPanelItem = new StaticItem({
    id: uid("push-panel"),
    render: (opts) => {
      const tmpl = pushRow.input.value;  // MobX subscription
      const bodyRenderable: Renderable = { render: (o) => renderTemplate(tokyoEngine, tmpl, {}, o) };
      const title = new RichText(" git push ", { style: cyanBoldStyle, end: "" });
      return new Panel(bodyRenderable, { borderStyle: cyanBoldStyle, title, padding: [1, 2] }).render(opts);
    },
  });

  const pushPanelLabel = new StaticItem({
    id: uid("push-lbl"),
    render: () => [new Segment("  composed into Panel", dimStyle)],
  });

  const secPush = makeSection(
    "Push — pipes + reusable $style at scale",
    [pushRow],
    [pushPanelLabel, pushPanelItem],
  );

  const noticeRow = makeDemoRow("edit $bg → ink and bg both shift", NOTICE_TMPL, GALLERY_THEMES[0]![1]);

  const themeGridItem = new StaticItem({
    id: uid("theme-grid"),
    render: (opts) => {
      const tmpl = noticeRow.input.value;
      const swatchTmpl =
        `{{ "██" | fg (color "primary") }}{{ "██" | fg (color "accent") }}{{ "██" | fg (color "success") }}{{ "██" | fg (color "warning") }}{{ "██" | fg (color "error") }}`;
      // The notice is several lines; each sits in the notice column, under the
      // theme's name and swatch rather than back at the left edge.
      const noticeWidth = opts.maxWidth - 42;
      const under = new Segment(" ".repeat(40));
      return GALLERY_THEMES.flatMap(([name, engine]) => {
        const head = [
          new Segment(`  ${name.padEnd(22)}`, dimStyle),
          ...Segment.adjustLineLength(renderTemplate(engine, swatchTmpl, {}, { ...opts, maxWidth: 14 }), 14),
          new Segment("  "),
        ];
        const notice = Segment.splitLines(renderTemplate(engine, tmpl, {}, { ...opts, maxWidth: noticeWidth }));
        // An emptied template still leaves the theme its row.
        return (notice.length > 0 ? notice : [[]]).flatMap((line, row) => [
          ...(row === 0 ? head : [under]),
          ...Segment.adjustLineLength(line, noticeWidth),
          new Segment("\n"),
        ]);
      });
    },
  });

  const secThemeMatrix = makeSection(
    "Theme matrix — same template, every theme",
    [noticeRow],
    [themeGridItem],
  );

  const secRamps = makeSection("Ramps — lightness · mixing · the fg color vocabulary", [
    makeDemoRow("primary luminance (7-step)",  RAMP_LUM,   gruvboxEngine),
    makeDemoRow("mix toward accent (× $bg)",   RAMP_MIX,   gruvboxEngine),
    makeDemoRow("ramp, linear (OKLCH stops)",  RAMP_STOPS, gruvboxEngine),
    makeDemoRow("ramp, step (threshold cascade)", RAMP_STEPS, gruvboxEngine),
    makeDemoRow("hex / rgb() / color(N) / named", RAMP_FORMS, gruvboxEngine),
  ]);

  const secColorValues = makeSection("Color values — compute · name · paint", [
    makeDemoRow("no sinks → colors print as hex", CALC_TMPL,     gruvboxCalcEngine),
    makeDemoRow("the same, painted (contrastOn)",  SWATCH_TMPL,   gruvboxEngine),
    makeDemoRow("contrastOn vs ensureContrast",        READABLE_TMPL, gruvboxEngine),
    makeDemoRow("ensureContrastFunc at 256 colors",   READABLE_TMPL, gruvbox256Engine),
    makeDemoRow("createRichTextEngine() — literals", NO_PALETTE_TMPL, themelessEngine),
  ]);

  const secFrames = makeSection("Frames — content stepped in seconds, drawn for the frame's time", [
    makeDemoRow("one-second frames at one width", GAUGE_TMPL, animatedEngine),
    makeDemoRow("steps are seconds, and may differ", STEP_TMPL, animatedEngine),
    makeDemoRow("stepped color, kept readable", SIGNAL_TMPL, animatedEngine),
  ]);

  // A completed one-shot can sleep until the start of the next four-second cycle.
  const cycle = (): { since: number } => {
    const since = Math.floor(drawnIn.time / 4) * 4;
    drawnIn.onValidity?.({ validFrom: since, validUntil: since + 4 });
    return { since };
  };

  const secMotion = makeSection("Motion — tween, loop and glyphs, from a moment the template names", [
    makeDemoRow("a tween, read through a ramp", TWEEN_TMPL, animatedEngine, cycle),
    makeDemoRow("a ramp scrolling", SCROLL_TMPL, animatedEngine, cycle),
    makeDemoRow("glyph effects on fragments", GLYPHS_TMPL, animatedEngine, cycle),
    makeDemoRow("the tween, reduced motion", TWEEN_TMPL, animatedEngine, cycle, true),
    makeDemoRow("the glyphs, reduced motion", GLYPHS_TMPL, animatedEngine, cycle, true),
  ]);

  const sections: Section[] = [secPush, secThemeMatrix, secRamps, secColorValues, secFrames, secMotion];

  const headerSpacer = makeSpacerItem();

  // The section on show is the one the state names; its inputs are the only
  // ones on the frame, so they are the only ones focus moves among, and
  // switching sections moves focus to the new section's first.
  // [LAW:no-shared-mutable-globals] Each running terminal owns its navigation and playback.
  const state = new AppState();
  const appTitleItem = new StaticItem({
    id: "app-title",
    render: () => {
      const idx = state.sectionIdx;
      return [
        new Segment("  @promptctl/rich-js · Template Bindings", Style.parse("bold")),
        new Segment(`   §${idx + 1}/${sections.length}: ${SECTION_NAMES[idx] ?? ""}`, cyanBoldStyle),
      ];
    },
  });
  const app = new WidgetApp({
    host,
    surface: "alternate",
    view: () => new Group(appTitleItem, navHintItem, headerSpacer, sections[state.sectionIdx]!.view),
  });

  // Section nav uses PageUp / PageDown rather than Ctrl+P/Ctrl+N — the latter
  // are readline line-motion bindings that TextInput consumes for cursor
  // up/down inside the editable templates. PageUp/PageDown have no readline
  // meaning, so the two layers don't fight over the same keys. Not Ctrl+PgUp/
  // PgDn: in the docs card the browser reserves those for switching tabs, and
  // the page never sees them. For the same reason the hint leaves out Ctrl+W.
  // High-priority: these run BEFORE the focused widget, so a focused
  // TextInput can't swallow the section-nav keys. Stopping the event keeps
  // the focused widget from also reacting to the same press.
  app.onKey((event) => {
    const n = sections.length;
    if (event.key === "pageup") state.prev(n);
    else if (event.key === "pagedown") state.next(n);
    else return;
    event.stop();
  }, { priority: "high" });

  return { stop: () => app.stop(), done: app.run() };
}
