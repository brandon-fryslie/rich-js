// Core primitives
export {
  cellLen,
  setCellSize,
  splitText,
  chopCells,
  cellFit,
  graphemes,
  asCellCol,
  asCodePoint,
} from "./core/cells.js";
export type { CellCol, CodeUnit, CodePoint } from "./core/cells.js";

export {
  ColorRgba,
  ColorTable,
  ColorDepth,
  ColorSpec,
  ColorParseError,
  TerminalTheme,
  type TerminalColors,
  parseRgbHex,
  parseRgbaHex,
  parseHexColor,
  blendRgb,
  explicitColorSystem,
  explicitOutputTarget,
  resolveColorSystem,
  detectColorSystem,
  resolveOutputTarget,
  STANDARD_TABLE,
  EIGHT_BIT_TABLE,
  WINDOWS_TABLE,
  ANSI_COLOR_NAMES,
  ALL_UNDERLINES,
} from "./core/color.js";
export type { ColorSystemName, DetectColorOptions, OutputTarget, DestinationOptions, UnderlineSupport } from "./core/color.js";
export type { TextOrder } from "./core/text-order.js";

// Perceptually-uniform color space (manipulation, adjustment).
export {
  Oklch,
  IDENTITY,
  INVERT_LIGHTNESS,
  isIdentityKey,
} from "./core/oklch.js";
export type { ColorAdjustment, OklchWeights } from "./core/oklch.js";

// Themes — semantic palettes (distinct from ColorTable quantization LUTs)
export { Palette } from "./themes/palette.js";
export type { AccentRole, BaseRole, PaletteRole, PaletteRoles, ShadedRole } from "./themes/palette.js";
export type { HarmonyHue, HarmonyRole } from "./themes/harmony.js";
// The one checkpoint turning an author-written color string — a palette
// variable name or a `#RRGGBB` literal — into a color. [LAW:parse-dont-validate]
export { resolveColorRef, ColorRefError } from "./themes/colorRef.js";
export { buildPalette } from "./themes/buildPalette.js";
// Text on a ground: Textual's text roles drawn on the background they sit on.
export { textOn, readsOn, isTextIntent, TEXT_FITS, TEXT_INTENTS, floorOn, DRAWN_AT_TRUECOLOR } from "./themes/text-on.js";
export type { TextIntent, TextFit, TextRequest, DrawnAt } from "./themes/text-on.js";
export type { BaseColors, StatedRoles } from "./themes/buildPalette.js";
export {
  DEFAULT_TERMINAL_THEME,
  MONOKAI,
  SVG_EXPORT_THEME,
  NORD,
  GRUVBOX,
  DRACULA,
  TOKYO_NIGHT,
  FLEXOKI,
  CYBERPUNK,
  CATPPUCCIN_MOCHA,
  CATPPUCCIN_LATTE,
  CATPPUCCIN_FRAPPE,
  CATPPUCCIN_MACCHIATO,
  SOLARIZED_DARK,
  SOLARIZED_LIGHT,
  ROSE_PINE,
  ROSE_PINE_MOON,
  ROSE_PINE_DAWN,
  ATOM_ONE_DARK,
  ATOM_ONE_LIGHT,
  TEXTUAL_DARK,
  TEXTUAL_LIGHT,
  TEXTUAL_ANSI,
} from "./themes/terminalThemes.js";
export { getThemePalette, listThemePalettes } from "./themes/registry.js";
export type { ThemeName } from "./themes/registry.js";
export {
  adjustPalette,
  adjustmentForRoot,
  isHueLocked,
  HUE_LOCKED_ROOTS,
} from "./themes/adjust.js";
// WCAG contrast toolkit — accessibility-aware color for styled output.
// `ensureContrast` keeps a color's hue and only slides its OKLCH lightness to
// meet the ratio, so themed text stays themed; `contrastFor` picks black/white
// from scratch when there is no color to preserve.
// `ensureContrastToward` takes the pole as an argument, so one color held to a
// floor on several grounds slides the same way on each.
// `lighten`/`darken` slide a color's HSL lightness by whole "levels" (each
// level ≈ 10%), returning a new ColorRgba — the relative transform a consumer
// reaches for to tint a resolved color against itself (e.g. a focused-while-open
// menu cell lightening its inherited background) without re-deriving from a
// palette name. Negative levels invert (lighten(c,-n) === darken(c,n)).
// `rgbToHsl`/`hslToRgb`: sRGB to and from HSL, the space `darken`/`lighten`
// step lightness in.
export {
  lighten,
  darken,
  rgbToHsl,
  hslToRgb,
  relativeLuminance,
  contrastRatio,
  contrastFor,
  ensureContrast,
  ensureContrastToward,
  ensureMinimumDelta,
  compositedColor,
} from "./themes/colorMath.js";
export type { Hsl } from "./themes/colorMath.js";
// A number → a color through ordered stops, interpolated in OKLCH — the one
// color operation whose input is a measurement rather than a color, so a
// gradient (or, with the `step` ease, a threshold cascade) stays inside the
// theme system instead of being computed beside it.
export { ColorRamp } from "./themes/ramp.js";
export type { ColorStop, RampMotion } from "./themes/ramp.js";
// Progress in [0, 1]: phases turn seconds into it, eases reshape it. One
// vocabulary for ramps and time-based effects alike, CSS's names throughout.
export { EASES, WrapMode, stepSequence, cubicBezier, parseEasing, spring, steps } from "./core/easing.js";
export type { StepSequence, Easing, SpringOptions, StepPosition, Timing } from "./core/easing.js";
// A value for a time, and when it next changes: the one type every kind of
// motion is an instance of — step sequences, frame sequences, spinners, effects.
export { Animation, cyclic } from "./core/animation.js";
// What every animation answers whatever its values — the type a generic
// animation implements, and what `Animation.of` and `map` take.
export type { Reads, ReadsKey, Behavior } from "./core/animation.js";
// A number eased from one value to another over seconds, then held: the
// value animation a fill, a counter or a width moves by instead of jumping.
export { tween } from "./core/tween.js";
// The map from the host's clock to the time an animation is asked for:
// pause, reverse, scrub and speed, once, above every kind of motion.
export { Timeline } from "./core/timeline.js";
// What a host — a Live, an App — draws: a renderable, a renderable for a
// time, or an animation of one, which says when what it draws changes.
export { drawView } from "./core/view.js";
export type { DrawnView, HostTime, View } from "./core/view.js";
// The time source and timer whoever draws frames is handed, and the one
// parser of the rate it ticks at.
export { frameRate, systemClock } from "./core/clock.js";
export type { Clock, FrameRate } from "./core/clock.js";

export {
  Style,
  StyleSyntaxError,
  StyleStack,
  Theme,
  NULL_STYLE,
  DEFAULT_STYLES,
} from "./core/style.js";
export { caretMark } from "./core/style.js";
export type { Attributes, CaretMark, CaretShape, Underline, UnderlineKind, ValidityInterval, StyleOptions, TextStyle, LayeredStyle } from "./core/style.js";
export type { Attention, Chrome, NotificationClick, NotificationUrgency, PointerShape, SemanticMark, SessionStatus } from "./core/terminal-requests.js";
export { declareCapabilities } from "./core/terminal-capabilities.js";
export type { Evidence, Layer, LayerDeclaration, TerminalCapabilities, TerminalFeaturesOption, TerminalFeatures, TerminalPolicy, TerminalSend } from "./core/terminal-capabilities.js";

export {
  Segment,
  ControlType,
} from "./core/segment.js";
export type { ControlCode } from "./core/segment.js";
export { sealed } from "./core/seal.js";
export type { Anchor } from "./core/anchor.js";

export { Box } from "./core/box.js";
export type { EdgeChars, ContentChars, RowLevel, SubstituteOptions } from "./core/box.js";
export {
  ASCII,
  ASCII2,
  ASCII_DOUBLE_HEAD,
  SQUARE,
  SQUARE_DOUBLE_HEAD,
  MINIMAL,
  MINIMAL_HEAVY_HEAD,
  MINIMAL_DOUBLE_HEAD,
  SIMPLE,
  SIMPLE_HEAD,
  SIMPLE_HEAVY,
  HORIZONTALS,
  ROUNDED,
  HEAVY,
  HEAVY_EDGE,
  HEAVY_HEAD,
  DOUBLE,
  DOUBLE_EDGE,
  MARKDOWN,
} from "./core/box.js";

// Protocol
export {
  render,
  isRenderable,
  isMeasurable,
  withCellWidth,
  withBoundedWidth,
  insetHeight,
  stackedHeight,
  regionRows,
  fitHeight,
  getStyle,
} from "./core/protocol.js";
export type {
  RenderOptions,
  OverflowMethod,
  Justify,
  Height,
  Renderable,
  Measurable,
  Visibility,
  StyleErrorHandler,
  FrameHost,
  HostFrame,
} from "./core/protocol.js";
export type { Unsubscribe } from "./core/subscription.js";

// Measurement
export { Measurement, measureRenderables } from "./core/measure.js";

// Text
export { Span, RichText, RichTextBuilder } from "./core/text.js";
export type { WordSegmenter } from "./core/wrap.js";
export type { Direction, RichTextOptions, WrapOptions } from "./core/text.js";

// Strip + Separator
export {
  Strip,
  CellSeparator,
  joinOwners,
  SEAM_MIN_DELTA_E,
  SEPARATORS,
  END_CAPS,
  SEPARATOR_STYLES,
  separatorNamed,
  gradientSeam,
} from "./core/strip.js";
export type {
  StyledRenderable,
  Separator,
  JoinContext,
  JoinOwners,
  SeparatorSeam,
  EndCaps,
  SeamForm,
  CapsForm,
  SeamCell,
  JoinCell,
  CellColor,
  Paint,
  SeparatorSpec,
} from "./core/strip.js";

// renderToString — stateless one-shot emission
export {
  renderToString,
  segmentToString,
  segmentsToString,
} from "./core/render.js";
export type { RenderToStringOptions } from "./core/render.js";

// OSC 8 hyperlink wire grammar — for consumers that read rendered bytes back
export { OSC8, osc8Sequences } from "./core/osc8.js";
export type { Osc8Sequence } from "./core/osc8.js";

// ANSI bytes back into styled text
export { AnsiDecoder, decodeAnsi } from "./core/ansi.js";
export type { AnsiDecoderOptions } from "./core/ansi.js";

// Markup plugin tags
export {
  MarkupRegistry,
  globalMarkupRegistry,
  renderMarkup,
} from "./core/markup.js";
export type {
  MarkupTagContext,
  MarkupTagHandler,
  RenderMarkupOptions,
} from "./core/markup.js";

// Emoji
export { EMOJI, emojiReplace, Emoji, NoEmoji } from "./core/emoji.js";

// Markup
export { MarkupError, MarkupSyntaxError, escape as escapeMarkup } from "./core/markup.js";

// Highlighter
export {
  Highlighter,
  NullHighlighter,
  RegexHighlighter,
  ReprHighlighter,
  JSONHighlighter,
  ISO8601Highlighter,
} from "./core/highlighter.js";

// Pretty
export { Pretty } from "./core/pretty.js";
export type { PrettyOptions } from "./core/pretty.js";

// JSON
export { JSONRenderable } from "./core/json.js";
export type { JSONOptions } from "./core/json.js";

// Spinner data
export { SPINNERS, DEFAULT_SPINNER } from "./core/spinnerData.js";
export type { SpinnerData } from "./core/spinnerData.js";

// Console
export { Console } from "./core/console.js";
export type {
  ConsoleOptions,
  ConsoleSink,
  ConsoleStream,
  ConsoleEnvironment,
  AppNotifyOptions,
  NotifyOptions,
  PrintOptions,
} from "./core/console.js";
export type { Env } from "./core/env.js";

// Renderables
export { Constrain } from "./renderables/constrain.js";
export { Effected, confined, drawnOf } from "./renderables/effect.js";
export type { CellAttributes, CellColors, CellLook, Drawn, Effect, EffectCell, EffectedOptions, EffectFrame, ListedCell, Pair, Placed } from "./renderables/effect.js";
export {
  ATTRIBUTE_DEFAULTS,
  EFFECT_CATALOGUE,
  EFFECT_CURVES,
  EFFECT_LIGHTS,
  LOOP_LIGHTS,
  blink,
  dapple,
  dissolveOut,
  ember,
  fadeIn,
  gradient,
  sampleAndHold,
  layered,
  onColors,
  pulse,
  shimmer,
  sparkle,
  steppedInk,
  tide,
  wheel,
} from "./renderables/effects.js";
export type { AttributeLoopName, Blink, ColorStep, Curve, EffectTarget, Field, LightLoopName, Loop, LoopName, ColorModifier, Transition, TransitionName } from "./renderables/effects.js";
export { crossfade, wipe } from "./renderables/change.js";
export type { Between, Change } from "./renderables/change.js";
export { lifecycle, throughColors, throughGlyphs } from "./renderables/lifecycle.js";
export type { Half, Lifecycle, LifecycleOptions } from "./renderables/lifecycle.js";
export { marquee, scroll } from "./renderables/scroll.js";
export type { MarqueeOptions, ScrollOptions } from "./renderables/scroll.js";
export { GlyphEffected } from "./renderables/glyph-effect.js";
export type { DrawnGlyphs, GlyphCell, GlyphEffect, GlyphEffectedOptions, GlyphFrame } from "./renderables/glyph-effect.js";
export { GLYPH_DEFAULTS, GLYPH_EFFECT_CATALOGUE, backspace, caseWave, marchingAnts, particles, scramble, scrambleOut, typewriter } from "./renderables/glyph-effects.js";
export type { CaseWave, GlyphLoopName, GlyphTransition, GlyphTransitionName, MarchingAnts, Particles } from "./renderables/glyph-effects.js";
export { Align } from "./renderables/align.js";
export type { Alignment } from "./core/place.js";
export { Padding } from "./renderables/padding.js";
export type { PaddingDimensions } from "./renderables/padding.js";
export { Viewport, ViewportPerKey, SCROLLBAR } from "./renderables/viewport.js";
export { ListView } from "./renderables/list-view.js";
export { moveSelection } from "./core/selection.js";
export type { ListViewOptions } from "./renderables/list-view.js";
export type { Scrollbar, ScrollbarPart, ViewportOptions } from "./renderables/viewport.js";
export { Rule } from "./renderables/rule.js";
export type { RuleAlign, RuleOptions } from "./renderables/rule.js";
export { Panel } from "./renderables/panel.js";
export type { PanelOptions } from "./renderables/panel.js";
export { Group } from "./renderables/group.js";
export { ProgressBar } from "./renderables/progressBar.js";
export type { ProgressBarOptions } from "./renderables/progressBar.js";
export { Spinner } from "./renderables/spinner.js";
export type { SpinnerOptions } from "./renderables/spinner.js";
export { FrameSequence } from "./renderables/frames.js";
export type { Frame } from "./renderables/frames.js";
export { Table, type Column } from "./renderables/table.js";
export type { TableOptions, ColumnOptions } from "./renderables/table.js";
export { Tree } from "./renderables/tree.js";
export type { TreeNodeOptions, TreeOptions } from "./renderables/tree.js";
export { Columns } from "./renderables/columns.js";
export type { ColumnsOptions } from "./renderables/columns.js";
export { FlexStrip } from "./renderables/flexStrip.js";
export type { FlexStripOptions, FlexAlign, FlexStripFit, StripPart, StripRun, StripSpan } from "./renderables/flexStrip.js";
export { Live } from "./renderables/live.js";
export type { LiveOptions } from "./renderables/live.js";
export { Status } from "./renderables/status.js";
export type { StatusOptions } from "./renderables/status.js";
export {
  Progress,
  TextColumn,
  BarColumn,
  TaskProgressColumn,
  TimeRemainingColumn,
  TimeElapsedColumn,
  SpinnerColumn,
  MofNCompleteColumn,
  track,
} from "./renderables/progress.js";
export type {
  MofNCompleteColumnOptions,
  ProgressColumn,
  ProgressOptions,
  SpinnerColumnOptions,
  Task,
  TaskOptions,
  TaskUpdateOptions,
  TimeRemainingColumnOptions,
} from "./renderables/progress.js";
export { Prompt, IntPrompt, FloatPrompt, Confirm } from "./renderables/prompt.js";
export type { ConfirmOptions, PromptInput, PromptOptions } from "./renderables/prompt.js";
export { Traceback } from "./renderables/traceback.js";
export type { TracebackOptions } from "./renderables/traceback.js";
export { Syntax } from "./renderables/syntax.js";
export type { SyntaxLanguage, SyntaxOptions } from "./renderables/syntax.js";
export { Markdown } from "./renderables/markdown.js";
export type { MarkdownOptions } from "./renderables/markdown.js";
export { Layout } from "./renderables/layout.js";
export type { LayoutOptions } from "./renderables/layout.js";

// The barrel stops at `renderables/`, and the two subsystems above it are reached
// through their own `package.json#exports` subpaths instead:
//
//   `@promptctl/rich-js/widgets`            — the interactive layer  (pulls in `mobx`)
//   `@promptctl/rich-js/template-bindings`  — the styling vocabulary (pulls in
//                                             `@promptctl/go-template-js`)
//
// `@promptctl/rich-js/host` is a third subpath but a different kind of thing: the
// terminal seam has no third-party dependency at all, and sits on its own subpath
// because it is what a *non*-interactive program reaches for. Folding it into either
// neighbour is what the split was undoing — inside `widgets/` it charged mobx to
// consumers who only wanted to write bytes; in this barrel it would put an I/O
// capability in front of consumers who never touch a terminal directly.
//
// `export … from` is a static edge, so anything named here is *evaluated* by every
// consumer, including one that only wanted a Table. Re-exporting the two subsystems
// therefore charged their dependencies to the whole package — mobx and, transitively,
// @noble/hashes. The subpaths make that cost something a consumer opts into, the same
// bargain `src/node/` strikes for Node built-ins.
//
// This is also why there is no widget list here to keep in sync: `src/widgets/index.ts`
// is that list, and a copy of it in this file would be a second one to drift from.
