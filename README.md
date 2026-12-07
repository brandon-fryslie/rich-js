# rich-ts

[![npm](https://badgen.net/npm/v/rich-ts?icon=npm)](https://www.npmjs.com/package/rich-ts)
[![checks](https://badgen.net/github/checks/brandon-fryslie/rich-js/master?icon=github)](https://github.com/brandon-fryslie/rich-js/actions?query=branch%3Amaster)
[![node](https://badgen.net/npm/node/rich-ts)](https://www.npmjs.com/package/rich-ts)
[![types](https://badgen.net/npm/types/rich-ts)](https://www.npmjs.com/package/rich-ts)
[![downloads](https://badgen.net/npm/dm/rich-ts)](https://www.npmjs.com/package/rich-ts)
[![license](https://badgen.net/npm/license/rich-ts)](LICENSE)
[![docs](https://badgen.net/badge/docs/guide/purple)](https://brandon-fryslie.github.io/rich-js/master/)
[![demos](https://badgen.net/badge/demos/live%20in%20browser/cyan)](https://brandon-fryslie.github.io/rich-js/master/demos/)

<p align="center">
  <img src="https://brandon-fryslie.github.io/rich-js/master/readme-hero.svg" alt="A terminal window drawn by rich-ts: a truecolor spectrum, text styles, markup, a table beside a tree, syntax-highlighted TypeScript beside rendered Markdown, and progress bars." width="100%">
</p>

**Python's [Rich](https://github.com/Textualize/rich), for TypeScript.** Tables, panels, trees, progress bars, spinners, markdown, syntax highlighting, live displays and interactive widgets for your command-line tools: the API Rich users already know, no runtime dependencies, and every demo runnable [in your browser](https://brandon-fryslie.github.io/rich-js/master/demos/).

[**Documentation**](https://brandon-fryslie.github.io/rich-js/master/) · [**Live demos**](https://brandon-fryslie.github.io/rich-js/master/demos/) · [**Coming from chalk, boxen, cli-table3 or ora?**](https://brandon-fryslie.github.io/rich-js/master/coming-from-chalk)

## Install

```sh
npm install rich-ts
```

Node.js >= 20, ESM, TypeScript types included. Works on Linux, macOS and Windows — and the main entry point runs in the browser too.

## Quick start

```typescript
import { Console, Panel, Table } from "rich-ts";

const console = new Console();

console.print("Hello, [bold magenta]World[/]! :wave:");

const table = new Table({ title: "Releases" });
table.addColumn("Version", { style: "cyan" });
table.addColumn("Status", { justify: "right" });
table.addRow("1.2.0", "[green]✔ shipped[/]");
table.addRow("1.3.0", "[yellow]● in review[/]");

console.print(new Panel(table, { title: "rich-ts", expand: false }));
```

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

The classes and the markup are Rich's, so what you know carries over. Method names are camelCase and keyword arguments become an options object: `table.add_column("Date", style="dim")` is `table.addColumn("Date", { style: "dim" })`. The library is a port of [Rich](https://github.com/Textualize/rich) by Will McGugan; see [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES).

## Entry points

Most of the library comes from the package name itself — `Console`, `Table`, `Panel`, `Tree`, and nearly everything else. Four areas sit behind package subpaths instead — worth knowing before you go looking for one of them in the main entry point and find nothing there:

| Import from | What lives there | What you install yourself | Why it's separate |
|---|---|---|---|
| `rich-ts/widgets` | Button, Checkbox, Toggle, TextInput, Dropdown, Slider, and the screen that mounts them | `mobx` | Carries a third-party runtime dependency of its own — MobX, for widget state |
| `rich-ts/template-bindings` | The styling vocabulary as Go-template functions, so styled text can be authored as a template | `@promptctl/go-template-js` | Carries a third-party runtime dependency of its own — the Go-template engine, for parsing and evaluating the templates |
| `rich-ts/host` | `TerminalHost`, `BrowserTerminalHost`, `hostEnvironment` — the seam between rendering and a terminal | Nothing | A program that just wants to write bytes through a host shouldn't pay for the widget set to do it |
| `rich-ts/node/save`, `/node/prompt`, `/node/traceback`, `/node/terminal-host` | File export, readline input, the crash handler, and the node TTY host | Nothing | Each one reads node built-ins, and keeping them off the main entry point is what keeps that entry point browser-safe |

Those two peer dependencies are yours to install — `npm install rich-ts` deliberately fetches neither, because a program that prints a table shouldn't acquire a state library or a template engine to do it. Add the ones you need:

```sh
npm install rich-ts mobx @promptctl/go-template-js
```

Import `rich-ts/widgets` without MobX, or `rich-ts/template-bindings` without the engine, and the import itself fails, with `ERR_MODULE_NOT_FOUND`. The main entry point is unaffected — everything imported from `rich-ts` itself runs on the plain install.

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
| `npm run demo` | rich-explore | A file browser: a directory tree beside a Markdown, source-code, or JSON preview. `npm run demo -- <path>` browses somewhere other than the current directory. |
| `npm run sessions` | claude-sessions | A reader for the Claude Code session logs under `~/.claude/projects/`, with search across files. |
| `npm run dash` | rich-dash | A live dashboard: system stats, a running job, and this README rendered as Markdown. |
| `npm run demo-inputs` | rich-config | The widgets — checkbox, toggle, slider, dropdown, text input, button — driving a theme and palette viewer. |
| `npm run demo:dropdown` | dropdown-demo | Three `Dropdown` widgets: a plain one, one filtered as you type, and one whose options change every few seconds. |
| `npm run template-bindings` | rich-template-bindings | Type a template on the left and watch it render on the right. |
| `npm run themes-and-color-studio` | themes-and-color-studio | A printed tour of colors, palettes, bundled themes, and contrast. Prints once and exits; set any of `EXPORT_HTML=out.html`, `EXPORT_SVG=out.svg` and `EXPORT_TEXT=out.txt` to also save it to each file named. |
| `npm run strip` | rich-strip | Every built-in `Separator`, printed side by side. Prints once and exits. |
| `npm run effects-feel` | effects-feel | Shimmer, a gentle pulse on chosen elements, sparkle, a hue wheel, fade-in and a dissolve-out that eddies back before it goes, on a powerline strip and a run of text, at a color depth you choose, with keys to step the frame rate, the demo's pace and the theme while it runs. A demo for agreeing how the effects feel; `npm run effects-feel -- --help` lists the flags and keys. |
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
| `npm run terminal-host` | terminal-host | Each key you press printed as the bytes the terminal sends for it, and each resize as the new size — a program written against `TerminalHost` alone. `examples/terminal-host/embed.ts` runs the same program on an xterm.js terminal in your own page. |

`Ctrl-C` quits any demo that stays running.

## Environment Variables

| Variable | Effect |
|---|---|
| `NO_COLOR` | Disable all color (hyperlinks still print) |
| `FORCE_COLOR` | Enable color regardless of `TERM` |
| `TERM=dumb` | Disable color, style, and hyperlinks |
| `COLUMNS` / `LINES` | Override terminal dimensions |
