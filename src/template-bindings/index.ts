/**
 * rich-js template bindings — public entry point.
 *
 * [LAW:one-source-of-truth] This module is the public entry point for
 * rich-js's styling vocabulary as `@promptctl/go-template-js` template
 * functions. The split between the two exported registrations is exactly the
 * split between what needs a theme and what does not:
 *
 * - `richTextFuncs()` — the color sinks (`fg`/`bg`), the palette-free color
 *   math (`darken`, `mix`, `contrastOn`, the OKLCH axes …), text attributes,
 *   and `link`. Needs no configuration; safe to register unconditionally. A
 *   consumer with no theme system still gets the complete color vocabulary by
 *   feeding it hex literals.
 * - `paletteFuncs(getPalette)` — `color` and `ramp`, which resolve a palette
 *   name, and `textOn`, a theme's text on a ground. This is the *only*
 *   registration that knows a palette exists. [LAW:one-way-deps]
 * - `withAnimation(config)` — the engine config with `frames`,
 *   `stepped`, `tween`, `loop` and `glyphs` registered, drawn for a moment on
 *   a timeline, and the two engine hooks their validity intervals reach the frame through
 *   installed beside them. It is the only registration that knows the
 *   template is evaluated at a time, and the time and the timeline are the
 *   host's to hand in (`./animation-funcs.ts`).
 *
 * `createRichTextEngine()` wires up `richTextFuncs()` only — it cannot supply a
 * palette. Consumers that name theme colors call `paletteFuncs(getPalette)`
 * and merge it into their own engine config.
 *
 * Colors compose by nesting, like every other function:
 * `{{ fg (darken (color "primary") 2) (bold "x") }}`. There is no second
 * markup grammar and no color-spec mini-language — the template *is* the
 * composition mechanism.
 *
 * Fragment type: `RichText`. Chosen because it is the library's primary
 * text type (implements `Renderable` + `Measurable`), composes via
 * `append`, and flows directly into the existing render pipeline with no
 * adapter. Top-level template expressions emit as `RichText[]` — natural
 * for cases where a single template produces multiple independently
 * addressable fragments (e.g. multiple top-level `link` calls, each
 * carrying its own URL).
 */

import { createEngine, type Engine, type FuncMap } from "@promptctl/go-template-js";
import { RichText } from "../core/text.js";
import { Style } from "../core/style.js";
import { Segment } from "../core/segment.js";
import type { RenderOptions } from "../core/protocol.js";
import { render } from "../core/protocol.js";
import { templateFrame } from "./animation-funcs.js";
import { richTextStyleFuncs } from "./style-funcs.js";
import { colorFuncs, type DrawnAt } from "./color-funcs.js";

export { paletteFuncs, type TextPlace } from "./palette-funcs.js";
export { colorFuncs, ensureContrastFunc, type DrawnAt } from "./color-funcs.js";
export { withAnimation, templateFrame, type AnimationOptions, type TemplateFrame } from "./animation-funcs.js";

/**
 * Funcs registered by the rich-js binding — the color sinks, the palette-free
 * color math, text attributes, and the `link` cell-splitter. Nothing here
 * needs a theme; the ones that do (`color`, `ramp`, `textOn`) ship separately
 * via `paletteFuncs(getPalette)`, merged consumer-side. `drawnAt` is forwarded to
 * `colorFuncs` — the depth `ensureContrast` measures at, truecolor when omitted.
 *
 * `FuncMap` is not parameterised over `T` in `@promptctl/go-template-js` — the engine's
 * `T` lives on the `Engine`/`EngineConfig`, and per-function input/output
 * types are carried as runtime `argTypes` on each `TemplateFunc`. The map
 * therefore *type-checks* against any `EngineConfig<T>.funcs`, but the
 * functions returned here are only *runtime-compatible* with
 * `Engine<RichText>`: each style function returns a `RichText` and
 * requires its lifted child to be a `RichText` (enforced by an
 * `instanceof` check that throws on misuse). Consumers merging this map
 * into a wider engine must keep `T = RichText`; merging into an engine
 * whose `T` is something else will compile but fail at evaluation time.
 */
// [LAW:one-source-of-truth] The truecolor default lives on `colorFuncs` alone;
// an omitted `drawnAt` is forwarded as omitted.
export function richTextFuncs(drawnAt?: () => DrawnAt): FuncMap {
  return { ...richTextStyleFuncs(), ...colorFuncs(drawnAt) };
}

/**
 * Construct an `Engine<RichText>` with the rich-js style-function set
 * registered. Consumers that already manage their own engine should call
 * `richTextFuncs()` and merge the result into their own `createEngine`
 * configuration; consumers that just want rich-js styling can use this
 * factory directly.
 *
 * `fromString` lifts text literals into `RichText`. `toString` flattens a
 * `RichText` to its plain text — the engine's no-silent-flatten guard uses
 * this only for `printf "%s"` / `"%q"` and `print*` slots, where ANSI is
 * not desired anyway.
 */
export function createRichTextEngine(): Engine<RichText> {
  return createEngine<RichText>({
    fromString: (s) => new RichText(s),
    isT: (v) => v instanceof RichText,
    toString: (rt) => rt.plain,
    funcs: richTextFuncs(),
  });
}

// [LAW:one-source-of-truth] Every field but `errorStyle` is `RenderOptions`'
// own and reaches the render as given, so a renderable wrapping a template
// forwards the options it was handed whole and there is no second list of
// which ones get through.
export interface RenderTemplateOptions extends Partial<RenderOptions> {
  /**
   * Defaults to 400 — large enough that downstream `splitLines` /
   * `adjustLineLength` clipping decides actual width, matching the typical
   * "render wide, fit on output" pipeline. The error line is fitted to it too,
   * so only a caller that passes the width it draws at sees a cut error end in
   * `…` rather than be cropped by whatever draws it.
   */
  maxWidth?: number;
  /** The error line's style, a `Style.parse` spec (default `"red dim"`). */
  errorStyle?: string;
}

/**
 * Compile a template source against `engine` and render the result to a
 * flat `Segment[]`. The 90%-case convenience over chaining `engine.compile`,
 * `RichText.fromFragments`, and `.render` by hand:
 *
 * - Runs `engine.compile(source)(scope, templateFrame(options))` to get the engine's `RichText[]`.
 * - Flattens that fragment list into a single styled `RichText` via
 *   `RichText.fromFragments` so every fragment's wrapping style survives.
 * - Renders to a `Segment[]` with the given render options — `maxWidth`,
 *   `theme`, `onStyleError` and the rest — as a terminal unless they say not.
 * - On a parse/evaluate failure, emits a single dim styled
 *   `[error: <message>]` segment, one line fitted to `maxWidth`, the caller
 *   can drop into their layout. No bespoke fallback wiring required at every
 *   call site.
 *
 * Only compile, evaluate and flatten are inside the `try`: the error line reports a
 * template that failed, nothing else. Whatever the render throws — a style
 * error an `onStyleError` handler rethrew, or a fault in the render itself —
 * leaves this function rather than being folded into an `[error: …]` line.
 *
 * [LAW:single-enforcer] One place owns "render a template to segments,
 * degrade gracefully when the template fails" — every consumer that wants this exact
 * shape reads from here rather than re-implementing the same try/catch +
 * error-formatting glue.
 *
 * For the 10% — custom error UX, intermediate access to the `RichText`,
 * pre-compiled templates re-used many times — call the engine directly
 * and use `RichText.fromFragments` to flatten. This helper is sugar for
 * the live-render case (e.g. a preview pane), not a replacement for the
 * compile-once-evaluate-many pattern.

 */
export function renderTemplate(
  engine: Engine<RichText>,
  source: string,
  scope: unknown = {},
  options?: RenderTemplateOptions,
): Segment[] {
  const { errorStyle, ...renderOptions } = options ?? {};
  const maxWidth = renderOptions.maxWidth ?? 400;
  const draw = { isTerminal: true, ...renderOptions, maxWidth };
  // Flattening belongs to the template: a scope value the engine passes
  // through unlifted fails here, and that is a template that failed.
  let text: RichText;
  try {
    text = RichText.fromFragments(engine.compile(source)(scope, templateFrame(draw)));
  } catch (e) {
    return [new Segment(errorLine(e, maxWidth), safeErrorStyle(errorStyle))];
  }
  return Array.from(render(text, draw));
}

/**
 * A caught error as the one line `renderTemplate` promises. The summary is the
 * error's `message` — `String(e)` on an engine error appends a multi-line code
 * frame — and a host function can itself throw a multi-line message.
 * Any whitespace that is not a plain space — a line break, or a tab, whose stop depends on the column the line is set at and so
 * cannot be measured here — folds, with the spaces around it, to one space.
 *
 * [LAW:one-source-of-truth] The line fits the same `maxWidth` the success path
 * draws at, not a width of its own, and a cut ends in an ellipsis so it never
 * reads as the whole message.
 */
function errorLine(e: unknown, maxWidth: number): string {
  const summary = (e instanceof Error ? e.message : String(e)).replace(/\s*[^\S ]\s*/g, " ");
  return new RichText(`[error: ${summary}]`).truncate(maxWidth).plain;
}

// [LAW:single-enforcer] The error-path Style must not itself throw, or
// the whole "degrade gracefully" promise of renderTemplate is broken. A
// bogus user-supplied `errorStyle` spec falls back to a hard-coded safe
// Style — never propagates the parse failure to the caller.
const FALLBACK_ERROR_STYLE = new Style({ color: "red", dim: true });
function safeErrorStyle(spec: string | undefined): Style {
  if (spec === undefined) return FALLBACK_ERROR_STYLE;
  try {
    return Style.parse(spec);
  } catch {
    return FALLBACK_ERROR_STYLE;
  }
}
