# Start with one command

Use rich-js for as little as one line of output. Keep your existing command parser, data model and exit codes. Add a persistent view when the reader needs to watch a job or explore the result.

| I want to… | Start here |
| --- | --- |
| Add color or replace a formatter | [Print a first result](#quick-start) · [Coming from Chalk or ora](./coming-from-chalk) |
| Investigate a slow API | [Build a request inspector](./request-logs) · [Try it live](./demos/request-inspector) |
| Navigate a repository | [Use the file explorer](./demos/rich-explore) · [Lay out panes](./layout) |
| Show progress while a job runs | [Progress](./progress) · [Live](./live) · [Watch a build runner](./demos/rich-dash) |
| Give a coding agent a working example | [Agent guide and source index](./agents) |

## Installation

Use **Node.js ≥ 20**. Save examples as ES modules, for example in a file named `report.mjs`.

```sh
npm install @promptctl/rich-js
```

::: details CommonJS and TypeScript troubleshooting

rich-js is published as ES modules, and both kinds of project load every entry point:

- **An ES module** — a `.mts` or `.mjs` file, or any file in a package whose `package.json` has `"type": "module"` — imports it on every Node.js the package supports.
- **A CommonJS project** — what `npm init -y` creates — loads it with `require()`, and so does TypeScript compiled to CommonJS or run with `npx tsx`, on a Node.js that can `require()` an ES module: 20.19 and later 20.x releases, 22.12 and later 22.x releases, and 23 onward. On 20.0–20.18, 21 and 22.0–22.11, `require()` throws `ERR_REQUIRE_ESM`; load it from an ES module file there.

`@promptctl/rich-js/widgets` and `@promptctl/rich-js/template-bindings` also need an optional peer installed beside the package; [widgets](/widgets) and [template bindings](/template-bindings) name it.

TypeScript in a CommonJS project type-checks every entry point under `"module": "nodenext"`, `"node20"` (TypeScript 5.9 or later) or `"commonjs"`, imported either as `import * as rich from "@promptctl/rich-js"` or as `import rich = require("@promptctl/rich-js")`. Either compiles to `require()`, so it runs on the Node.js releases above. Two settings change that:

- **`"verbatimModuleSyntax"`**, which `tsc --init` turns on from TypeScript 5.9, beside `"module": "nodenext"`. A CommonJS file may then not import a value in ES syntax (TS1295): write `import rich = require("@promptctl/rich-js")`, or make the file an ES module.
- **`node16` or `node18`**, under which TypeScript will not import an ES module from a CommonJS file at all (TS1479, or TS1471 for `import = require`): switch to one of the three settings above, or make the file an ES module.

Before TypeScript 6, `"commonjs"` resolves with `node10`, which does not read `exports` and so finds the main entry point but reports TS2307 for each subpath; there, use `"nodenext"`, which needs TypeScript 5.8 or later.
:::

## Quick start

```typescript
import { Console } from "@promptctl/rich-js";

const console = new Console();

// Inline markup applies styles to any span of text
console.print("[bold magenta]Hello[/bold magenta], [cyan]World![/cyan] :wave:");

// Plain objects are automatically pretty-printed
console.print({ name: "Alice", scores: [98, 87, 95] });
```

## Using the Console

`Console` is the main entry point. Create one instance in a module of its own,
say `console.ts` holding `export const console = new Console();`, and import it
wherever you need output with `import { console } from "./console.js";`. Every
call then goes through that one instance:

```typescript
console.print("[green]:check_mark: Done![/green] [dim]3 files written[/dim]");
```

The Console auto-detects terminal size and color support. See [Console](./console) for the full reference.

The examples in these docs assume that `console` is `new Console()` and that the library names they use come from `@promptctl/rich-js`, so they skip those two lines. Any other name stands for your own code or data, and the text around the example says what it is. Names from the subpath entries, such as `@promptctl/rich-js/widgets`, are always imported explicitly. **Try it**, beside an example's output, opens the example in the [playground](./playground) as a program of its own, with those lines and anything it uses from the examples above it written in. Most examples can also be edited where they stand: click into the code, and the output under it is redrawn from your edit as you type, and **Try it** opens your edit rather than the page's; **reset** puts the page's code back. What the example runs on, the lines **Try it** writes in, waits above the code as one strip, "▸ N lines of setup": click it to see them, labeled with where each came from and locked, so an edit changes only the example. The playground opens with them in view, still locked, and keeps your edit in its address, so a reload or a shared link opens it again.

## What comes next

Continue with [Console](./console) to learn the complete output API, or jump to [Styles](./style) to learn how colors and text attributes work.

## Compatibility

Your shell and terminal emulator determine which controls and colors you can display.

Color support varies by terminal:

| Terminal | Color support |
|---|---|
| Modern Linux/macOS terminals | Truecolor (16.7 million) |
| Windows Terminal | Truecolor |
| Legacy Windows console | 8 colors |
| `TERM=dumb` / piped output | None |

rich-js detects your terminal's capabilities automatically and downsamples colors as needed. You never need to think about it.
