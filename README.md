# rich-js

[![npm](https://badgen.net/npm/v/@promptctl/rich-js?icon=npm)](https://www.npmjs.com/package/@promptctl/rich-js)
[![checks](https://badgen.net/github/checks/brandon-fryslie/rich-js/master?icon=github)](https://github.com/brandon-fryslie/rich-js/actions?query=branch%3Amaster)
[![node](https://badgen.net/npm/node/@promptctl/rich-js)](https://www.npmjs.com/package/@promptctl/rich-js)
[![types](https://badgen.net/npm/types/@promptctl/rich-js)](https://www.npmjs.com/package/@promptctl/rich-js)
[![downloads](https://badgen.net/npm/dm/@promptctl/rich-js)](https://www.npmjs.com/package/@promptctl/rich-js)
[![license](https://badgen.net/npm/license/@promptctl/rich-js)](LICENSE)
[![docs](https://badgen.net/badge/docs/guide/purple)](https://brandon-fryslie.github.io/rich-js/master/)
[![demos](https://badgen.net/badge/demos/live%20in%20browser/cyan)](https://brandon-fryslie.github.io/rich-js/master/demos/)

<p align="center">
  <img src="https://brandon-fryslie.github.io/rich-js/master/readme-hero.svg" alt="A terminal window drawn by rich-js: a truecolor spectrum, text styles, markup, a table beside a tree, syntax-highlighted TypeScript beside rendered Markdown, and progress bars." width="100%">
</p>

**Terminal tools for TypeScript.** Build reports, live displays and interactive applications with tables, panels, trees, progress bars, Markdown and syntax highlighting. [Run the demos in your browser](https://brandon-fryslie.github.io/rich-js/master/demos/).

Will McGugan and the Rich contributors created [Rich](https://github.com/Textualize/rich) for Python. Their work made our TypeScript port possible, and we’re grateful to them. The Rich project is unaffiliated with rich-js and does not endorse it. [Origins and feature comparison](https://brandon-fryslie.github.io/rich-js/master/python-rich)

[**Documentation**](https://brandon-fryslie.github.io/rich-js/master/) · [**Live demos**](https://brandon-fryslie.github.io/rich-js/master/demos/) · [**Coming from chalk, boxen, cli-table3 or ora?**](https://brandon-fryslie.github.io/rich-js/master/coming-from-chalk)

## Install

```sh
npm install @promptctl/rich-js
```

Node.js >= 20, TypeScript types included. The main entry point runs in the browser too. An ES module imports it, and so does `require()` in a CommonJS project on a Node.js that can load ES modules that way; [Installation](https://brandon-fryslie.github.io/rich-js/master/introduction#installation) says which releases, and which TypeScript settings.

## Quick start

```typescript
import { Console, Panel, Table } from "@promptctl/rich-js";

const console = new Console();

console.print("Hello, [bold magenta]World[/]! :wave:");

const table = new Table({ title: "Releases" });
table.addColumn("Version", { style: "cyan" });
table.addColumn("Status", { justify: "right" });
table.addRow("1.2.0", "[green]✔ shipped[/]");
table.addRow("1.3.0", "[yellow]● in review[/]");

console.print(new Panel(table, { title: "rich-js", expand: false }));
```

Save it as `hello.mts` and run `npx tsx hello.mts`.

## What's in the box

| | |
|---|---|
| [Console & markup](https://brandon-fryslie.github.io/rich-js/master/console) | `print` that word-wraps, `[bold red]bbcode-style[/]` markup, emoji, automatic highlighting, `log` with timestamps |
| [Styles & color](https://brandon-fryslie.github.io/rich-js/master/style) | truecolor, 256 and 16 colors, downgraded to what the terminal supports; `NO_COLOR` and `FORCE_COLOR` honored |
| [Tables](https://brandon-fryslie.github.io/rich-js/master/tables) | auto-sized columns, borders, wrapping, nested renderables, grids |
| [Panels, columns, layout](https://brandon-fryslie.github.io/rich-js/master/panel) | boxes with titles, newspaper columns, split-screen layouts |
| [Trees](https://brandon-fryslie.github.io/rich-js/master/tree) | guide lines for any hierarchy |
| [Progress & status](https://brandon-fryslie.github.io/rich-js/master/progress) | flicker-free multi-task progress bars, `track()` over any iterable, spinners |
| [Live displays](https://brandon-fryslie.github.io/rich-js/master/live) | redraw any renderable in place, at a frame rate |
| [Markdown](https://brandon-fryslie.github.io/rich-js/master/markdown) | headings, lists, quotes, code blocks — drawn for the terminal |
| [Syntax highlighting](https://brandon-fryslie.github.io/rich-js/master/syntax) | TypeScript, JavaScript, Python and Bash, with line numbers |
| [Pretty & JSON](https://brandon-fryslie.github.io/rich-js/master/pretty) | any value, formatted and highlighted |
| [Tracebacks](https://brandon-fryslie.github.io/rich-js/master/traceback) | readable stack traces, and a handler for every uncaught crash |
| [Prompts](https://brandon-fryslie.github.io/rich-js/master/prompt) | typed questions with validation and defaults |
| [Interactive widgets](https://brandon-fryslie.github.io/rich-js/master/widgets) | buttons, checkboxes, text inputs, dropdowns and sliders, with focus and mouse |
| [Animation & effects](https://brandon-fryslie.github.io/rich-js/master/effects) | shimmer, gradients, typewriter, transitions, all time-driven and reduced-motion aware |
| [Export](https://brandon-fryslie.github.io/rich-js/master/console#exporting) | record what was printed and save it as text, HTML or SVG — the picture above is one |

Each link goes to a guide page whose examples are compiled and run when the documentation is built, with their output drawn underneath.

## Coming from Python's Rich

Many class names and markup conventions will feel familiar. Method names are camelCase and keyword arguments become an options object: `table.add_column("Date", style="dim")` is `table.addColumn("Date", { style: "dim" })`. For attribution and license terms, see [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES).

## Entry points

The core uses a pinned `unicode-segmenter` so cursor motion, fitting and drawing use the same grapheme boundaries in a browser and in Node. `Console` and `renderToString` also use the host dictionary for Thai, Lao, Khmer and Myanmar. Pass `wordSegmenter: null` to those hosts for portable line breaks. Low-level `render`, `measure` and `RichText.wrap` take a dictionary through `wordSegmenter` when you supply one. Without it they use explicit breaks and fold long words at grapheme boundaries.

For a recorded frame, `explicitOutputTarget("truecolor")` and `explicitColorSystem("256")` resolve fixed capabilities without terminal detection. `sealed(segments, "plain", false)` returns the text runs after output filtering, including empty runs, so hit testing can follow the written text. `joinOwners(segment.style?.anchor)` identifies the items painted into a strip separator. To light an individual element with its own theme, pass a `ColorRgba` as `light` alongside `z` in a lighting loop such as `EFFECT_CATALOGUE.loops.pulse({ z: 1, light })`.

Most of the library comes from `@promptctl/rich-js` itself. A few parts sit behind subpaths of their own, so a program that only prints a table never loads them: [interactive widgets](https://brandon-fryslie.github.io/rich-js/master/widgets) at `@promptctl/rich-js/widgets` and [template bindings](https://brandon-fryslie.github.io/rich-js/master/template-bindings) at `@promptctl/rich-js/template-bindings`, each with a peer dependency its page tells you to install, and the Node-only pieces under `@promptctl/rich-js/node/`, imported by the guide pages that use them.

## Demos

The [live demo gallery](https://brandon-fryslie.github.io/rich-js/master/demos/) runs every demo in your browser, against an xterm.js terminal — the same code that runs under Node, with nothing to install. Each gallery page links to the demo's source in [`examples/`](https://github.com/brandon-fryslie/rich-js/tree/master/examples), which is the place to look for working code to copy.

To run a demo in your own terminal instead, clone the repository, install, and use the demo's npm script:

```sh
git clone https://github.com/brandon-fryslie/rich-js.git
cd rich-js
npm install
npm run demo
```

| Script | Demo | What it shows |
|---|---|---|
| `npm run theme-studio` | theme-studio | Edit a palette, audit a sample deployment at three color depths and export rich-js or kitty colors. |
| `npm run terminal-debugger` | terminal-debugger | Inspect local identity evidence and compare actual rich-js output decisions with and without tmux. |
| `npm run inspect-requests` | request-inspector | Follow live traffic with `-- --follow requests.jsonl`, compare spikes and trace 5xx responses. [Try the inspector](https://brandon-fryslie.github.io/rich-js/master/demos/request-inspector) or pass `-- requests.jsonl` locally. |
| `npm run demo` | rich-explore | A file browser: a directory tree beside a Markdown, source-code, or JSON preview. `npm run demo -- <path>` browses somewhere other than the current directory. |
| `npm run sessions` | claude-sessions | Replay Claude Code sessions, search across files, jump to failures and export a handoff. |
| `npm run dash` | rich-dash | A live dashboard: system stats, a running job, and this README rendered as Markdown. |
| `npm run demo-inputs` | rich-config | The widgets — checkbox, toggle, slider, dropdown, text input, button — driving a theme and palette viewer. |
| `npm run demo:dropdown` | dropdown-demo | Three `Dropdown` widgets: a plain one, one filtered as you type, and one whose options change every few seconds. |
| `npm run template-bindings` | rich-template-bindings | Type a template on the left and watch it render on the right. |
| `npm run themes-and-color-studio` | themes-and-color-studio | A printed tour of colors, palettes, bundled themes, and contrast. Prints once and exits; set any of `EXPORT_HTML=out.html`, `EXPORT_SVG=out.svg` and `EXPORT_TEXT=out.txt` to also save it to each file named. |
| `npm run strip` | rich-strip | Every built-in `Separator`, printed side by side. Prints once and exits. |
| `npm run effects-feel` | effects-feel | Every loop and transition in the effects catalogue, and tide and ember layered one way and the other, on a powerline strip and a run of text, at a color depth you choose, with keys to step the frame rate, the demo's pace and the theme while it runs. A demo for agreeing how the effects feel; `npm run effects-feel -- --help` lists the flags and keys. |
| `npm run glyph-effects` | glyph-effects | Text typed, scrambled until it resolves, crossed by a wave of capitals, and rained and snowed on, each glyph effect in the catalogue and a few made by hand, for twenty seconds. |
| `npm run attribute-effects` | attribute-effects | A line that blinks, pulses bold, and blinks its underline and its italics on steps of its own: the attribute effects in the catalogue and two made by hand from `blink`, for twenty seconds. |
| `npm run gradient-effects` | gradient-effects | A color ramp laid across three rules and three panel borders, one scrolling, one turning its hues, one swaying and settling a quarter turn round, while the titles and the words inside keep their own color, for twenty seconds. |
| `npm run transitions` | transitions | A build status changing state every three seconds, crossfaded in one panel and wiped in the other, each cell passing through the terminal's ground and nothing beside it moving while it changes, for twenty seconds. |
| `npm run lifecycle` | lifecycle | A build log whose lines type themselves in as they are appended and leave four seconds later, dissolved, backspaced or scrambled away in turn, each dropped from the log once it is gone, for twenty seconds. |
| `npm run scroll` | scroll | A marquee crossing a fixed width, a log tail stepping a row a second, and a panel sliding in from the left and holding: one window moved three ways, for twenty seconds. |
| `npm run animation-playground` | animation-playground | Every kind of motion — tweens, moving ramps, a marching border, glyph and attribute effects, transitions, a list that comes and goes, a marquee, staggers and a blinking caret — on one timeline, with buttons to pause, reverse, scrub, change speed, reduce motion, step through truecolor, 256 colors, sixteen colors and none, and paint at one frame a second or sixty. |
| `npm run markup-plugins` | rich-markup-plugins | Custom markup tags registered through `MarkupRegistry`. Prints once and exits. |
| `npm run viewport` | rich-viewport | A selection you move through a list taller than its window with the arrow keys, `j`/`k`, PgUp/PgDn and Home/End, kept in view by `Viewport.ensureVisible`; the mouse wheel scrolls the window, and `q` quits. |
| `npm run terminal-colors` | terminal-colors | Your terminal asked for its own foreground and background with OSC 10 and OSC 11, shown as swatches, and whether it answered or the colors are assumed. |
| `npm run terminal-features` | terminal-features | A Progress mirrored in your terminal's own progress indicator (OSC 9;4), then the send log saying why each byte was sent or not. `-- --declare` states your terminal reads it; `-- --tmux` states tmux passes it through. |
| `npm run terminal-identity` | terminal-identity | Your terminal asked who it is with XTVERSION: what the environment inferred beside what the answer identified, and under tmux, tmux answering for itself. |
| `npm run terminal-palette` | terminal-palette | Bundled themes pushed onto kitty's own palette, so the terminal and everything it runs draw in them, and the terminal's own colors given back on every way out. `-- --declare` states the terminal is kitty; otherwise it is asked. |
| `npm run terminal-host` | terminal-host | Each key you press printed as the bytes the terminal sends for it, and each resize as the new size — a program written against `TerminalHost` alone. `examples/terminal-host/embed.ts` runs the same program on an xterm.js terminal in your own page. |

`Ctrl-C` quits any demo that stays running.

## Environment Variables

| Variable | Effect |
|---|---|
| `NO_COLOR` | Disable all color (hyperlinks still print) |
| `FORCE_COLOR` | Enable color regardless of `TERM` |
| `TERM=dumb` | Disable color, style, and hyperlinks |
| `COLUMNS` / `LINES` | Override terminal dimensions |
