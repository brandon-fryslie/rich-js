/**
 * readme-hero — the picture at the top of the README: one still frame of what
 * the library draws, recorded and exported as SVG, so the first thing a reader
 * sees is the library's own output rather than a description of it.
 *
 * The README shows docs/public/readme-hero.svg, served by the docs site.
 * test/examples/readme-hero.test.ts holds that file as a vitest file snapshot:
 * it fails when the committed copy is no longer what this file draws, and
 * `npx vitest run test/examples/readme-hero.test.ts -u` rewrites it.
 *
 * [LAW:one-source-of-truth] The program the picture shows is handed in, and
 * the test hands in releases.ts beside this file, which is compiled with every
 * other example: the code on the README's first screen is code that compiles.
 */
import {
  ColorSpec,
  Console,
  Markdown,
  Panel,
  ProgressBar,
  SVG_EXPORT_THEME,
  Segment,
  Style,
  Syntax,
  Table,
  Tree,
  hslToRgb,
  withCellWidth,
  type Renderable,
} from "@promptctl/rich-js";

/** The width the frame is drawn at, in cells. */
export const HERO_WIDTH = 104;

/**
 * A truecolor band as wide as it is offered: hue across, lightness down, each
 * cell two pixels, an upper half block in one color over a background of the next.
 */
const SPECTRUM: Renderable = {
  *render(options) {
    const width = withCellWidth(options).maxWidth;
    const pixel = (x: number, y: number): ColorSpec =>
      ColorSpec.fromRgba(hslToRgb({ h: (x / width) * 360, s: 0.85, l: 0.72 - y * 0.1 }));
    for (const row of [0, 1]) {
      for (let x = 0; x < width; x++) yield new Segment("▀", Style.fromColor(pixel(x, row * 2), pixel(x, row * 2 + 1)));
      yield Segment.line();
    }
  },
};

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
  const root = new Tree("[bold]📁 my-cli[/]", { guideStyle: "bright_black" });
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
  for (const [task, percent] of [["build", 100], ["test", 64], ["lint", 23]] as const) {
    bars.addRow(task, new ProgressBar({ total: 100, completed: percent, width: 26 }), `${percent}%`);
  }
  return bars;
}

/** Two renderables side by side, the left one at its natural width. */
function pair(left: Renderable, right: Renderable): Table {
  const grid = Table.grid({ padding: [0, 3, 0, 0] });
  grid.addColumn(undefined, { noWrap: true });
  grid.addColumn();
  grid.addRow(left, right);
  return grid;
}

const NOTES = `## Release notes

* **Tables**, *trees* and \`code\`
* Lists, quotes and headings
> Markdown, drawn for the terminal`;

/** The features grid: what each thing is called beside what it draws. */
function features(code: string): Table {
  const grid = Table.grid({ padding: [1, 2] });
  grid.addColumn(undefined, { style: "bold red", justify: "right", noWrap: true });
  grid.addColumn();
  grid.addRow("Colors", SPECTRUM);
  grid.addRow(
    "Styles",
    "All the classics: [bold]bold[/], [dim]dim[/], [italic]italic[/], [underline]underline[/], " +
      "[strike]strikethrough[/], [reverse]reverse[/] — and [curlyUnderline]curly underlines[/] where the terminal draws them.",
  );
  grid.addRow("Markup", "[bold magenta]bbcode-style[/] tags in any string: [b]bold[/b], [link=https://github.com/brandon-fryslie/rich-js]links[/link], emoji :sparkles:");
  grid.addRow("Tables", pair(table(), tree()));
  grid.addRow("Syntax", pair(new Syntax(code.trimEnd(), "typescript", { lineNumbers: true }), new Markdown(NOTES)));
  grid.addRow("Progress", progress());
  grid.addRow(
    "+ more",
    "Panels, columns, layouts, live displays, spinners, prompts, tracebacks, JSON, pretty-printing, " +
      "interactive widgets, animation effects, and HTML / SVG export — this picture is one.",
  );
  return grid;
}

/** Prints the hero frame on `console`, showing the program `code`. */
export function drawHero(console: Console, code: string): void {
  console.print(
    new Panel(features(code), {
      title: "[bold] rich-js [/]",
      subtitle: "[dim]Python's Rich, for TypeScript[/]",
      borderStyle: "magenta",
      padding: [1, 2],
    }),
  );
}

/** The hero frame, showing the program `code`, as the SVG the README shows. */
export function heroSvg(code: string): string {
  // [LAW:effects-at-boundaries] An empty environment, so the committed picture
  // is what this file draws and never what the shell running it detects.
  const console = new Console({
    record: true,
    width: HERO_WIDTH,
    colorSystem: "truecolor",
    environment: { env: {} },
    file: { write: () => {} },
  });
  drawHero(console, code);
  return console.exportSvg({ title: "rich-js", theme: SVG_EXPORT_THEME });
}
