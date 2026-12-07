import { describe, it, expect } from "vitest";
import { Tree, type TreeNodeOptions, type TreeOptions } from "../../src/renderables/tree.js";
import { RichText } from "../../src/core/text.js";
import { Segment } from "../../src/core/segment.js";
import { Style } from "../../src/core/style.js";
import { Table } from "../../src/renderables/table.js";
import type { Renderable, RenderOptions } from "../../src/core/protocol.js";
import { EASES } from "../../src/core/easing.js";
import { cellLen } from "../../src/core/cells.js";
import { dissolveOut, fadeIn } from "../../src/renderables/effects.js";
import { drawnAt, inFrame } from "./in-frame.js";
import { lifecycle, throughColors } from "../../src/renderables/lifecycle.js";

// [LAW:behavior-not-structure] Tests assert behavioral contracts, not implementation details

function collectLines(r: Renderable, opts: RenderOptions): string[] {
  const segs = [...r.render(opts)];
  return Segment.splitLines(segs).map((l) => l.map((s) => s.text).join(""));
}

function collectSegments(r: Renderable, opts: RenderOptions): Segment[] {
  return [...r.render(opts)];
}

describe("Tree", () => {
  describe("construction", () => {
    it("constructs with a string label", () => {
      const tree = new Tree("Root");
      const lines = collectLines(tree, { maxWidth: 40 });
      expect(lines[0]).toContain("Root");
    });

    it("constructs with a RichText label", () => {
      // [SPEC] Labels can be styled RichText
      const label = new RichText("Styled Root");
      const tree = new Tree(label);
      const lines = collectLines(tree, { maxWidth: 40 });
      expect(lines[0]).toContain("Styled Root");
    });

    it("children array is initially empty", () => {
      // [SPEC] .children — Array of child Tree nodes. Initially empty.
      const tree = new Tree("Root");
      expect(tree.children).toHaveLength(0);
    });

    it("expanded defaults to true", () => {
      // [SPEC] expanded default: true
      const tree = new Tree("Root");
      expect(tree.expanded).toBe(true);
    });
  });

  describe("building", () => {
    it(".add returns the new child Tree for chaining", () => {
      // [SPEC] .add(label, options?) — Adds a child Tree node. Returns the new child.
      const tree = new Tree("Root");
      const child = tree.add("A");
      expect(child).toBeInstanceOf(Tree);
      expect(tree.children).toHaveLength(1);
    });

    it("supports deep chaining: tree.add('parent').add('grandchild')", () => {
      // [SPEC] Children can be nested: tree.add("parent").add("grandchild")
      const tree = new Tree("Root");
      tree.add("Parent").add("Grandchild");
      const lines = collectLines(tree, { maxWidth: 40 });
      expect(lines.some((l) => l.includes("Parent"))).toBe(true);
      expect(lines.some((l) => l.includes("Grandchild"))).toBe(true);
    });
  });

  describe("rendering", () => {
    it("renders root label", () => {
      // [SPEC] Simple tree — Root label + children with guide lines
      const tree = new Tree("Root");
      const lines = collectLines(tree, { maxWidth: 40 });
      expect(lines[0]).toContain("Root");
    });

    it("renders children with guide lines", () => {
      // [SPEC] Uses ├ (U+251C) for non-last children, └ (U+2514) for last child
      const tree = new Tree("Root");
      tree.add("Child A");
      tree.add("Child B");
      const lines = collectLines(tree, { maxWidth: 40 });
      expect(lines.some((l) => l.includes("\u251c"))).toBe(true);
      expect(lines.some((l) => l.includes("\u2514"))).toBe(true);
      expect(lines.some((l) => l.includes("Child A"))).toBe(true);
      expect(lines.some((l) => l.includes("Child B"))).toBe(true);
    });

    it("renders nested tree showing full hierarchy", () => {
      // [SPEC] Nested tree — Shows full hierarchy (root > parent > leaf)
      const tree = new Tree("Root");
      const parent = tree.add("Parent");
      parent.add("Leaf");
      const lines = collectLines(tree, { maxWidth: 40 });
      expect(lines.some((l) => l.includes("Root"))).toBe(true);
      expect(lines.some((l) => l.includes("Parent"))).toBe(true);
      expect(lines.some((l) => l.includes("Leaf"))).toBe(true);
    });

    it("uses ASCII guides when asciiOnly is true, ending a sibling list with `--", () => {
      const tree = new Tree("Root");
      tree.add("a").add("b");
      tree.add("c");
      const lines = collectLines(tree, { maxWidth: 40, asciiOnly: true });
      expect(lines.map((l) => l.trimEnd())).toEqual(["Root", "+-- a", "|   `-- b", "`-- c"]);
    });

    it("hides children when expanded is false", () => {
      // [SPEC] expanded: false — Children are hidden; only root label shown
      const tree = new Tree("Root", { expanded: false });
      tree.add("Hidden");
      const lines = collectLines(tree, { maxWidth: 40 });
      expect(lines.some((l) => l.includes("Root"))).toBe(true);
      expect(lines.some((l) => l.includes("Hidden"))).toBe(false);
    });

    it("hides the root and the column its children hang from when hideRoot is true", () => {
      const tree = new Tree("Root", { hideRoot: true });
      tree.add("a").add("b");
      tree.add("c");
      const lines = collectLines(tree, { maxWidth: 40 });
      expect(lines.map((l) => l.trimEnd())).toEqual(["a", "└── b", "c"]);
      expect(tree.measure({ maxWidth: 40 }).maximum).toBe(5);
    });

    it("builds a child from every node option, and refuses hideRoot on one", () => {
      const node: TreeNodeOptions = { guideStyle: "bold green", expanded: false };
      const child = new Tree("Root").add("child", node);
      child.add("grandchild");
      expect(child.expanded).toBe(false);
      expect(child.guideStyle).toBe("bold green");
      const root: TreeOptions = { hideRoot: true };
      // @ts-expect-error only a tree's root is hidden, so a child's options cannot carry hideRoot
      new Tree("Root").add("child", root);
    });

    it("draws a child's label even when its options, upcast past the type, carry hideRoot", () => {
      const upcast: TreeNodeOptions = { hideRoot: true } as TreeOptions;
      const child = new Tree("Root").add("child", upcast);
      child.add("grandchild");
      // Drawn on its own, a child is the top of its tree: the one place hideRoot is read.
      const lines = collectLines(child, { maxWidth: 40 });
      expect(lines.map((l) => l.trimEnd())).toEqual(["child", "└── grandchild"]);
    });

    it("applies guideStyle to guide segments", () => {
      // [SPEC] guideStyle — Style for the guide lines
      const tree = new Tree("Root", { guideStyle: "bold green" });
      tree.add("Child");
      const segs = collectSegments(tree, { maxWidth: 40 });
      // A bold guide draws heavy (┗━━), so the guide segment is found by that glyph.
      const guideSegs = segs.filter((s) => s.text.includes("┗"));
      expect(guideSegs.length).toBeGreaterThan(0);
      const green = Style.parse("not bold green");
      for (const s of guideSegs) expect(s.style?.equals(green)).toBe(true);
    });
  });

  // A row's terminator is the tree's, not its label's: an empty label emits no
  // text and so no newline either, and the row that follows then renders its
  // guides onto the same line — `Root`, then `├── ├── after`.
  it("gives a label with nothing in it a row of its own", () => {
    const tree = new Tree("Root");
    tree.add("");
    tree.add("after");
    const lines = collectLines(tree, { maxWidth: 40 });
    expect(lines).toHaveLength(3);
    expect(lines[2]).toContain("after");
    expect(lines[2]!.match(/├|└/g)).toHaveLength(1);
  });

  it("leaves a space where a label's row edge cuts through a wide glyph", () => {
    // Python Rich 9d8f9a3 prints these two rows for the same tree at width 9.
    const label = (): RichText => new RichText("日本語日本語", { overflow: "ignore" });
    const tree = new Tree(label());
    tree.add(label());
    expect(collectLines(tree, { maxWidth: 9 })).toEqual(["日本語日 ", "└── 日本 "]);
  });

  // Python Rich 9d8f9a3 draws this tree the same way. Rows below the first level
  // once carried only the continuation rail — `│   b` — and no guide style.
  it("draws a branch on every row, at every depth, in the guide style", () => {
    const tree = new Tree("root", { guideStyle: "red" });
    const a = tree.add("a");
    a.add("b").add("c");
    a.add("d");
    tree.add("e");
    const segments = collectSegments(tree, { maxWidth: 40 });
    const lines = Segment.splitLines(segments);
    expect(lines.map((l) => l.map((s) => s.text).join(""))).toEqual([
      "root",
      "├── a",
      "│   ├── b",
      "│   │   └── c",
      "│   └── d",
      "└── e",
    ]);
    const red = Style.parse("not bold red");
    for (const line of lines.slice(1)) {
      const guides = line.slice(0, -1);
      expect(guides.length).toBeGreaterThan(0);
      for (const guide of guides) expect(guide.style?.equals(red)).toBe(true);
    }
  });

  it("stacks a node's guide style onto its ancestors' for the guides it opens", () => {
    const tree = new Tree("root", { guideStyle: "red" });
    tree.add("a", { guideStyle: "italic" }).add("b");
    const lines = Segment.splitLines(collectSegments(tree, { maxWidth: 40 }));
    const [rail, branch] = lines[2]!;
    expect(rail!.text).toBe("    ");
    expect(rail!.style?.equals(Style.parse("not bold red"))).toBe(true);
    expect(branch!.text).toBe("└── ");
    expect(branch!.style?.equals(Style.parse("not bold red italic"))).toBe(true);
  });

  // Python Rich 9d8f9a3 prints `    ┗━━ b` and `    ╚══ b` for these trees, every
  // guide `not bold not underline2 red` (Rich's spelling; here `not doubleUnderline`): the attribute picks the glyphs and is
  // taken off the guide. Once these drew light glyphs in bold. A style holds one
  // underline, so only a double one is taken off, leaving `not underline`.
  it.each([
    ["bold", "┗━━ ", "not bold red"],
    ["doubleUnderline", "╚══ ", "not bold not underline red"],
  ])("draws a %s guide with its glyph set, and without the attribute", (weight, branch, drawn) => {
    const tree = new Tree("root", { guideStyle: "red" });
    tree.add("a", { guideStyle: weight }).add("b");
    const lines = Segment.splitLines(collectSegments(tree, { maxWidth: 40 }));
    expect(lines.map((line) => line.map((s) => s.text).join(""))).toEqual(["root", "└── a", `    ${branch}b`]);
    // The root's guides are red alone; the branch `a` opens carries the weight.
    const styles = lines.slice(1).flatMap((line) => line.slice(0, -1)).map((segment) => segment.style?.toString());
    expect(styles).toEqual(["not bold red", "not bold red", drawn]);
    expect(tree.measure({ maxWidth: 40 }).maximum).toBe(9);
  });

  // Python Rich 9d8f9a3 draws these rows: a fork, a rail under a two-line label,
  // and an end, each in the weight's own glyphs. Every glyph is four cells, the
  // width `measure` counts per guide without drawing one.
  it.each([
    ["bold", ["root", "┣━━ a", "┃   a2", "┃   ┗━━ x", "┗━━ b"]],
    ["doubleUnderline", ["root", "╠══ a", "║   a2", "║   ╚══ x", "╚══ b"]],
  ])("draws every role of a %s guide in one weight", (weight, rows) => {
    const tree = new Tree("root", { guideStyle: weight });
    tree.add("a\na2").add("x");
    tree.add("b");
    expect(collectLines(tree, { maxWidth: 40 }).map((l) => l.trimEnd())).toEqual(rows);
    expect(tree.measure({ maxWidth: 40 }).maximum).toBe(9);
  });

  it("draws a bold guide in ASCII when the terminal cannot draw heavy lines", () => {
    const tree = new Tree("root", { guideStyle: "bold" });
    tree.add("a");
    tree.add("b");
    expect(collectLines(tree, { maxWidth: 40, asciiOnly: true }).map((l) => l.trimEnd())).toEqual(["root", "+-- a", "`-- b"]);
  });

  // `style` was stored and never read: `add("a", { style: "cyan" })` printed an
  // unstyled "a". Python Rich 9d8f9a3 stacks it the way it stacks guide styles.
  it("draws a node's label in its style, stacked onto its ancestors'", () => {
    const tree = new Tree("root", { style: "bold" });
    tree.add("a", { style: "cyan" }).add("b");
    tree.add("c");
    const lines = Segment.splitLines(collectSegments(tree, { maxWidth: 40 }));
    const label = (row: number) => lines[row]!.at(-1)!;
    expect(label(0).style?.equals(Style.parse("bold"))).toBe(true);
    expect(label(1).text).toBe("a");
    expect(label(1).style?.equals(Style.parse("bold cyan"))).toBe(true);
    expect(label(2).text).toBe("b");
    expect(label(2).style?.equals(Style.parse("bold cyan"))).toBe(true);
    expect(label(3).text).toBe("c");
    expect(label(3).style?.equals(Style.parse("bold"))).toBe(true);
  });

  it("lets a label's own markup win over its node's style", () => {
    const tree = new Tree("root");
    tree.add("[red]a[/]", { style: "cyan italic" });
    const lines = Segment.splitLines(collectSegments(tree, { maxWidth: 40 }));
    expect(lines[1]!.at(-1)!.style?.equals(Style.parse("red italic"))).toBe(true);
  });

  it("lays a node's background under every guide on every line of its row, and nothing else of its style", () => {
    const tree = new Tree("root", { guideStyle: "red" });
    tree.add("a").add("x\ny", { style: "bold on blue" });
    tree.add("sibling");
    const lines = Segment.splitLines(collectSegments(tree, { maxWidth: 40 }));
    const guides = [lines[2]!.slice(0, 2), lines[3]!.slice(0, 2)];
    expect(guides.map((line) => line.map((guide) => guide.text))).toEqual([["│   ", "└── "], ["│   ", "    "]]);
    for (const guide of guides.flat()) expect(guide.style?.equals(Style.parse("not bold red on blue"))).toBe(true);
  });

  it("carries a hidden root's style to the children standing in its place", () => {
    const tree = new Tree("root", { style: "cyan", hideRoot: true });
    tree.add("a");
    const lines = Segment.splitLines(collectSegments(tree, { maxWidth: 40 }));
    expect(lines).toHaveLength(1);
    expect(lines[0]!.at(-1)!.style?.equals(Style.parse("cyan"))).toBe(true);
  });

  // A label taller than one line once printed its later lines at column 0 and
  // then a blank row, because the row's newline followed the label's own.
  it("leads every line of a multi-line label with the guides, and adds no blank rows", () => {
    const tree = new Tree("root");
    const grid = Table.grid();
    grid.addColumn();
    grid.addRow("one");
    grid.addRow("two");
    grid.addRow("three");
    tree.add(grid).add("leaf");
    tree.add("last");
    expect(collectLines(tree, { maxWidth: 40 }).map((l) => l.trimEnd())).toEqual([
      "root",
      "├── one",
      "│   two",
      "│   three",
      "│   └── leaf",
      "└── last",
    ]);
  });

  describe("measurement", () => {
    it("minimum is greater than 0", () => {
      // [SPEC] Implements Measurable. minimum > 0
      const tree = new Tree("Root");
      const m = tree.measure({ maxWidth: 40 });
      expect(m.minimum).toBeGreaterThan(0);
    });

    it("measures a guide style name no theme defines as it measures no guide style", () => {
      // Only a render's theme can resolve the name, and a width needs none.
      const named = new Tree("Root", { guideStyle: "my.guide" });
      named.add("Child");
      const plain = new Tree("Root");
      plain.add("Child");
      expect(named.measure({ maxWidth: 40 })).toEqual(plain.measure({ maxWidth: 40 }));
    });
  });

  // rich-embed-1r2m: a label keeps its own end, so a trailing newline draws its
  // blank row under the label. Python Rich 9d8f9a3 at width 40.
  it("draws the blank row a label's trailing newline makes, as Rich does", () => {
    expect(collectLines(new Tree(new RichText("foo\n")), { maxWidth: 40 })).toEqual(["foo", ""]);
    const tree = new Tree("root");
    tree.add(new RichText("kid\n"));
    expect(collectLines(tree, { maxWidth: 40 })).toEqual(["root", "└── kid", "    "]);
  });

  // Python Rich 15 at width 20: a label that yields nothing has no row, and an
  // empty text with no end still yields its one empty line, so it keeps one.
  it("gives a label that draws nothing no row, and an empty text its row, as Rich does", () => {
    const tree = new Tree("root");
    tree.add({ render: () => [] });
    tree.add(new RichText("", { end: "" }));
    tree.add("leaf");
    expect(collectLines(tree, { maxWidth: 20 })).toEqual(["root", "├── ", "└── leaf"]);
  });
});

// rich-animation-42lg.8qh: which sibling is last is decided by what draws a row,
// not by how many children there are. Rich chooses it from the children alone
// and draws `├──` over a last child that drew nothing.
describe("a child that draws no rows", () => {
  const curve = { seconds: 1, ease: EASES.linear, swing: 1 };
  const life = (name: string, entered: number) =>
    lifecycle(new RichText(name), { enter: throughColors(fadeIn(curve, 0)), exit: throughColors(dissolveOut(curve, 0)), key: name }, entered);
  type Life = ReturnType<typeof life>;
  // At t=3: `shown` arrived at 1, `before` enters at 5, `gone` finished leaving at 2.
  const t = 3;
  const elements = { shown: life("shown", 0), before: life("before", 5), gone: life("gone", 0).leave(1) };
  // Drawn as the animation answers, and placed in a frame for `t`, which stamps it: a frame of no cells that still says when it changes.
  const draws = { unstamped: (l: Life) => l.at(t), stamped: (l: Life) => inFrame(l, t) };

  for (const [how, drawn] of Object.entries(draws)) {
    for (const absent of ["before", "gone"] as const) {
      it(`takes no place as the last child, ${absent}, ${how}`, () => {
        const tree = new Tree("build");
        tree.add(drawn(elements.shown));
        tree.add(drawn(elements[absent]));
        expect(collectLines(tree, { maxWidth: 40 })).toEqual(["build", "└── shown"]);
      });

      it(`takes no place in the middle, ${absent}, ${how}`, () => {
        const tree = new Tree("build");
        tree.add(drawn(elements.shown));
        tree.add(drawn(elements[absent]));
        tree.add("after");
        expect(collectLines(tree, { maxWidth: 40 })).toEqual(["build", "├── shown", "└── after"]);
      });

      it(`ends a hidden root's branch at the last child that draws, ${absent}, ${how}`, () => {
        const tree = new Tree("build", { hideRoot: true });
        tree.add(drawn(elements.shown)).add("inner");
        tree.add(drawn(elements[absent]));
        expect(collectLines(tree, { maxWidth: 40 })).toEqual(["shown", "└── inner"]);
      });
    }
  }

  it("still says when it changes, though it draws no row", () => {
    const tree = new Tree("build");
    tree.add(elements.shown);
    tree.add(elements.before);
    expect(drawnAt(tree, t, { maxWidth: 40 }).validUntil).toBe(5);
  });

  it("keeps its place while something beneath it draws", () => {
    const tree = new Tree("build");
    tree.add(elements.before.at(t)).add("inner");
    tree.add(elements.gone.at(t));
    expect(collectLines(tree, { maxWidth: 40 })).toEqual(["build", "└── └── inner"]);
  });

  it("is told apart from a label of no width, which draws its row and is measured with it", () => {
    const tree = new Tree("a");
    tree.add("");
    const { maximum } = tree.measure({ maxWidth: 40 });
    expect(collectLines(tree, { maxWidth: maximum })).toEqual(["a", "└── "]);
  });

  it("leaves what draws beneath it on its own branch, not its sibling's", () => {
    const tree = new Tree("build");
    tree.add("a");
    tree.add(elements.before.at(t)).add("inner");
    tree.add("c");
    expect(collectLines(tree, { maxWidth: 40 })).toEqual(["build", "├── a", "├── └── inner", "└── c"]);
  });

  it("is not measured, so measure agrees with the rows render draws", () => {
    const tree = new Tree("a");
    tree.add(elements.before.at(t)).add(inFrame(elements.gone, t));
    expect(tree.measure({ maxWidth: 40 })).toEqual({ minimum: 1, maximum: 1 });
    const lines = collectLines(tree, { maxWidth: Infinity });
    expect(lines).toEqual(["a"]);
    expect(Math.max(...lines.map((line) => cellLen(line)))).toBe(tree.measure({ maxWidth: 40 }).maximum);
  });
});
