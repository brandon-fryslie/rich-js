/**
 * readme-hero — the picture at the top of the README: one still frame of what
 * the library draws, recorded and exported as SVG, so the first thing a reader
 * sees is the library's own output rather than a description of it.
 *
 * The README shows docs/public/readme-hero.svg, served by the docs site.
 * test/examples/readme-hero.test.ts holds that file as a vitest file snapshot:
 * it fails when the committed copy is no longer what this file draws, and
 * `npx vitest run test/examples/readme-hero.test.ts -u` rewrites it.
 */
import {
  Console,
  Markdown,
  Panel,
  ProgressBar,
  RichText,
  SVG_EXPORT_THEME,
  Style,
  Syntax,
  Table,
  Tree,
  hslToRgb,
  type Renderable,
} from "rich-ts";

/** The width the frame is drawn at, in cells. */
export const HERO_WIDTH = 104;

/** A truecolor band, two rows of half blocks, hue across and lightness down. */
function spectrum(width: number): RichText {
  const text = new RichText();
  for (let row = 0; row < 2; row++) {
    for (let x = 0; x < width; x++) {
      const hue = (x / width) * 360;
      const top = hslToRgb({ h: hue, s: 0.85, l: 0.72 - row * 0.2 });
      const bottom = hslToRgb({ h: hue, s: 0.85, l: 0.62 - row * 0.2 });
      text.append("▀", Style.parse(`${top.hex} on ${bottom.hex}`));
    }
    if (row === 0) text.append("\n");
  }
  return text;
}

function table(): Table {
  const releases = new Table({ title: "Releases", borderStyle: "bright_black", titleStyle: "bold" });
  releases.addColumn("Version", { style: "cyan" });
  releases.addColumn("Date", { style: "dim" });
  releases.addColumn("Status", { justify: "right" });
  releases.addRow("1.2.0", "2026-11-30", "[green]✔ shipped[/]");
  releases.addRow("1.3.0", "2026-12-14", "[yellow]● in review[/]");
  releases.addRow("2.0.0", "2027-02-01", "[bright_black]○ planned[/]");
  return releases;
}

function tree(): Tree {
  const root = new Tree("[bold]📁 my-cli[/]", { guide_style: "bright_black" });
  const src = root.add("📁 src");
  src.add("[cyan]index.ts[/]");
  src.add("[cyan]commands.ts[/]");
  root.add("[yellow]package.json[/]");
  return root;
}

function progress(): Table {
  const bars = Table.grid({ padding: [0, 1, 0, 0] });
  bars.addColumn(undefined, { style: "bold" });
  bars.addColumn();
  bars.addColumn(undefined, { justify: "right", style: "magenta" });
  bars.addRow("build", new ProgressBar({ total: 100, completed: 100, width: 26 }), "100%");
  bars.addRow("test ", new ProgressBar({ total: 100, completed: 64, width: 26 }), " 64%");
  bars.addRow("lint ", new ProgressBar({ total: 100, completed: 23, width: 26 }), " 23%");
  return bars;
}

const CODE = `import { Console, Table } from "rich-ts";

const table = new Table({ title: "Releases" });
table.addColumn("Version");
table.addRow("1.2.0");
new Console().print(table);`;

const NOTES = `## Release notes

* **Tables**, *trees* and \`code\`
* Lists, quotes and headings
> Markdown, drawn for the terminal`;

/** The features grid: what each thing is called beside what it draws. */
function features(): Table {
  const grid = Table.grid({ padding: [1, 2] });
  grid.addColumn(undefined, { style: "bold red", justify: "right", noWrap: true });
  grid.addColumn();
  const row = (name: string, sample: Renderable | string): void => {
    grid.addRow(name, sample);
  };
  row("Colors", spectrum(HERO_WIDTH - 20));
  row(
    "Styles",
    "All the classics: [bold]bold[/], [dim]dim[/], [italic]italic[/], [underline]underline[/], " +
      "[strike]strikethrough[/], [reverse]reverse[/] — and [curlyUnderline]curly underlines[/] where the terminal draws them.",
  );
  row("Markup", "[bold magenta]bbcode-style[/] tags in any string: [b]bold[/b], [link=https://github.com/brandon-fryslie/rich-js]links[/link], emoji :sparkles:");
  const sideBySide = Table.grid({ padding: [0, 3, 0, 0] });
  sideBySide.addColumn();
  sideBySide.addColumn();
  sideBySide.addRow(table(), tree());
  row("Tables", sideBySide);
  const codeAndDocs = Table.grid({ padding: [0, 3, 0, 0] });
  codeAndDocs.addColumn(undefined, { noWrap: true });
  codeAndDocs.addColumn();
  codeAndDocs.addRow(new Syntax(CODE, "typescript", { lineNumbers: true }), new Markdown(NOTES));
  row("Syntax", codeAndDocs);
  row("Progress", progress());
  row(
    "+ more",
    "Panels, columns, layouts, live displays, spinners, prompts, tracebacks, JSON, pretty-printing, " +
      "interactive widgets, animation effects, and HTML / SVG export — this picture is one.",
  );
  return grid;
}

/** Prints the hero frame on `console`. */
export function drawHero(console: Console): void {
  console.print(
    new Panel(features(), {
      title: "[bold] rich-ts [/]",
      subtitle: "[dim]Python's Rich, for TypeScript[/]",
      borderStyle: "magenta",
      padding: [1, 2],
    }),
  );
}

/** The hero frame as the SVG the README shows. */
export function heroSvg(): string {
  const console = new Console({ record: true, width: HERO_WIDTH, colorSystem: "truecolor", file: { write: () => {} } });
  drawHero(console);
  return console.exportSvg({ title: "rich-ts", theme: SVG_EXPORT_THEME });
}
