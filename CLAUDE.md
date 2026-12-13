# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What is this project?

A TypeScript port of Python's [Rich](https://github.com/Textualize/rich) library — rich text and beautiful formatting in the terminal. Targeting Node.js >= 20; `package.json#engines` is the authority on the exact floor.

## Commands

```bash
npm run build          # tsc → dist/
npm run test           # vitest run (all tests)
npx vitest run test/core/color.test.ts   # single test file
npx vitest run -t "test name"            # single test by name
npm run lint           # three type-check passes — see below
npm run docs:dev       # serve the VitePress site
npm run docs:build     # produce the static site (dead-link gate)
npm run demo:build     # scripts/build-demos.ts: tsconfig.demo.json → dist-demo/
npm run test:demos     # playwright, e2e/, against the built docs site
```

`npm run lint` is not one pass and not just `src/`. It is:

```
tsc --noEmit && tsc -p tsconfig.scripts.json && tsc -p tsconfig.test.json
```

Four tsconfigs exist — `tsconfig.json` (src), `tsconfig.scripts.json`, `tsconfig.test.json`, `tsconfig.demo.json` — and lint runs the first three. `test/` is type-checked, so a broken type in a test fails lint even when vitest is green. `tsconfig.demo.json` is driven by the demo scripts instead.

Individual demos each have their own script (`npm run demo`, `sessions`, `dash`, `strip`, `template-bindings`, `themes-and-color-studio`, …); `package.json` is the list.

## Architecture

### docs/ is the description of this library

Follow the [documentation and demos principle](AGENTS.md#documentation-and-demos) when choosing examples and featured workflows.

`docs/` is a published VitePress site and the single place the library's surface is described in prose. There is no separate specification directory; there is no roadmap document. If you need to know what a subsystem does, read its page in `docs/`, then read the source — the source carries the design rationale in module-header comments and is the authority when the two disagree.

When you add a page, add it to `guideSidebar` in `docs/.vitepress/sidebar.ts` — not `config.ts`, which only imports the regions and derives the Guide nav's `activeMatch` from `guideSidebar`, so the sidebar entry is also what gives the page its nav highlight. The split exists so a unit test can read the regions without loading `config.ts`; `sidebar.ts`'s header owns that argument.

That is the only list, and it is now checked. It used to be two hand-copied lists, and they had already drifted: `strip` was in neither, so a substantial page was reachable only by search. `test/docs/page-reachability.test.ts` fails when the regions and `docs/*.md` stop naming the same set.

The sidebar is split into one region per top-level nav tab (`guideSidebar`, `advancedSidebar`, Demos). A page belongs in the region whose tab should light up for it — `/protocol` is its own tab, so it lives outside `guideSidebar` and both tabs would highlight at once if it were folded in.

On every page, the docs build type-checks every TypeScript fence, whatever its marker, and runs each one whose marker says it runs at build time, writing its output under it. A fence that does not compile — an import its entry point does not export and a member its class lacks included — fails the build at its page and line, and so does a build-time one that throws or prints the wrong kind of output. The marker words a fence may carry, and what each does, are `docs/.vitepress/example-markers.ts`. No page may carry hand-drawn output: `test/docs/example-gate.ts` owns what counts as drawn, and fails on one at its line.

Run `npm run docs:build` before committing any documentation change. It is the dead-link gate and the Vue-interpolation gate; both failures are invisible in the source file and obvious in the build.

**When a docs example names a symbol the library lacks, the page is wrong, not the library** — change the page, and file the symbol on its own merits if it is genuinely wanted. `ExampleCompiler.check` in `docs/.vitepress/example-runner.ts` owns the argument, including the three ways a page lies and which two of them a compile cannot catch. That compile is the one check that pages name real symbols; do not add a second one to `npm test`.

The move to avoid: writing a second description of a subsystem — a design note, an interface sketch, a "spec" — somewhere outside `docs/`. This repository already paid for that once. A `spec/` directory of authoring briefs sat beside `docs/` describing the same surface, drifted, and then actively lied: it documented a named-color function family (`red`, `on`, `hex`) that `src/template-bindings/` had deliberately replaced with `fg`/`bg`, and a `Screen` with no `TerminalHost` seam. An agent implementing from it would have written templates that fail with `FuncNotFound`. Two descriptions of one surface is one description and one trap, and you cannot tell by looking which is which.

### Subsystems (src/)

```
core → renderables                        (the main barrel — `.`)
  ↘ themes
  ↘ host/              → widgets          (subpaths: ./host, ./widgets)
  ↘ template-bindings                     (subpath: ./template-bindings)
  ↘ node/                                 (subpaths: ./node/*)
```

Only `core` and `renderables` are reachable from `.`. Everything below the first
line is reached through its own `package.json#exports` subpath, and that file is
the list — this diagram groups the subsystems, it does not enumerate the entry
points. Two of them exist because they carry a third-party runtime dependency
(`widgets` → `mobx`, `template-bindings` → `@promptctl/go-template-js`), one
because it reads node built-ins (`node/`), and one because it is what a
non-interactive program needs from the terminal without any of the above
(`host/`).

- **`src/core/`** — primitives. No upward calls, no renderable-specific logic.
- **`src/renderables/`** — composed renderables (Table, Panel, Tree, Layout, Progress, Live, …) built on core. Each implements the `Renderable` interface.
- **`src/host/`** — the terminal seam: the `TerminalHost` interface, `BrowserTerminalHost`, `hostEnvironment`, and `App`, the runtime that takes the terminal, paints a renderable on it and hands it back on every exit path. Depends on `core/` and on nothing else in `src/`; `widgets/` and `node/` both depend on it. It was carved out of `src/widgets/` because it is what a *non*-interactive program wants — writing bytes through a host should not cost the widget set or `mobx`.
- **`src/widgets/`** — interactive layer: `WidgetApp` (an `App` whose view has widgets in it — focus in document order, key and pointer routing read off the painted frame, overlays), and the widget set (Button, Checkbox, Toggle, TextInput, Dropdown, Slider). Reached through the `./widgets` subpath, never the main barrel — this and `./template-bindings` are the two subsystems that carry a third-party runtime dependency of their own (`mobx`, `@promptctl/go-template-js`), and the subpath is what keeps it off a consumer who only wanted a Table. The header comment at the end of `src/index.ts` owns that argument. See `docs/widgets.md`.
- **`src/themes/`** — semantic palettes (`Palette`, `buildPalette`, color refs), the bundled theme registry, OKLCH color math, and light↔dark adjustment. Distinct from `core/color`: a `ColorTable` is a quantization LUT, a `Palette` carries aesthetic intent. Every palette holds every `PaletteRole`: `buildPalette` is the one road, an authored theme is it with roles stated, and its rules are total over the type (`test/themes/role-set.test.ts`).
- **`src/template-bindings/`** — the styling vocabulary exposed as `@promptctl/go-template-js` template functions. See `docs/template-bindings.md`.
- **`src/node/`** — the Node-only capability seam. One file per package subpath, and `package.json#exports` is the list: `node/save` (fs-backed export of recorded output), `node/prompt` (`nodeAsk`, readline-backed input for `Prompt`), `node/traceback` (`installTraceback`, the `process.on` crash handler), and `node/terminal-host` (`NodeTerminalHost`, the `TerminalHost` over `process.stdin`/`process.stdout`).

### Core primitives (src/core/)

Build order within `src/core/`. Each tier imports only from tiers above it, but for `protocol`'s type-only import of `Highlighter`, whose comment owns why:

```
0   anchor · attempt-all · bidi-data · cell-widths · color · control-codes · easing · env · fnv1a · grapheme-data · memo · noise · pattern · selection · subscription · terminal-identity · text-order
1   cells · clock · oklch · osc8 · style · terminal-capabilities · wrap
2   segment · bidi · terminal-requests · style-effects · exit-stack
3   box · protocol · seal · orient · terminal-state
4   measure · emoji · text · strip · render · export-lines · state · attempt
5   animation · markup · highlighter · ansi · place · paint · export-html · export-svg
6   timeline · tween · pretty · json
7   view · console                    (orchestrator)
```

Two edges leave `src/core/` and point *up* into higher subsystems. Both are deliberate, both are annotated where they sit, and they are the whole list:

- `color.ts` → `themes/palette.js`, the type of `TerminalTheme.palette`.
- `console.ts` → `renderables/rule.js`, the orchestrator reaching down for `Rule`.

Both are safe for the same reason — each points up without closing a runtime cycle back to the module it left. *Why* that holds differs per edge, and it is written in exactly one place: the required `why` field on each entry of `CORE_LAYER.sanctioned` in `test/seam/layering.ts`. Read it there rather than restating it here; a per-edge argument kept in two files is one argument and one thing that will quietly disagree with it.

Do not check this list by hand either. `test/seam/layering.test.ts` walks every file under `src/core/`, resolves every import, and fails three ways: when an edge leaves the layer without a sanction (naming the file, the line and the specifier); when a sanction outlives the import it was granted for, so the exemption list cannot accumulate permissions nobody needs; and when a sanctioned edge starts closing a runtime cycle — which is what keeps the shared safety property above a checked fact rather than prose. The two bullets and `CORE_LAYER.sanctioned` name the same two edges; change them together.

That check counts type-only imports, and the choice is deliberate: `import type { Panel } from "../renderables/panel.js"` is `core/` knowing the shape of `renderables/` whether or not it emits a byte. This is where it diverges from `test/seam/browser-safe.ts` next door, which skips erased edges because a browser cannot trip over one. Same graph, two questions, two answers.

The reason it is a test and not a grep: a grep here is per-module and hand-run, it reports specifiers without judging which of them are sanctioned, and it can say nothing at all about an exemption that outlived the import it was granted for. It is a map only a human redraws. That this section's own grep was wrong once is the evidence the distinction matters — PR #66 paired the no-back-edges claim with `from "\./[a-z]+\.js"`, which matches same-directory imports only and so could not have found either edge above. Review caught that pattern before it landed; nothing else would have.

A third upward edge is not a fact to append here. It is the signal to stop and reconsider the seam.

- **cells** — terminal cell-width: Rich's `cell_len` over each grapheme cluster, so a cut between clusters splits a width exactly. Provides `cellLen`, `setCellSize`, `splitText`, `chopCells`, and `wireText`, what the census lets reach a terminal given a code point's neighbours, which `cellLen` measures.
- **cell-widths** — the cells Rich gives each code point, generated by `scripts/cell-widths.py` from the table of the Rich and Unicode versions that script pins; regenerate rather than edit. Vendored, not read off the running engine's ICU, so a width is the same on every Node.
- **grapheme-data** — every code point UAX #29 has classed Prepend at any Unicode from the oldest supported Node's ICU through the version `scripts/cell-widths.py` pins, which `cells` cuts a cluster at; generated by `scripts/grapheme-data.py`, regenerate rather than edit. The union makes the cut the same on every Node; every other cluster boundary is still the engine segmenter's.
- **control-codes** — `CONTROL_CODES`: every Cc, Cf, Zl, Zp and Variation_Selector code point with what `RichText` does when content carries it, the one table `sanitized`, `wireText` and `cellLen` read. A family's disposition changes here and nowhere else; `test/core/control-codes.test.ts` enumerates the set from the engine's Unicode properties. `docs/control-codes.md` is its page.
- **color** — color as immutable *values*. `ColorRgba` (RGBA), `ColorSpec` (a parsed style color; `ColorSpec.parse` is cached), `ColorTable` (quantization LUT), `ColorDepth`, `TerminalTheme`, and the downgrade/detection pipeline (`detectColorSystem`, `resolveColorSystem`). There is no `Color` class.
- **wrap** — where a line may break. `divideLine` reports the breaks that fit one
  logical line to a budget, each with the soft hyphen it took, for `Segment.divide`
  to apply to the styled line. Rich's whitespace rule, then what a word's own text
  allows: ZWSP, a soft hyphen, and the words of Thai, Lao, Khmer and Burmese. Separate from `cells` because that module answers geometry and
  this one answers word structure; separate from `text` because the pieces it
  finds are what every renderable showing a string is cut into, and its output
  is pinned against the reference in `test/core/text-wrap.golden.txt`.
- **easing** — progress in [0, 1]: `Easing` (CSS's `cubicBezier`/`steps` and their named curves in `EASES`, `parseEasing` for a spelled name; the physics curves beside them — `spring`, a damped oscillator that also reports the seconds it settles in, and Penner's `bounce`, `back-in`, `back-out`, `elastic`) and `WrapMode` (`once`/`loop`/`pingPong`, seconds in, no clock read), plus `stepSequence` — step lengths in seconds, looped, the step in progress out, and when it began and ends — which `FrameSequence` turns on. The one timing vocabulary `ColorRamp`, every effect and every frame sequence share.
- **animation** — `Animation<T>`: a value for a time (`at(t)`), the first moment it may change (`validUntil(t)`) and the last moment it may have become that (`validFrom(t)`), itself with its motion taken out (`reduced()`, what reduced motion draws), and the combinators each saying how those moments compose. The one type anything that changes with time is: a `StepSequence`, a `FrameSequence`, a `Spinner`, an `Effected` element. An animation of renderables is itself a renderable — placed in any container, a user's included, it draws at the frame's time and stamps its cells with its validity interval (`Style.validity`) — and the type says so: `Animation<number>` is refused where a renderable goes. `Animation.of` attaches that face to a literal. `docs/animation.md` is its page.
- **timeline** — `Timeline`: the map from the host's clock to the time an animation is asked for, as a value — play, pause, resume, seek, a rate, negative to reverse — and `Timeline.run`, an animation on host time whose `validUntil` is carried back onto the host's clock, backwards through `validFrom`. `Spinner`'s `speed` is one. Documented on `docs/animation.md`.
- **tween** — `tween(from, to, timing)`: a number eased from one value to another over a `Timing` (`easing`'s ease-and-seconds pair, which `spring()` returns and an effect's `Curve` extends), then held — the first `Animation` of a value never drawn as cells. A color tween is `ColorRamp.over(seconds)` in `themes/ramp.ts`, the ramp read over time; retargeting is `Animation.sequence` from the old tween's value. Documented on `docs/animation.md`.
- **view** — `View`, what a `Live` or an `App` draws: a renderable — animations placed in it included — or a function asked for one each frame and handed no time, which `hostView` makes the renderable it stands for, so a host holds one shape. Drawn at the time the host's timeline maps its clock to. `drawView` draws one at a host time and carries the validity interval its cells say back onto the host's clock through `Timeline.nextChange`: the one fact both hosts' wake policies read, so what the frame draws is the only thing that says whether a view moves. Documented on `docs/animation.md`.
- **oklch** — perceptually-uniform polar color space. sRGB ↔ OKLab ↔ OKLCH, reversible but for the final 0–255 quantization. This is where equal numeric deltas mean equal perceptual deltas, which is what adjustment needs.
- **style** — immutable `Style` descriptors (colors + text attributes + links). `Style.parse` (cached), `Style.add`. Includes `StyleStack`, `Theme`, `DEFAULT_STYLES`.
- **segment** — atomic render unit `(text, style?, control?)`. Static methods (`applyStyle`, `splitLines`, `adjustLineLength`, `simplify`, `divide`) operate on `Segment[]` / `Segment[][]`.
- **text-order** — `TextOrder` (`plain`, `logical`, `visual`, `words`), what a destination does with direction, a fact on `OutputTarget`, and `detectTextOrder`, which grants anything above `plain` only on evidence: visual order on a terminal that reorders reverses twice, and an isolate on a terminal whose width table predates it takes a cell and moves a table's border. Its module header owns the argument and the list. `docs/right-to-left.md` is its page.
- **bidi** — UAX #9 in-house over the generated `bidi-data`: `paragraph` resolves a logical line's levels, `lineLevels` and `visualOrder` finish a row (L1, L2), `mirrored` is L4, `shaped` is Arabic joining. Proved by `test/core/bidi.test.ts` on the UCD's own `BidiCharacterTest.txt`; regenerate with `scripts/bidi-data.py`, at the Unicode version `scripts/cell-widths.py` pins.
- **orient** — where a drawn line meets its `TextOrder`: `directed` runs ahead of wrapping, and each row's `orient` after it, so cuts fall on logical offsets in every order. `labeled` is that for a label set in a frame with no `RichText`.
- **seal** — `sealed`, the one total enforcer of what the wire holds: an explicit bidi control reaches the bytes only inside an isolate that accounts for it, nothing `wireText` withholds reaches them at all, and under `words` each run kitty will reverse is written turned back. It runs in `segmentsToString`, below every cut, and reads `Style.bidi`, so `Segment` never holds a control the library wrote and no crop can unbalance one.
- **terminal-identity** — `identifyTerminal`: which terminal draws the cells and what sits between (tmux, screen, zellij, an editor), the one reading of `TERM` and its neighbours, and the evidence `inferCapabilities` turns into a terminal and layers for `pick`. Its module header owns why `TERM` is read first.
- **terminal-requests** — the feature tables `pick` chooses among for what a program asks the terminal itself to do: `BELL`, `TITLE` (OSC 2), `CLIPBOARD` (OSC 52), `POINTER` (OSC 22), `NOTIFICATION` (OSC 99/777/9) and `PROGRESS` (OSC 9;4), sent once by the `Console` methods that write them, only for a person at a terminal; and the tables for what a frame declares the terminal shows — the progress indicator, the pointer, the title over `TITLE_STACK`, iTerm2's `TAB_COLOR`, `SESSION_STATUS` and `BADGE`, and `CURSOR_COLOR` — which `terminal-state` commits; and kitty's `PALETTE` push with its `PALETTE_POP`, the lasting change `App.setPalette` keeps.
- **style-effects** — the feature rows for what a style draws beyond the codes every terminal reads (`UNDERLINE_STYLE`, SGR `4:3`–`4:5`; `UNDERLINE_COLOR`, SGR 58) and `underlineSupport`, which a console runs once to set `OutputTarget.underlines`. Drawing, not requests: the decision is held on the destination and every run is encoded for it, so nothing is sent once.
- **terminal-capabilities** — what may be sent, decided purely: `Evidence` per fact, the `strict`/`bestGuess` policy, the `Layer` stack between program and terminal, and `pick`, the one choice of encoding or fallback, with its reason, that every terminal feature is a row of. Also `sender`, the write-then-log rule every decision reaches the send log by: a console's requests and prints, every lasting change, and every frame a painter writes, as one `TerminalWrite`, which only its three constructors build and which is decided inside the send that carries it; and `sendLog`, one output's log as a queue, so a handler that writes is heard after the rest of the write it was hearing. `docs/terminal-features.md` is its page.
- **terminal-state** — what a frame declares the terminal should show (`RenderOptions.declare`, through `afterPass`) and `commitTerminalState`, the pure diff the painter that owns the terminal writes. Every decision reaches `TerminalFeatures.onSend`, the one send log.
- **exit-stack** — a lasting change to the terminal (a pushed kitty keyboard mode, the title saved on its title stack, a palette on kitty's color stack, a notification whose clicks are reported) recorded with the undo decided with it under one set of features (`Lasting`) and what that undo puts back of what someone else holds a record of (`Save`, kitty's color stack restoring the cursor color the painter commits), and `ExitStack`, a run's records unwound last made first at exit, as Python's `contextlib.ExitStack` unwinds. Whoever makes a change holds its record: the App's take holds its own, the painter holds the title's.
- **attempt-all** — `attemptAll`, a list of steps run whole whatever one throws, and `raised`, what they threw as one error. Tier 0, so `sender` runs its write, completion and log by the same rule.
- **attempt** — `attemptEach`: steps run whole by `attemptAll`, between passes. How the App's hand-back, Live's and the painter's are attempted whole.
- **memo** — `Memo`: a string-keyed memo holding at most `MEMO_MAX` entries. Every library cache keyed by strings a long-running host derives without end — `cellLen`, `ColorTable`'s matches, `ColorSpec.parse`, `Style.parse` — is one, so the bound has one definition. `WeakMemo` is the same contract for an object key (a `TerminalTheme`), held as long as the key is; these two are the only caches a render may fill (`test/seam/render-purity.ts`).
- **fnv1a** — `fnv1a`: FNV-1a over a string's UTF-8 bytes, as hex. The one hash behind every identifier the library derives from what it names — an OSC 8 link id, an SVG export's class prefix.
- **noise** — Perlin's improved gradient noise (`noise`, `fbm`) plus `hash` and `smoothstep`: the smooth texture the effect catalogue (`renderables/effects.ts`) is drawn from. Not exported from the package; the effects playground carries its source into each program instead (`examples/effects-playground/programs.ts`).
- **pattern** — `Pattern`: a regex held where every caller reaches it, which `pattern` makes only from one without `g` or `y`, so it keeps no cursor in `lastIndex` for them to share. A scan that needs a cursor builds its own regex from the pattern's `source` in the function that runs it.
- **osc8** — the OSC 8 hyperlink wire grammar, one home: the controls a URL may not carry, terminators among them (`stripUrlControls`, used by RichText at its data-model boundary), the producer every link is written through (`osc8Open` — sanitize + a URL-derived `id=` so a split link hovers as one — and `OSC8_CLOSE`), and the reader: `osc8Sequences` (typed scan of rendered bytes) over the `OSC8` pattern (exported for composing into a larger regex).
- **env** — `Env`, the environment map every public signature names instead of `NodeJS.ProcessEnv`, which a project without `@types/node` cannot resolve. `test/seam/browser-types.test.ts` type-checks every non-`node/` entry's emitted declarations with no Node types loaded, the type-level twin of the browser-safe gate below.
- **selection** — `moveSelection`: the clamped list cursor every list that moves a selection shares — `ListView`'s callers and `Dropdown` alike.
- **subscription** — `Unsubscribe`, the return type of every `on…()` in the library. It sits this low because `host/` and `widgets/` both need it and neither may depend on the other.
- **clock** — `Clock` (`now()` in seconds, `every(rate, tick)`, `at(time, tick)` once, optional `requestFrame(paint)` for presentation), the capability whoever draws frames — `App`, `Live` — is handed, and `FrameRate`, which only `frameRate` makes: the one place a rate is checked. `systemClock` is the platform's, read only when called.
- **anchor** — `Anchor`: a cell's row and column in the output of whatever drew it, carried on the cell's `Style` so every container passes it through untouched. `Segment.anchorLines` stamps an owner's output, `Segment.splitCells` keeps a cut half's anchor true, and `Segment.anchorAt` reads any cell of a composed frame. Its module header owns why a position travels up on the frame rather than down the render options.
- **box** — box-drawing character sets. One `Box` type, many pre-built instances (ASCII, SQUARE, ROUNDED, HEAVY, DOUBLE, …). `Box.frame` marks one drawing's frame cells (`Style.boxFrame`), so an effect finds a frame by what drew it, never by its glyphs.
- **protocol** — `Renderable` and `Measurable` interfaces. `Renderable.render(options) → Iterable<Segment>`. `Measurable.measure(options) → {minimum, maximum}`. Single authority for the rendering contract, and home of `render(renderable, options)`, Rich's `Console.render`, and `measure(measurable, options)`: every `src/` call of a renderable's `render` or `measure` goes through them (`test/seam/render-calls.test.ts`). They own the render phase — a pass is one outermost call and every `next()` of what it returned — which the rest of the library reads through `activePass()`, and which runs what a render learned only by drawing — a `Viewport`'s offset — once the pass is drawn whole (`afterPass`), React's commit phase. It is also the one reporter of what the view holds (`onVisibility`): under one column a renderable is hidden: drawn, its segments and its `afterPass` effects dropped, and everything it draws reported hidden, so what a hidden container reports hidden is what its `render` draws (`test/renderables/visibility.test.ts`).
- **export-lines** — recorded segments resolved against a `TerminalTheme` into the rows every exporter draws, and the canvas they are drawn on: `exportLines`, `resolveLook`, `exportCanvas`, `parseHref`, and the markup escaping both formats share. The HTML and SVG exporters are two encodings of this one picture; its module header owns why `reverse`, `dim` and `conceal` are resolved here and not in either format.
- **export-html** — `encodeHtmlFragment`: recorded segments as one inline-styled `pre` that can sit in a page this library does not own, an encoding of `export-lines` that inspects no `Style`; `encodeHtml` is that fragment in a standalone document. `Console.exportHtml` is the document plus clearing the buffer.
- **export-svg** — `encodeSvg`: recorded segments as a standalone SVG terminal window — Rich's chrome and geometry, every chunk of a run anchored at its cell column and stretched to its cells so no font can drift it, selectable text. An encoding of `export-lines` that inspects no `Style`; `Console.exportSvg` is it plus clearing the buffer. Its module header owns why glyphs are chunked and decorations are rectangles.
- **measure** — `Measurement` value type (min/max cell width). `Measurement.get()` is a measurement normalized and clamped to the offer; it asks through protocol's `measure`, the single enforcer for measuring a `Measurable`.
- **state** — `State<T>`: state a renderable keeps that changes after it is built, and `ListState<T>`, a list it appends to in place (a table's rows, a text's spans), which a `State` of an array would copy on every append. `set` (and `push`) throws `RenderWriteError` during a render or measure pass that did not make it — React's refusal of a write in render. `test/seam/render-purity.test.ts` is the static half: nothing else reachable from a renderable or from module scope may be writable.
- **place** — `placeBlock`: a renderable's output set down as one block in a wider width, the way Rich's `Align` does it — measured, drawn at that width, shaped to its widest line, then padded. `Align` and `Console.print`'s `justify` both place through it; it sits in `core/` so `print` reaches it without an upward edge.
- **paint** — `Renderer`, what paints a run of frames from `take` to `handBack`, and its two painters. `SurfaceRenderer` takes a terminal on a `Surface` (`alternate` or `inline`), paints each frame over the last one leaving the cursor on its last row, and hands the terminal back with the cursor on the line under it. `FinalFrameRenderer` is Rich's `Live` off a terminal: it draws nothing until the hand-back, then prints the last frame once. `App` holds a `SurfaceRenderer`, and so does `Live` on an interactive console, so where the cursor rests between frames, and how many rows the next paint goes back over, have one owner; its module header owns why the cursor rests on the last row and not the line below.
- **markup** — parses Rich markup strings (`[bold red]text[/]`) into `RichText`.
- **text** — `RichText`: styled text with `Span[]` annotations. Primary text type for the library; implements `Renderable` and `Measurable`.
- **pretty** — `Pretty`: a JavaScript value formatted as `RichText`. It lives in `core/` rather than `renderables/`, and the argument for that is in its module header — read it there. Sharing the "implements `Renderable`" trait with `Table` is not what decides the directory; `RichText` implements it too.
- **json** — `JSONRenderable`: JSON data or a JSON string, re-serialized with an indent and highlighted, held as a `RichText`. It lives in `core/` for the same reason `pretty` does, and its module header points at that argument — read it there.
- **highlighter** — `Highlighter` base + built-ins (`RegexHighlighter`, `ReprHighlighter`, `JSONHighlighter`, `ISO8601Highlighter`). Mutates a `RichText` by adding style spans.
- **ansi** — `decodeAnsi` and `AnsiDecoder`: bytes a program already wrote, escape codes and all, back into `RichText`. Each color stays the kind it was emitted as, never RGB, so the theme that exports it still picks the shade. Its module header owns where it departs from Rich.
- **strip** — `Strip` + `Separator`: edge-aware horizontal layout, where each transition between adjacent items (including the two endpoints) is an explicit position the joiner names.
- **render** — `renderToString` and `segmentsToString`. Pure, one-shot Segment→ANSI emission with no `Console` and no writes to stdout. Every path to wire bytes delegates here.
- **emoji** — emoji shortcode substitution (`emojiReplace`).
- **console** — `Console`: central orchestrator. Detects color support, owns the render loop, converts items → `RichText`/`Renderable` → `Segment[]` → ANSI → stdout/stderr. Supports recording and HTML/text export.

### The main barrel stays browser-safe

Nothing reachable from `src/index.ts` may import `node:fs`, `node:readline`, or any other Node built-in. That is why `src/node/` exists: it is the airlock, and importing from it is the consumer's explicit opt-in.

You will be deep in `console.ts` or a renderable, you will need to write a file or read a line, and you will think *"one `import { writeFileSync } from 'node:fs'` here, it's a Node library anyway."* That is the moment. Don't. Put the capability in `src/node/`, give it a subpath in `package.json#exports`, and have the caller pass it in — the way `Prompt.ask(question, nodeAsk)` takes its input capability as an argument rather than reaching for readline itself.

The counter-argument is real and worth naming: this *is* a terminal library, and browsers are not its main target. Granted. But the widget layer ships a `BrowserTerminalHost` and the docs site runs every demo under `examples/` in a browser card — that is a real consumer, and it breaks at build time with an unresolvable `fs`, in CI, far from the import that caused it.

`test/seam/browser-safe.test.ts` is what stops that failure from landing on someone other than the person who wrote the import: it walks the runtime import graph from every `package.json#exports` entry outside `src/node/` and fails in the unit suite, naming the file, the line, and the chain that reached it. A Node builtin on a runtime edge breaks it, and so does a module-scope read of any name in `AMBIENT_GLOBALS`. `test/seam/browser-safe.ts`'s header owns the rest — what module scope means here, and why there is no `typeof` exemption.

### Installing this package installs neither of its optional peers

Every third-party package `src/` imports at runtime is an optional peer — `package.json` declares it under `peerDependencies` with a `peerDependenciesMeta` row marking it `optional` — so a consumer's `npm install` adds it for nobody and warns nobody about it. There are two of them and the shape is the same both times: the dependency sits in the one subsystem that needs it and is reachable only through that subsystem's subpath, which fails at import with `ERR_MODULE_NOT_FOUND` until the consumer installs it themselves.

`test/seam/optional-peers.test.ts` walks the runtime import graph from each `package.json#exports` entry *separately* and asks what that one entry obliges a consumer to install. `PEER_PROVIDERS` in `test/seam/optional-peers.ts` is the allow-list, one row per optional peer with a required `why`; it goes red three ways — a package declared nowhere, an optional peer reached from an entry that does not provide it, and a listed entry that can no longer reach it, so the list cannot accumulate permissions nobody needs. `package.json` owns *which* packages are optional peers, `PEER_PROVIDERS` owns *which subpath provides* each, and npm has no field for that second half. Do not restate either list here.

The trap is worse than the browser-safe one above, and it is the same trap for both peers, because both are still in `devDependencies` and so resolve perfectly in this checkout. You will be in `src/core/` or a renderable; you will want observable state, or you will want to evaluate a template string; `mobx` or `@promptctl/go-template-js` will be right there in `node_modules`, and you will think *"the import resolves, the tests are green — this is fine."* It is green because we have the package; the thing that would fail is its **absence**, in a stranger's project, at `npm install` time. Nothing here can see that by construction — the browser-safe leak at least broke the demo build. Keep the import inside the subsystem that already carries that dependency, behind its own subpath; if the dependency genuinely belongs on the default path, promote it to `dependencies` and drop its `peerDependenciesMeta` row as a change made on its own merits. `test/seam/optional-peers.ts`'s header owns the rest of the argument.

That gate says who may reach a peer and nothing about which version of it `src/` needs. `test/seam/peer-floor.test.ts` holds that half: each peer on disk, and its `devDependencies` pin, must be the lowest version its `peerDependencies` range admits, so `npm run lint` is the compile at the floor and the suite runs there too. Bumping a peer here therefore raises what a consumer must hold, in the same change, and that is the decision the gate exists to force. Say its blind spot out loud whenever you cite it: the floor is the only version the suite and lint exercise, and the gate itself compiles nothing. A consumer's newest-in-range is run only by `.github/actions/consumer/` at its ceiling end — the packed tarball beside each peer as npm resolves its range that day, loaded and rendered through each peer-backed subpath, never the suite. `test/seam/peer-floor.ts`'s header owns the rest.

### Only a package a consumer receives sets the Node floor

`package.json#engines.node` is the one field that can turn someone away at install time. Until recently it read `^20.19.0 || >=22.12.0` — character for character the range `vite` declares. `vite` is a devDependency; no consumer is handed it. So the published package refused Node 20.0–20.18, all of 21.x, and 22.0–22.11 on the authority of a build tool those consumers never install, and nothing recorded that it was doing so. It now reads `>=20`. That was what `string-width`, then the only hard runtime dependency, declared; the package has none now, so the gate finds the tree unconstrained and `>=20` is `src/`'s own claim, exercised by `.github/actions/consumer/` at its floor end. Four copies of this fact existed and gave three answers: the field as above, `README.md` 20, `docs/introduction.md` 18, and this file 20 while correctly naming the field as the authority.

`test/seam/node-floor.test.ts` keeps that from happening again, and is built unlike the gates around it: no allow-list and no `why` field, because the floor is *computed* rather than declared. It reads `package-lock.json` — npm's own record of what a default install puts on disk and what each one's `engines` says — finds the strictest range in that tree, and requires `engines.node` to denote exactly that set. A consumer's installer checks `engines` on every package it lands, so the versions that install cleanly *are* that intersection; no human claim is left for a `why` to justify. It goes red when the declared range admits a Node a dependency refuses, when it excludes versions every installed package permits — the bug above — when no single dependency range contains all the others so the intersection is not any one of them — a stop-and-decide, not a field to retype — and when the lockfile is behind `package.json`, so the tree came from a smaller world. The prose half reads `README.md`, `docs/introduction.md` and `CLAUDE.md` back and checks the version they name against the field, this file now inside its own gate. `test/seam/node-floor.ts` names each of those and owns the rest of the argument; do not restate them here.

The comparison is `semver.subset`, not a check on minimum versions, and that is not incidental. `subset(">=20.19.0", "^20.19.0 || >=22.12.0")` is **false** — 21.x satisfies the first and not the second. A rule comparing minimums calls them equivalent and passes — on exactly the disjoint range shape that caused the bug.

You will be adding a dependency, or a toolchain will announce the Node it wants, and a range will be sitting right there in a file you already have open. Copying it will feel like diligence — *"this is the version our tooling needs, so this is the version we need."* That is the moment. The number you are copying is evidence about your own laptop; the field it goes into is a promise to someone who will never have that package. The counter-argument is real: CI does run `vite` and its Node must satisfy it. Granted, and it dissolves on the mechanism rather than on a division of labour — CI takes its Node from this very field, and setup-node resolves a range to the *newest* version satisfying it, not the oldest; on the old range it took 24.20.0. Widening the floor to `>=20` does not drag CI down to Node 20, so the main CI job exercises the top of the supported range, and only `.github/actions/consumer/` at its floor end — the packed tarball installed and rendered on the lowest Node the field admits — runs the bottom, and only as far as module top levels and its renders reach; `probe.mjs` there names what it cannot see. The gate compares declarations and never runs `src/`. Let the gate compute the published floor, and if `src/` itself genuinely needs a newer Node than any dependency does, say so in the field and in the commit, because this rule deliberately has no allow-list to hide that claim in.

Say the blind spot out loud whenever you cite this gate; it is the optional-peers blind spot in another shape. A consumer does not install from our lockfile. They resolve a dependency's range themselves and may land on a version newer than ours, declaring a floor we have never read. This checks the tree *we* resolved. A green run proves something narrower than "the floor is right for everyone" — it proves the floor was not copied from outside the install tree, the failure that actually happened. Treat it as that and no more; a blind spot read as coverage is worse than no guard.

### A version reaches npm only from a commit origin has tagged

Eleven versions of this package are published and five have a git tag. The six
that do not — 0.1.0, 0.2.0, 0.5.0, 0.5.1, 0.5.2, 0.7.0 — cannot be given one, and
that is why this is a gate rather than a cleanup task. npm records a `gitHead`
with every publish; for five of those six the commit it names is gone from this
repository, squash-merged and deleted, and for 0.7.0 it survives only as an
orphan off master. Three of the versions never appear in master's history at all
— master steps 0.0.1 to 0.2.0 and 0.4.0 to 0.5.2 — so for those there is not even
an approximate commit to point a tag at. The history is unrecoverable; the whole
of the work was making the seventh impossible.

`publish.yml` triggers on `v*`, so a release that goes through CI carries a tag
by construction — the tag is the trigger. Every untagged version therefore came
by the other road, a hand-run `npm publish`, which no workflow can observe. So
the check does not live in a workflow. `scripts/verify-release-tag.mjs` runs on
`prepublishOnly`, which npm fires for every `npm publish` and for nothing else,
before the tarball is built, and a non-zero exit aborts the publish. Both roads
cross it. `publish.yml`'s own "Verify tag matches package.json version" step was
deleted in the same change rather than left as a second rule about one invariant
with nothing keeping the two agreed.

It asks *origin* — `git ls-remote`, not the local ref store — and that is the
half to keep hold of. The six gaps are missing tags on origin, so a tag that only
ever existed on someone's laptop is the same defect wearing a disguise, and a
guard that accepted one would not be closing the hole it claims to. Asking origin
also makes the answer independent of workflow config: the publish job's checkout
fetches with `--no-tags` and a single refspec, so the local refs there hold only
the triggering tag, and a guard reading them would answer differently in CI than
on a laptop. That file's header owns the rest of the argument, including why it
is JavaScript rather than TypeScript — the publish job has no `node_modules` on
disk, deliberately, and bare `node` is the only interpreter it can offer.

`scripts/verify-entry-points.mjs` runs on the same hook, after it, and refuses a
tarball missing any file `package.json` declares as an entry point (`main`,
`types`, every `exports` target), reading what would ship from `npm pack
--dry-run --json`, never the disk. 0.18.0 is why: a hand publish from an unbuilt
checkout shipped no `dist/`. It cannot see whether `dist/` was built from this
commit.

`test/seam/release-tag.test.ts` builds real repositories pushing to a real bare
origin in a temp directory and runs the guard against them, so what is checked is
the contract and not the shape, and no network is involved. Say its blind spot out loud whenever you cite it: that npm still runs
`prepublishOnly` and still aborts on a non-zero exit is npm's behavior, verified
once by hand against a throwaway package and assumed from there. An npm that
dropped the hook would leave the suite green and the gate gone. The suite holds
the half it can — that the manifest still points the hook at the script — and no
more.

The temptation is the reverse of the usual one here, because the guard refuses a
tree rather than permitting one. You will be releasing, the guard will refuse,
and the fast path will look like `npm publish --ignore-scripts`, or a quick edit
lifting the hook out of the manifest "just for this release." That is the exact
keystroke that produced all six gaps, and it will feel justified because the
version really is ready to ship. Push the tag instead — `git tag vX.Y.Z && git
push origin vX.Y.Z` is the whole thing being asked for, and on the CI road that
same push is what starts the release anyway.

### The tarball carries its licence and no source maps, and a test builds it to check

Epic rich-artifact-c9k opened the npm tarball and found no `LICENSE` and about
200 `.map` files — 1.0 MB of a 1.6 MB package — every one dead, pointing at
`../src/`, which `package.json#files` does not publish. The fixes are a root
`LICENSE`, which npm packs on its own; `THIRD-PARTY-NOTICES`, which `files` names;
`sourceMap` and `declarationMap` false in `tsconfig.json`, with
`tsconfig.demo.json` turning maps back on for `dist-demo/`; and `build` as
`npm run clean && tsc`. Each is one line in a different file, and a later change
can undo it without any other test noticing.

`test/seam/tarball.test.ts` does not read `dist/`: in CI the gate runs `npm test`
before anything builds, and on a laptop `dist/` is whatever the last build left.
It copies every file git would commit, as it is on disk, into a temp directory,
symlinks `node_modules`, runs the real `npm run build`, and asks
`npm pack --dry-run --json` what ships. It plants stale maps in `dist/` to prove
the clean step works, and a second build — licence files deleted, maps back
on — must be refused. "No maps" means no `.map` entry and no
`sourceMappingURL` comment in any packed file. The rule is `test/seam/tarball.ts`,
and its header owns the rest of the argument; do not restate it here.

You will want a map while debugging, flip `sourceMap` to true in `tsconfig.json`,
watch the gate go red, and think *"one line in `files`, `"!dist/**/*.map"`, and the
maps stay local."* That is the moment. Every `.js` and `.d.ts` still carries a
`sourceMappingURL` to a missing file — the same dead reference in a smaller
tarball — and the gate refuses that too. Maps for debugging come from
`tsconfig.demo.json`, whose output sits beside the sources its maps name. If
maps genuinely should ship, that is a decision made on its own merits — publish
`src/` or inline the sources — and the gate changes in the same commit.

Say its blind spot out loud whenever you cite this gate: it checks the tarball
this checkout's own build produces in a clean copy, not the one that reaches the
registry. On the CI road `publish.yml`'s gate job rebuilds a tagged commit with
the same script; on the laptop road a hand `npm publish` can pack a `dist/` built
some other way. And it checks only that the two licence files ship and are not
empty, never that their text is right.

### The workflows agree with each other, and a test says so

`.github/` was the one area of this repository with no seam gate, and the
rich-workflows-0pr epic is what that cost. It began with three workflows giving
three different Node answers while a comment in one of them asserted they could
not drift. The alignment that closed it was done by hand, checked by someone
reading every file the same afternoon, and held in place by nothing.
`test/seam/workflow-pins.test.ts` keeps that afternoon's check. It reads every
YAML file under `.github/` and fails when a remote action (`owner/repo`) is
pinned to more than one major anywhere in that tree, and when a bare
`node-version:` literal appears that `NODE_VERSION_LITERALS` in
`test/seam/workflow-pins.ts` does not grant. A grant covers one occurrence, is
keyed on the file and the value, and carries a required `why`; a grant whose
literal has gone fails too, so the list cannot collect permissions nobody needs.
Every job that runs `src/` takes its Node from `engines.node`, the field the
Node-floor section above is about: `node-version-file: package.json` for the top
of the range, and the one granted expression in `.github/actions/consumer/`,
computed from that field, for the bottom. It also fails on any job that sets no
`timeout-minutes`, because GitHub's default is six hours and a stalled apt mirror
has spent all of it (rich-workflows-1qvg). Which majors are pinned, which literal
is granted, and how a limit is sized belong to the gate — do not restate them
here.

`code-review.yml` is generated by the `agent-code-review-setup` skill, and it is
not exempt. Its `actions/*` pins are SHAs, and the `# vN` trailer on each is the
version the gate reads; an exempt file would be a file free to drift, and
drift is the thing being caught. When it disagrees with the hand-written
workflows, align them to it, or change the skill's template and re-run the
installer — never hand-edit the generated file. The gate reads lines with a
regex, not a YAML parser, and what keeps that sound is the net under the
patterns: any non-comment line that mentions one of its keys in a shape the gate
does not recognise is reported as unreadable, with the line quoted. A new shape turns
the gate red; it does not slip past because a pattern missed it.

You will be in one workflow, a deprecation warning for `actions/checkout` or
`setup-node` will have shown up in its run log, and you will bump the pin in that
file and think *"the others can follow later."* Or you will be adding a job and
type a bare `node-version:` because it is quicker than asking which authority the
job answers to. That is how drift starts: one file moves, and the rest wait for a
later nobody schedules. Move every pin of the action in the same
change. Use `node-version-file` unless the job genuinely does not run `src/`, or
runs it at a Node computed from `engines.node` as the floor job does, and then add
a grant whose `why` says so, with the full argument in a comment above the
literal in the workflow, where the next person to edit it will read it.

Say its blind spot out loud whenever you cite this gate: it checks that the files
agree with each other, and no more. It cannot say whether the major they agree on
is the right one, or whether any workflow runs at all, and it trusts a SHA pin's
trailer without checking that the SHA is that version. It checks that every job
has a time limit, not that the limit still fits the job. Only a real run answers
those. Dependabot was considered and deliberately not added — it would open pull
requests on this repository indefinitely, and that is the owner's call, not a
side effect of a gate. `test/seam/workflow-pins.ts`'s header owns the rest of the
argument, that decision included.

### One list says who reaches the host

`HOST_ACCESS` in `test/seam/ambient-process.ts` names every file in `src/` that reads node's ambient `process`, the property names it takes, and a required `why`. `test/seam/ambient-process.test.ts` fails when a file joins the list without an entry and when an entry outlives the read it was granted for.

Do not restate that list anywhere. It replaced four hand-written claims about who owns node TTY access — two in `src/node/terminal-host.ts`, one in `src/widgets/terminal-host.ts`, one in `docs/widgets.md` — which had narrowed themselves into mutual disagreement, and the docs one was outright false: it named `NodeTerminalHost` as the only thing touching `process.stdin`/`process.stdout` while `src/node/prompt.ts` reads both. Two `stdin` readers is the honest count, and the checked claim is where they live rather than how many there are.

The `AMBIENT_GLOBALS` scan next door looks for the same identifier and is not this rule. That one asks whether a module-scope read would throw when a browser evaluates the barrel; this one asks what the package takes off the host, in any scope, reachable or not. A read inside a function body passes there and fails here — pinned from both sides, by a fixture in each suite. Same identifier, two questions — do not unify them.

### Importing a module from src/ does nothing

`package.json` declares `"sideEffects": false`, and that field is a promise to every bundler that reads it: any module of this package whose exports go unused may be dropped whole. A module that does its job at import time — a registration call, a loop that patches a just-built table, a polyfill install — breaks that promise in the one place nobody here will look, the consumer's build, where the symptom is a behaviour that quietly went missing and the cause is a module a bundler was told it could delete. `test/seam/import-time-effects.test.ts` is what keeps the promise true: it fails on any module that runs a statement when it is imported — the statement lists a declaration can carry and the imports that bind no name included. Which grammar forms those are is `test/seam/import-time-effects.ts`'s header and not this paragraph, because the list that stood here named one of the two declarations that carry a statement list, and one of the three imports that bind no name.

You will have just built a table at module scope, you will need four more entries on it, and the loop that adds them will sit three lines under the literal. You will think *"this only touches a `const` in this file — no bundler can tell."* You are right, and it is still the thing to refuse. `src/core/color.ts` was exactly that: `ANSI_COLOR_NAMES` built as a literal and then mutated by a top-level `for` loop adding a `grayNN` alias for every `greyNN` name — module-local, and genuinely harmless. It is now `withGrayAliases({…})`, a pure initialiser, so the table has one shape from its first observation. That is the shape to copy: move the work into a function the caller runs, or fold it into the initialiser of the thing it was patching. A rule carrying a "but it's module-local" exemption licenses the registration call that isn't, and nothing syntactic tells the two apart.

The scan walks every `.ts` file under `src/`, not only the ones an entry point reaches, because `package.json#files` ships the whole of `dist/` and a bundler applies the field to all of it. Its accept list is written as the declaration kinds, with everything else reporting, so a grammar form nobody anticipated fails loudly instead of passing quietly.

What it cannot see is an expression's contents. `export const T = defineTheme(…)` is accepted on its shape alone; whether `defineTheme` writes to something outside the module is a question about a callee's body that no syntactic rule answers. A class declaration is that same limit in a shape that invites the opposite reading: the gate reports a top-level `static {}` block because a static block is a statement list, and accepts every other expression the declaration evaluates when it is declared — its decorators, its `extends` clause, its computed member names, its static field initialisers. It does not extend there, and cannot: `src/widgets/checkbox.ts` and `src/widgets/widget-base.ts` decorate with mobx's `@observable` and `@action`, `src/core/highlighter.ts` declares `static baseStyle = ""`, and every one of those evaluates on import and does nothing — sorting them from an expression that works is the purity judgement this gate refuses everywhere else, and the rule would have been red on working code the day it landed. Say that limit out loud whenever you cite this gate — a blind spot read as coverage is worse than no guard. That half of the claim is held by a different kind of evidence: a consumer bundle built with the field on, run, and compared byte-for-byte against the same program built without it, recorded on ticket `rich-packaging-1xv.4`. `test/seam/import-time-effects.ts`'s header owns the rest of the argument.

### test/coverage/ gates every new public export

`test/coverage/coverage.test.ts` derives the public-export universe from `package.json#exports` by type-checking the barrels, then asserts three invariants: every undemonstrated export is allowlisted with a justification, every allowlist entry points at a real export, and no allowlist entry is already demonstrated. "All functionality is demonstrated" is a build, not a claim — and what it builds is a floor: the symbol is reachable from something a user can run. Whether the demo does anything interesting with it is judgment, and the gate does not claim to have exercised anything.

Two kinds of export get two kinds of evidence, and the decision is made in exactly one place in `coverage.test.ts`, from the `kind` on the resolved origin — `ExportKind` in `extract.ts`, derived from `ts.SymbolFlags.Value`, so classes and enums are values and interfaces and type aliases are types. A **value** is demonstrated when a file under `examples/` names it in an import statement; only import statements count (`visitImports`), and `import * as ns` is excluded by design, because a namespace binding would mark a whole module covered. A **type** is demonstrated when it is reachable through type positions — annotations, heritage clauses, type arguments, `typeof` queries — transitively from a demonstrated value. That walk is `collectTypeClosure`.

The split exists because idiomatic TypeScript never names a type-only export. Options arrive as object literals (`new Panel(content, { box: HEAVY })`), aliases arrive as bare values, structural interfaces are satisfied inline. The only way to make such an export answer "is it named in an import?" is `import type { PanelOptions }` plus an annotation that exists to be seen by this check and is read by nobody — decorating the metric, not demonstrating the API. The old gate asked types a question they could not answer, and 74 of the allowlist's 102 entries were types sitting there as the receipt — every one of them cleared by the split, with no new demo written for it.

So adding a **value** export is two changes, not one: add it, and it is undemonstrated; the suite goes red until you reference it from a demo under `examples/`. Adding a **type** export is usually one change — if it is the options type of a function or class a demo already uses, it comes along for free. It goes red only when it is genuinely orphaned, reachable from no demonstrated value, and the fix then is to demonstrate the value that uses it, never to name the type. Coverage keys on declaration origin, not import path, so a deep import (`../../src/widgets/text-input.js`) counts exactly as much as a barrel import; clearing an entry never requires touching a barrel.

You will be finishing a feature, the suite will fail on a name you added ten minutes ago, and the fast path will look like *"drop it in the allowlist and move on."* Resist that. The 102 entries that once sat in `coverage-allowlist.ts` were a queue nobody worked down; what replaced them is a permanent exemption list, and an entry on it claims no demo can reach the export at all. Make that claim deliberately — it should feel like a big deal to add and read like one in the diff.

The corollary, which is the useful direction: **absence from `test/coverage/coverage-allowlist.ts` means demonstrated.** Before writing any prose claim that something is or isn't demonstrated, check it rather than reasoning about it:

```bash
grep -qE '^  <ExportName>: ' test/coverage/coverage-allowlist.ts
```

A hand-maintained list of what a machine already computes will be wrong, and it will read as authoritative while it is wrong. The README once carried a "not yet exercised" table next to this check; every row in it was false.

### Performance is a count of work, never a clock

A performance ticket's done-when names the bottleneck it removes — a quadratic step, a per-frame allocation, a repeated parse, a count of work done — and never a wall-clock time. A clock reads the machine's load as much as the code, so a red run says nothing about the code and a green run ends the search, and the wrong number then outlives the fix it was meant to check. Tests of a complexity bound count the work (calls, items visited, frames drawn) instead of timing it. Load tests are banned: a test whose result depends on how busy the machine is is removed, not retuned.

### Key patterns

- **Immutable + cached**: `ColorRgba`, `ColorSpec`, `Style`, and `Segment` are immutable. `ColorSpec.parse` and `Style.parse` are memoized through the bounded `Memo`, as are nearest-color matches; each `ColorSpec` caches its own downgrades.
- **Data-driven instances**: box styles and spinners are instances of one type differing only by character/frame data, not separate types.
- **Segment pipelines**: rendering is a pipeline of `Segment[]` transformations (`applyStyle`, `splitLines`, `adjustLineLength`, `simplify`, …).
- **Protocol-first renderables**: every renderable implements `Renderable` (and often `Measurable`) from `protocol.ts`. Console calls `render(options)` uniformly.
- **Capabilities are passed, not imported**: anything that touches the host — fs, readline, the terminal itself — arrives as an argument (`nodeAsk`, `TerminalHost`) so the module that uses it stays portable and testable.

<!-- BEGIN LIT INTEGRATION -->
## lit Agent-Native Workflow

This repository uses `lit` for agent-native issue tracking.

Start by running `lit quickstart` to load the workflow instructions. It prints how tickets are found, created, updated, and closed here, so running it first means the rest of your work follows the conventions this repo expects. It's a quick, read-only command — no need to check in before running it.

<!-- END LIT INTEGRATION -->
