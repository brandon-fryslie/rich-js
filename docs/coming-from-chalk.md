---
exampleContext: |
  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  const install = () => sleep(1500);
---

# Coming from chalk, boxen, cli-table3 and ora

A Node CLI usually styles its output with four packages: chalk for color, boxen for boxes, cli-table3 for tables, and ora for spinners. Each one returns a string or owns the cursor in its own way, and each measures text differently. rich-ts does all four jobs. Every piece is a renderable, so any of them can go inside any other, and all of them measure text the same way.

This page puts each familiar call beside its rich-ts equivalent. Every example after the first imports what it uses from `rich-ts` and prints on `console`, a `new Console()` ([Introduction](/introduction)).

## Color and style — chalk, picocolors, kleur

chalk chains style names into a function: `chalk.bold.red("Error:") + " disk full"`. In rich-ts you write the style as markup inside the string, and `print` draws it:

```typescript
import { Console } from "rich-ts";

const console = new Console();

console.print("[bold red]Error:[/] disk full");
console.print("[green]✔[/] saved [cyan underline]report.html[/] [dim](12 kB)[/]");
```

The style names are Rich's: any of the 256 named colors, `#rrggbb` or `rgb(…)`, `on <color>` for a background, and attributes such as `bold`, `italic`, `underline` and `strike`. Every printed string goes through the [markup](/markup) parser. A style can also be passed whole to `print`, as chalk's call would apply it:

```typescript
console.print("Deploy finished", { style: "bold white on dark_green" });
```

chalk returns a string because the caller writes it. When you need that, for a logger or another library, `renderToString` returns the escape codes:

```typescript
import { renderMarkup, renderToString } from "rich-ts";

const line = renderToString(renderMarkup("[bold red]Error:[/] disk full"));
console.print(JSON.stringify(line));
```

Color depth is detected once, on the `Console`: truecolor, 256 colors, 16, or none. `NO_COLOR`, `FORCE_COLOR` and `TERM=dumb` are honored. A color the terminal cannot show is mapped to the nearest one it can, so you do not check support yourself.

## Boxes — boxen

`boxen("Hello", { padding: 1, borderStyle: "round", title: "greeting" })` becomes a `Panel`. Its border is rounded by default, and `expand: false` sizes it to its content as boxen does:

```typescript
import { Panel } from "rich-ts";

console.print(new Panel("Hello", { padding: 1, title: "greeting", expand: false }));
```

Unlike boxen, a `Panel` holds any renderable, not only a string, and its title is markup:

```typescript
import { Panel, Table } from "rich-ts";

const stats = Table.grid({ padding: [0, 2] });
stats.addRow("[dim]files[/]", "[bold]1,024[/]");
stats.addRow("[dim]errors[/]", "[bold red]3[/]");
console.print(new Panel(stats, { title: "[bold]Build[/]", borderStyle: "cyan", expand: false }));
```

Border styles are values of one `Box` type — `ROUNDED`, `SQUARE`, `HEAVY`, `DOUBLE`, `ASCII` and the rest — passed as `box`. See [Panel](/panel).

## Tables — cli-table3

cli-table3 takes a `head` array and rows pushed as arrays, and `toString()` draws them. A rich-ts `Table` names its columns, and each column can carry its own style and justification:

```typescript
import { Table } from "rich-ts";

const table = new Table();
table.addColumn("Package");
table.addColumn("Version", { style: "cyan" });
table.addColumn("Size", { justify: "right" });
table.addRow("typescript", "5.9.3", "23 MB");
table.addRow("[dim]left-pad[/]", "1.3.0", "4 kB");
console.print(table);
```

Columns are sized to the terminal, and the text in a cell wraps to fit. Cells are measured by the cells they take on screen, so CJK text and emoji keep the borders in line. A cell can hold any renderable, a whole table included. See [Tables](/tables).

## Spinners — ora

`ora("Installing").start()` then `spinner.succeed("Installed")` becomes a `Status` while the work runs, then a line printed once it ends. This one runs in your browser:

```typescript live
import { Console, Status } from "rich-ts";

const console = new Console();
const status = new Status("Installing dependencies…", { console, spinner: "dots" });

status.start();
await install();
status.stop();
console.print("[green]✔[/] Installed");
```

For work you can count, use `track()` or `Progress`: several bars with time remaining, drawn flicker-free. See [Progress Bars](/progress).

## What you get for one dependency instead of four

- **They nest.** A table goes in a panel, a panel in a layout, a progress bar in a table cell. With separate libraries, each one would have to measure the other's escape-coded output.
- **One width rule.** Every renderable measures text by the cells it takes, the way the terminal draws it, so a wide emoji does not push a border out of line.
- **One style vocabulary.** The same `"bold red on white"` works in markup, in a table column, on a panel border and in a theme.
- **More beyond those four:** [Markdown](/markdown), [syntax highlighting](/syntax), [tree views](/tree), [layouts](/layout), [live displays](/live), [tracebacks](/traceback), [prompts](/prompt), [interactive widgets](/widgets), and [export to HTML and SVG](/console#exporting).

It costs size. chalk is a few kilobytes; all of rich-ts is about 160 kB gzipped, and a bundler keeps only the parts you import. For a program that runs in a terminal this rarely matters. If all you need is color on a string, picocolors is smaller.
