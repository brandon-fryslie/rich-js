import { describe, it, expect } from "vitest";
import { Table, Column, type ColumnOptions, type TableOptions } from "../../src/renderables/table.js";
import { Panel } from "../../src/renderables/panel.js";
import { Group } from "../../src/renderables/group.js";
import { RichText } from "../../src/core/text.js";
import { MarkupError, renderMarkup } from "../../src/core/markup.js";
import { Segment } from "../../src/core/segment.js";
import { ASCII, ASCII_DOUBLE_HEAD, MARKDOWN, HEAVY_HEAD, SIMPLE, SQUARE, Box } from "../../src/core/box.js";
import { cellLen } from "../../src/core/cells.js";
import { renderToString } from "../../src/core/render.js";
import type { PaddingDimensions } from "../../src/renderables/padding.js";
import type { OverflowMethod, Renderable, RenderOptions } from "../../src/core/protocol.js";

// [LAW:behavior-not-structure] Tests assert behavioral contracts, not implementation details

function collectLines(r: Renderable, opts: RenderOptions): string[] {
  const segs = [...r.render(opts)];
  return Segment.splitLines(segs).map((l) => l.map((s) => s.text).join(""));
}

describe("Table", () => {
  it("renders with header and data rows", () => {
    const t = new Table({ box: ASCII });
    t.addColumn("Name");
    t.addColumn("Age");
    t.addRow("Alice", "30");
    t.addRow("Bob", "25");
    const lines = collectLines(t, { maxWidth: 40 });
    expect(lines.length).toBeGreaterThanOrEqual(5); // top + header + sep + 2 rows + bottom
    expect(lines.some((l) => l.includes("Alice"))).toBe(true);
    expect(lines.some((l) => l.includes("Bob"))).toBe(true);
    expect(lines.some((l) => l.includes("Name"))).toBe(true);
  });

  it("draws the header row with the head characters", () => {
    const t = new Table();
    t.addColumn("A");
    t.addColumn("B");
    t.addRow("1", "2");
    expect(collectLines(t, { maxWidth: 40 })).toEqual([
      "┏━━━┳━━━┓",
      "┃ A ┃ B ┃",
      "┡━━━╇━━━┩",
      "│ 1 │ 2 │",
      "└───┴───┘",
    ]);
  });

  // Header, body and footer rows all come out of one code path, so selecting the
  // head glyphs per-row is the whole difficulty — hardcode them and every row
  // goes heavy. The default box draws its footer on the body verticals, which is
  // what the reference does for it; the sentinel-grid test below is the one that
  // proves the footer reads its own line rather than borrowing the body's.
  it("leaves the footer row on the body characters", () => {
    const t = new Table({ showFooter: true });
    t.addColumn("Head", { footer: "Foot" });
    t.addRow("1");
    const lines = collectLines(t, { maxWidth: 40 });
    expect(lines).toContain("┃ Head ┃");
    expect(lines).toContain("│ 1    │");
    expect(lines).toContain("│ Foot │");
  });

  // Every row a table can draw comes from its own line of the box grid, and a
  // grid of distinct glyphs is what makes a row sourced from the wrong line
  // visible. The exception is a content row's fill column — the reference
  // writes a space there and nothing ever draws it. The frames the shipped
  // constants draw are pinned in test/core/box.test.ts.
  it("draws each row from its own line of the box grid", () => {
    const sentinel = new Box(
      "1234\n" +
      "5 67\n" +
      "89ab\n" +
      "c de\n" +
      "fghi\n" +
      "jklm\n" +
      "n op\n" +
      "qrst",
    );
    const t = new Table({ box: sentinel, showFooter: true, showLines: true });
    t.addColumn("A", { footer: "F" });
    t.addColumn("B", { footer: "G" });
    t.addRow("1", "2");
    t.addRow("3", "4");

    expect(collectLines(t, { maxWidth: 40 })).toEqual([
      "122232224",   // top border
      "5 A 6 B 7",   // header content
      "8999a999b",   // header separator
      "c 1 d 2 e",   // body content
      "fggghgggi",   // row separator
      "c 3 d 4 e",   // body content
      "jkkklkkkm",   // footer separator
      "n F o G p",   // footer content
      "qrrrsrrrt",   // bottom border
    ]);
  });

  it("renders empty table without error", () => {
    const t = new Table({ box: ASCII });
    t.addColumn("Col");
    const lines = collectLines(t, { maxWidth: 40 });
    expect(lines.length).toBeGreaterThanOrEqual(1);
  });

  it("renders with no columns as blank line", () => {
    const t = new Table();
    const lines = collectLines(t, { maxWidth: 40 });
    expect(lines.length).toBeGreaterThanOrEqual(1);
  });

  it("auto-creates columns from addRow", () => {
    const t = new Table({ box: ASCII });
    t.addRow("a", "b", "c");
    expect(t.columns).toHaveLength(3);
  });

  it("hides header when showHeader is false", () => {
    const t = new Table({ box: ASCII, showHeader: false });
    t.addColumn("Name");
    t.addRow("Alice");
    const lines = collectLines(t, { maxWidth: 40 });
    expect(lines.some((l) => l.includes("Name"))).toBe(false);
    expect(lines.some((l) => l.includes("Alice"))).toBe(true);
  });

  it("shows lines between rows when showLines is true", () => {
    const t = new Table({ box: ASCII, showLines: true });
    t.addColumn("Name");
    t.addRow("Alice");
    t.addRow("Bob");
    const lines = collectLines(t, { maxWidth: 40 });
    // Should have separators between data rows
    const separatorLines = lines.filter((l) => l.includes("---") || l.includes("+-"));
    expect(separatorLines.length).toBeGreaterThanOrEqual(2); // header sep + row sep
  });

  it("renders with title", () => {
    const t = new Table({ box: ASCII, title: "My Table" });
    t.addColumn("Col");
    t.addRow("data");
    const lines = collectLines(t, { maxWidth: 40 });
    expect(lines.some((l) => l.includes("My Table"))).toBe(true);
  });

  it("renders with caption", () => {
    const t = new Table({ box: ASCII, caption: "End" });
    t.addColumn("Col");
    t.addRow("data");
    const lines = collectLines(t, { maxWidth: 40 });
    expect(lines.some((l) => l.includes("End"))).toBe(true);
  });

  it("renders MARKDOWN style", () => {
    const t = new Table({ box: MARKDOWN });
    t.addColumn("A");
    t.addColumn("B");
    t.addRow("1", "2");
    const lines = collectLines(t, { maxWidth: 40 });
    expect(lines.some((l) => l.includes("|"))).toBe(true);
  });

  // A MARKDOWN table is already drawable without unicode, so the terminal that
  // cannot draw unicode is no reason to take it away — the caller picked this
  // frame and gets to keep it.
  it("keeps the MARKDOWN frame on a terminal without unicode", () => {
    const t = new Table({ box: MARKDOWN });
    t.addColumn("A");
    t.addColumn("B");
    t.addRow("1", "2");
    expect(collectLines(t, { maxWidth: 40, asciiOnly: true })).toEqual([
      "         ",
      "| A | B |",
      "|---|---|",
      "| 1 | 2 |",
      "         ",
    ]);
  });

  // The two box swaps compose: `asciiOnly` hands ASCII_DOUBLE_HEAD straight
  // through, so `plainHeaded` still has a box it recognises and answers with
  // ASCII2's crossed edge. Replacing the box first left `plainHeaded` holding
  // ASCII, whose edge runs uncrossed — "+-------+" rather than "+---+---+".
  it("reaches ASCII2 for a headerless ASCII_DOUBLE_HEAD without unicode", () => {
    const t = new Table({ box: ASCII_DOUBLE_HEAD, showHeader: false });
    t.addColumn("A");
    t.addColumn("B");
    t.addRow("1", "2");
    expect(collectLines(t, { maxWidth: 40, asciiOnly: true })).toEqual([
      "+---+---+",
      "| 1 | 2 |",
      "+---+---+",
    ]);
  });

  it("renders as grid with no borders", () => {
    const t = Table.grid();
    t.addColumn();
    t.addColumn();
    t.addRow("left", "right");
    const lines = collectLines(t, { maxWidth: 40 });
    expect(lines.some((l) => l.includes("left"))).toBe(true);
    expect(lines.some((l) => l.includes("right"))).toBe(true);
    expect(lines.some((l) => l.includes("|"))).toBe(false);
  });

  it("rowCount reflects added rows", () => {
    const t = new Table();
    t.addColumn("Col");
    expect(t.rowCount).toBe(0);
    t.addRow("a");
    t.addRow("b");
    expect(t.rowCount).toBe(2);
  });

  it("leaves a column with no footer blank beside one that has a footer", () => {
    // The only test that reads the absent-footer arm's content: a footerless
    // column renders blank rather than borrowing anything. Matches the
    // reference character for character.
    const t = new Table({ showFooter: true });
    t.addColumn("A", { footer: "F" });
    t.addColumn("B");
    t.addRow("1", "2");
    expect(collectLines(t, { maxWidth: 20 })).toEqual([
      "┏━━━┳━━━┓",
      "┃ A ┃ B ┃",
      "┡━━━╇━━━┩",
      "│ 1 │ 2 │",
      "├───┼───┤",
      "│ F │   │",
      "└───┴───┘",
    ]);
  });

  // The flag alone decides whether these rows are drawn. Both used to
  // additionally require some column to have content, so a table that asked for
  // a row silently did not get one and nothing reported it. The four frames
  // below came from Python Rich at width 20, not from this port.
  it("draws the footer row when showFooter is set and no column has a footer", () => {
    const t = new Table({ showFooter: true });
    t.addColumn("H");
    t.addRow("x");
    expect(collectLines(t, { maxWidth: 20 })).toEqual([
      "┏━━━┓",
      "┃ H ┃",
      "┡━━━┩",
      "│ x │",
      "├───┤",
      "│   │",
      "└───┘",
    ]);
  });

  it("draws the same footer row whether the footer is absent or empty", () => {
    // `footer: ""` was the one spelling that unlocked the row, so the two
    // footerless spellings disagreed with each other as well as with Rich.
    // Absent and empty are the same footer; this is the arm that says so.
    const absent = new Table({ showFooter: true });
    absent.addColumn("H");
    absent.addRow("x");
    const empty = new Table({ showFooter: true });
    empty.addColumn("H", { footer: "" });
    empty.addRow("x");
    expect(collectLines(absent, { maxWidth: 20 })).toEqual(collectLines(empty, { maxWidth: 20 }));
  });

  it("draws the header row and its separator when every header is blank", () => {
    // Blank headers used to cost two lines rather than one: the guard sat above
    // the separator as well as the row it was about.
    const t = new Table();
    t.addColumn("");
    t.addRow("x");
    expect(collectLines(t, { maxWidth: 20 })).toEqual([
      "┏━━━┓",
      "┃   ┃",
      "┡━━━┩",
      "│ x │",
      "└───┘",
    ]);
  });

  it("draws no header row when showHeader is false and the header has content", () => {
    // The negative arm of the same flag. Reading the flag alone has to keep
    // suppressing a header that has content, not merely stop suppressing a
    // blank one — and the box goes plain-headed with it.
    const t = new Table({ showHeader: false });
    t.addColumn("H");
    t.addRow("x");
    expect(collectLines(t, { maxWidth: 20 })).toEqual([
      "┌───┐",
      "│ x │",
      "└───┘",
    ]);
  });

  // The same flags decide what a column is measured against, because the
  // reference measures exactly the cells it draws — `_measure_column` iterates
  // the `_get_cells` that `_render` iterates. The width path used to enumerate
  // that set for itself and got both ends wrong at once. Frames from Python
  // Rich; the widths, not the glyphs, are what these two pin.
  it("sizes a column to a footer wider than everything above it", () => {
    // The footer defect that loses data rather than a line: a totals row is
    // where the footer is the widest cell in its column, and it was the one
    // cell `_naturalWidth` never looked at, so the column came out 1 cell wide
    // and the total rendered as `…`.
    const t = new Table({ showFooter: true });
    t.addColumn("A", { footer: "TOTALS ARE LONG" });
    t.addColumn("B", { footer: "F" });
    t.addRow("1", "2");
    expect(collectLines(t, { maxWidth: 60 })).toEqual([
      "┏━━━━━━━━━━━━━━━━━┳━━━┓",
      "┃ A               ┃ B ┃",
      "┡━━━━━━━━━━━━━━━━━╇━━━┩",
      "│ 1               │ 2 │",
      "├─────────────────┼───┤",
      "│ TOTALS ARE LONG │ F │",
      "└─────────────────┴───┘",
    ]);
  });

  it("does not size a column to a header showHeader has suppressed", () => {
    // The header half wastes width instead of losing data, so it needs a header
    // longer than its content to show at all — the suppressed-header test above
    // has a one-cell header and passes either way.
    const t = new Table({ showHeader: false });
    t.addColumn("LONGHEADER");
    t.addRow("x");
    expect(collectLines(t, { maxWidth: 40 })).toEqual([
      "┌───┐",
      "│ x │",
      "└───┘",
    ]);
  });

  it("shows footer when showFooter is true", () => {
    const t = new Table({ box: ASCII, showFooter: true });
    t.addColumn("Name", { footer: "Total" });
    t.addRow("Alice");
    const lines = collectLines(t, { maxWidth: 40 });
    expect(lines.some((l) => l.includes("Total"))).toBe(true);
  });

  it("expands to fill maxWidth when expand is true", () => {
    const t = new Table({ box: ASCII, expand: true });
    t.addColumn("A");
    t.addRow("x");
    const lines = collectLines(t, { maxWidth: 40 });
    // All content lines should be maxWidth wide
    const contentLines = lines.filter((l) => l.length > 0);
    expect(contentLines.every((l) => l.length === 40)).toBe(true);
  });

  it("spreads the slack in proportion to natural content, so the widest column grows most", () => {
    // Every column gets its natural content width (1, 3 and 9), and the 17
    // cells left over go by those widths with their padding (3, 5 and 11),
    // each share rounded up as Rich's `ratio_distribute` rounds it. Python Rich
    // 9d8f9a3 prints this frame for the same table at width 40.
    const t = new Table({ box: ASCII, expand: true });
    t.addColumn("A");
    t.addColumn("Bee");
    t.addColumn("CCCCCCCCC");
    t.addRow("x", "yy", "zzz");
    expect(collectLines(t, { maxWidth: 40 })).toEqual([
      "+--------------------------------------+",
      "| A    | Bee      | CCCCCCCCC          |",
      "|------+----------+--------------------|",
      "| x    | yy       | zzz                |",
      "+--------------------------------------+",
    ]);
  });

  it("hands an expanding grid's leftover cells to the columns Rich gives them to", () => {
    // Python Rich 9d8f9a3's `Table.grid(expand=True)` at width 20, whose
    // padding is 0. 17 cells over widths 2 and 1: the first column's share
    // rounds up to 12, where a largest-remainder split gives 11.
    const grid = Table.grid({ expand: true, padding: 0 });
    grid.addColumn();
    grid.addColumn();
    grid.addRow("aa", "b");
    expect(collectLines(grid, { maxWidth: 20 })).toEqual(["aa            b     "]);
  });

  it("keeps a declared column width under expand and stretches only the columns that bid", () => {
    const t = new Table({ box: ASCII, expand: true });
    t.addColumn("A", { width: 6 });
    t.addColumn("Bee");
    t.addRow("x", "yy");
    expect(collectLines(t, { maxWidth: 40 })).toEqual([
      "+--------------------------------------+",
      "| A      | Bee                         |",
      "|--------+-----------------------------|",
      "| x      | yy                          |",
      "+--------------------------------------+",
    ]);
  });

  it("renders a squeezed table the same with or without expand", () => {
    // At or below its natural width no cells are left over, so there is
    // nothing for expand to hand out.
    const build = (expand: boolean): Table => {
      const t = new Table({ box: ASCII, expand });
      t.addColumn("A");
      t.addColumn("Bee");
      t.addColumn("CCCCCCCCC");
      t.addRow("x", "yy", "zzz");
      return t;
    };
    for (const maxWidth of [12, 16, 20, 23]) {
      expect(collectLines(build(true), { maxWidth })).toEqual(collectLines(build(false), { maxWidth }));
    }
  });

  // Python Rich 9d8f9a3's `Table.grid(padding=(0, 1, 0, 0), ...)` — this
  // port's grid padding — which pads no edge and collapses its padding.
  describe("a grid pads between its columns and never at its edges", () => {
    it("carries a right-justified column to the far edge when it expands", () => {
      const grid = Table.grid({ expand: true });
      grid.addColumn();
      grid.addColumn("", { justify: "right" });
      grid.addRow("Left side", "Right side");
      expect(collectLines(grid, { maxWidth: 40 })).toEqual(["Left side                     Right side"]);
    });

    it("ends at its last column's content when it does not expand", () => {
      const grid = Table.grid();
      grid.addColumn();
      grid.addColumn();
      grid.addRow("left", "right");
      expect(collectLines(grid, { maxWidth: 40 })).toEqual(["left right"]);
    });

    it("pays one gap between columns padded on both sides", () => {
      const grid = Table.grid({ padding: [0, 1] });
      grid.addColumn();
      grid.addColumn();
      grid.addColumn();
      grid.addRow("a", "bb", "c");
      expect(collectLines(grid, { maxWidth: 40 })).toEqual(["a bb c"]);
    });
  });

  it("measurement returns minimum > 0 and maximum >= minimum", () => {
    const t = new Table({ box: ASCII });
    t.addColumn("Name");
    t.addRow("Alice");
    const m = t.measure({ maxWidth: 40 });
    expect(m.minimum).toBeGreaterThan(0);
    expect(m.maximum).toBeGreaterThanOrEqual(m.minimum);
    expect(m.maximum).toBeLessThanOrEqual(40);
  });

  it("renders ASCII box with +, -, | characters", () => {
    const t = new Table({ box: ASCII });
    t.addColumn("Col");
    t.addRow("data");
    const lines = collectLines(t, { maxWidth: 40 });
    // ASCII box uses +, -, | for borders
    expect(lines.some((l) => l.includes("+"))).toBe(true);
    expect(lines.some((l) => l.includes("-"))).toBe(true);
    expect(lines.some((l) => l.includes("|"))).toBe(true);
  });

  it("renders empty table (no rows) without error when header is shown", () => {
    const t = new Table({ box: ASCII });
    t.addColumn("Col");
    const lines = collectLines(t, { maxWidth: 40 });
    // Should render header even with no data rows
    expect(lines.some((l) => l.includes("Col"))).toBe(true);
  });

  // A column with no cell at all has nothing to size to, and the reference
  // reads that as the whole offer rather than as zero. Every frame below is
  // Rich's own output for the same table, captured at the same width.
  describe("a table with no cells to measure fills the offer", () => {
    const rowless = (columns: readonly ColumnOptions[], options: TableOptions = {}): Table => {
      const t = new Table({ showHeader: false, ...options });
      for (const column of columns) t.addColumn("LONGHEADER", column);
      return t;
    };

    it.each([
      [20, 1, ["┌──────────────────┐", "└──────────────────┘"]],
      [20, 2, ["┌─────────┬────────┐", "└─────────┴────────┘"]],
      [40, 1, ["┌──────────────────────────────────────┐", "└──────────────────────────────────────┘"]],
      [40, 2, ["┌───────────────────┬──────────────────┐", "└───────────────────┴──────────────────┘"]],
    ])("at %i cells with %i column(s)", (width, count, frame) => {
      const table = rowless(Array.from({ length: count }, () => ({})));
      expect(collectLines(table, { maxWidth: width })).toEqual(frame);
    });

    it("still sizes to a header it draws", () => {
      expect(collectLines(rowless([{}], { showHeader: true }), { maxWidth: 40 })).toEqual([
        "┏━━━━━━━━━━━━┓",
        "┃ LONGHEADER ┃",
        "┡━━━━━━━━━━━━┩",
        "└────────────┘",
      ]);
    });

    it("takes what a declared width leaves", () => {
      expect(collectLines(rowless([{}, { width: 5 }]), { maxWidth: 40 })).toEqual([
        "┌──────────────────────────────┬───────┐",
        "└──────────────────────────────┴───────┘",
      ]);
    });

    it("is held to its own maxWidth, and a neighbour takes the rest", () => {
      expect(collectLines(rowless([{ maxWidth: 7 }, {}]), { maxWidth: 40 })).toEqual([
        "┌─────────┬────────────────────────────┐",
        "└─────────┴────────────────────────────┘",
      ]);
    });

    // The fill is a stretch on content of one cell, so the table still has a
    // natural width: a parent measuring it is told what it holds, not handed
    // back the offer, and an unbounded offer has something to fall back on.
    // Its minimum is the reference's `Measurement(1, …)`, one cell with no
    // padding, so Rich 15 measures this table's minimum at 5 too.
    it("measures its content, not the offer", () => {
      expect(rowless([{}, {}]).measure({ maxWidth: 40 })).toEqual({ minimum: 5, maximum: 9 });
    });

    it("renders at an unbounded offer", () => {
      expect(collectLines(rowless([{}, {}]), { maxWidth: Infinity })).toEqual([
        "┌───┬───┐",
        "└───┴───┘",
      ]);
      const grid = Table.grid();
      grid.addColumn();
      grid.addColumn();
      expect(collectLines(grid, { maxWidth: Infinity })).toEqual([]);
    });

    // The reference's expanding frame at either setting: a ratio is honoured
    // whether or not the table expands, the divergence `_columnDemands` names.
    it.each([false, true])("leaves a ratio neighbour its floor (expand: %s)", (expand) => {
      expect(collectLines(rowless([{ ratio: 1 }, {}], { expand }), { maxWidth: 40 })).toEqual([
        "┌───┬──────────────────────────────────┐",
        "└───┴──────────────────────────────────┘",
      ]);
    });

    // The reference pays the floor too, then overruns its 40-cell offer and
    // crops the right edge off; this is the same floor inside the offer.
    it("pays its minWidth before the fill", () => {
      expect(collectLines(rowless([{ minWidth: 30 }, {}]), { maxWidth: 40 })).toEqual([
        "┌─────────────────────────────────┬────┐",
        "└─────────────────────────────────┴────┘",
      ]);
    });

    it("stretches capped columns by the width each holds, not evenly", () => {
      expect(
        collectLines(rowless([{ maxWidth: 7 }, { maxWidth: 3 }], { expand: true }), { maxWidth: 40 }),
      ).toEqual(["┌────────────────────────┬─────────────┐", "└────────────────────────┴─────────────┘"]);
    });

    it("stretches past its maxWidth when the table expands", () => {
      expect(collectLines(rowless([{ maxWidth: 7 }], { expand: true }), { maxWidth: 40 })).toEqual([
        "┌──────────────────────────────────────┐",
        "└──────────────────────────────────────┘",
      ]);
    });
  });

  // Every frame here is Python Rich's output for the same table at the same
  // offer (`Table(width=40, box=box.SQUARE)`, console width 80).
  describe("a declared width is the table's size, not a ceiling", () => {
    const declared = (options: TableOptions = {}): Table => {
      const t = new Table({ width: 40, box: SQUARE, ...options });
      t.addColumn("A");
      t.addColumn("B");
      t.addRow("1", "2");
      return t;
    };
    const FORTY = [
      "┌───────────────────┬──────────────────┐",
      "│ A                 │ B                │",
      "├───────────────────┼──────────────────┤",
      "│ 1                 │ 2                │",
      "└───────────────────┴──────────────────┘",
    ];

    it("renders short content at the declared width", () => {
      expect(collectLines(declared(), { maxWidth: 80 })).toEqual(FORTY);
    });

    // The reference's `expand` is `self._expand or self.width is not None`, so
    // an explicit `expand=False` does not undo it there either.
    it("is not undone by expand: false", () => {
      expect(collectLines(declared({ expand: false }), { maxWidth: 80 })).toEqual(FORTY);
    });

    it("measures the declared width, bounded by the offer", () => {
      expect(declared().measure({ maxWidth: 80 })).toEqual({ minimum: 9, maximum: 40 });
      expect(declared().measure({ maxWidth: 20 })).toEqual({ minimum: 9, maximum: 20 });
    });

    it("renders at the offer when the offer is narrower", () => {
      expect(collectLines(declared(), { maxWidth: 20 }).map(cellLen)).toEqual(Array<number>(5).fill(20));
    });

    // Not Rich's frame: Rich stretches declared-width columns to 40, and here a
    // column's `width` holds under `expand` — the divergence `_columnDemands`
    // names — so a table of fixed columns is as wide as they are.
    it("leaves columns that declare their own width at that width", () => {
      const t = new Table({ width: 40, box: SQUARE });
      t.addColumn("A", { width: 3 });
      t.addColumn("B", { width: 3 });
      t.addRow("1", "2");
      expect(collectLines(t, { maxWidth: 80 }).map(cellLen)).toEqual(Array<number>(5).fill(13));
      expect(t.measure({ maxWidth: 80 }).maximum).toBe(13);
    });

    it("sizes a Panel that fits its content", () => {
      const lines = collectLines(new Panel(declared(), { expand: false }), { maxWidth: 80 });
      expect(lines.map(cellLen)).toEqual(Array<number>(lines.length).fill(44));
    });

    // An unbounded offer leaves nothing to fill, as with `expand`: the table
    // falls back to its content rather than measuring as infinitely wide.
    it("falls back to its content when neither width nor offer is finite", () => {
      expect(declared({ width: Infinity }).measure({ maxWidth: Infinity })).toEqual({
        minimum: 9,
        maximum: 9,
      });
    });
  });

  it("addSection adds separator between rows", () => {
    const t = new Table({ box: ASCII });
    t.addColumn("Name");
    t.addRow("Alice");
    t.addSection();
    t.addRow("Bob");
    const lines = collectLines(t, { maxWidth: 40 });
    // There should be a separator between Alice and Bob rows
    const aliceIdx = lines.findIndex((l) => l.includes("Alice"));
    const bobIdx = lines.findIndex((l) => l.includes("Bob"));
    // At least one separator line between them
    expect(bobIdx - aliceIdx).toBeGreaterThan(1);
  });

  // Negative padding used to reach the renderer, which either threw
  // `RangeError: Invalid count value` or drew rows wider than its own
  // border, depending on how wide the column was.
  it("treats negative padding as none", () => {
    const render = (padding: PaddingDimensions, cell: string): string[] => {
      const t = new Table({ box: ASCII, padding });
      t.addColumn(cell);
      t.addRow(cell);
      return collectLines(t, { maxWidth: 40 });
    };
    // "Alice" is the shape that used to render a row wider than its own
    // border; "x" is the shape that used to throw.
    for (const cell of ["Alice", "x"]) {
      expect(render(-1, cell), `cell ${cell}`).toEqual(render(0, cell));
    }
  });
});

describe("Column", () => {
  it("constructs with defaults", () => {
    const col = new Column();
    expect(col.justify).toBe("start");
    expect(col.noWrap).toBe(false);
    expect(col.highlight).toBe(false);
  });

  it("takes its table's highlight unless told otherwise, as Rich's add_column does", () => {
    const t = new Table({ highlight: true });
    t.addColumn("a");
    t.addColumn("b", { highlight: false });
    t.addRow("x", "y", "z");
    expect(t.columns.map((c) => c.highlight)).toEqual([true, false, true]);
  });

  it("flexible when ratio is set", () => {
    expect(new Column({ ratio: 2 }).flexible).toBe(true);
    expect(new Column().flexible).toBe(false);
  });

  it("overflow defaults to ellipsis", () => {
    const col = new Column();
    expect(col.overflow).toBe("ellipsis");
  });

  it("flexible is false when ratio is 0", () => {
    expect(new Column({ ratio: 0 }).flexible).toBe(false);
  });

  it("copy creates independent instance", () => {
    const col = new Column({ header: "Test", justify: "right", highlight: true });
    const copy = col.copy();
    expect(copy.justify).toBe("right");
    expect(copy.highlight).toBe(true);

    // Reassigning the original's header leaves the copy's alone.
    col.header = "Other";
    const drawn = [...copy.header.render({ maxWidth: 10 })].map((s) => s.text).join("");
    expect(drawn).toBe("Test\n");
  });
});

describe("A column's header and footer are stamped on assignment, not just at construction", () => {
  // `embed` is the one crossing where caller content becomes table
  // content, and it promises three things: a string is read as markup when it
  // is drawn, `end` is cleared
  // (a cell is a fragment, not a line), and a `RichText` is copied so the
  // caller no longer holds the table's cell. `Table.columns` hands out the live
  // column, so those promises have to survive an assignment made long after the
  // constructor ran. Header and footer are one rule at two positions, so they
  // are one assertion driven by two values.
  const positions = ["header", "footer"] as const;

  // Slack is deliberate: the data row is wide enough that a longer header or
  // footer has somewhere to go, so a leak shows up as text rather than being
  // cropped back off by the column width.
  function tableWithSlack(): Table {
    const t = new Table({ box: ASCII, showFooter: true });
    t.addColumn("Head", { footer: "Foot" });
    t.addRow("a wide data row");
    return t;
  }

  it.each(positions)(
    "copies a RichText assigned to %s, so the caller cannot mutate the table afterwards",
    (position) => {
      const t = tableWithSlack();
      let mine = new RichText("Mine");
      t.columns[0]![position] = mine;

      const before = collectLines(t, { maxWidth: 30 });
      expect(before.some((l) => l.includes("Mine"))).toBe(true);

      mine = mine.append("MUTATED");
      expect(collectLines(t, { maxWidth: 30 })).toEqual(before);
    },
  );

  // rich-embed-1r2m: the text keeps its `end`, and the cell's padding to its
  // width is what crops it. Python Rich 9d8f9a3 prints these frames at width 30.
  const endCropped = {
    header: ["┏━━━━━━━━━━┓", "┃ Mine     ┃", "┡━━━━━━━━━━┩", "│ xxxxxxxx │", "├──────────┤", "│          │", "└──────────┘"],
    footer: ["┏━━━━━━━━━━┓", "┃          ┃", "┡━━━━━━━━━━┩", "│ xxxxxxxx │", "├──────────┤", "│ Mine     │", "└──────────┘"],
  };
  it.each(positions)("draws a RichText assigned to %s with its own end cropped by the cell, as Rich does", (position) => {
    const t = new Table({ showFooter: true });
    t.addColumn("");
    t.addRow("xxxxxxxx");
    t.columns[0]![position] = new RichText("Mine", { end: "!!" });
    expect(collectLines(t, { maxWidth: 30 })).toEqual(endCropped[position]);
  });

  it.each(positions)("parses the markup of a string assigned to %s", (position) => {
    const t = tableWithSlack();
    t.columns[0]![position] = "[red]Mine[/red]";
    const segs = [...t.render({ maxWidth: 30 })];
    expect(segs.map((s) => s.text).join("")).not.toContain("[red]");
    expect(segs.find((s) => s.text === "Mine")?.style?.color?.name).toBe("red");
  });

  it.each(positions)("reads an undefined assigned to %s as the empty cell", (position) => {
    const t = tableWithSlack();
    t.columns[0]![position] = undefined;
    const drawn = collectLines(t, { maxWidth: 30 });
    t.columns[0]![position] = "";
    expect(drawn).toEqual(collectLines(t, { maxWidth: 30 }));
  });
});

// The figure's indent wraps with it, so the column's minimum carries the
// indent too; measured without it, the column was paid three cells short and
// the figure ellipsized while the title column still had room to wrap.
describe("An indented cell is measured as it is wrapped", () => {
  it("keeps the figure whole", () => {
    const grid = Table.grid({ padding: [0, 1, 0, 0], padEdge: false });
    grid.addRow("Star Wars Ep. VIII: The Last Jedi", "   $1,332,539,889");
    const first = renderToString(grid, { width: 26 }).split("\n")[0]!;
    expect(first.endsWith("   $1,332,539,889")).toBe(true);
  });
});

describe("Table stays inside the width it is given", () => {
  // A table wide enough to be squeezed hard, in the three frame shapes that
  // divide a width differently: a full box, a box without its outer edge, and
  // no box at all.
  const shapes: Array<[string, () => Table]> = [
    ["boxed", () => new Table({ box: HEAVY_HEAD })],
    ["edgeless", () => new Table({ box: ASCII, showEdge: false })],
    ["grid", () => Table.grid()],
  ];

  function populate(t: Table): Table {
    t.addColumn("Name");
    t.addColumn("Qty");
    t.addColumn("Price");
    t.addRow("Widget", "12", "$3.50");
    t.addRow("Gadget", "7", "$11.00");
    return t;
  }

  const widths = Array.from({ length: 32 }, (_, i) => i);

  for (const [name, make] of shapes) {
    it(`emits no line wider than the requested width (${name})`, () => {
      for (const width of widths) {
        const lines = collectLines(populate(make()), { maxWidth: width });
        const widest = Math.max(0, ...lines.map(cellLen));
        expect({ width, widest }).toEqual({ width, widest: Math.min(widest, width) });
      }
    });

    it(`reports a measurement range that contains itself (${name})`, () => {
      for (const width of widths) {
        const m = populate(make()).measure({ maxWidth: width });
        expect({ width, ...m }).toEqual({
          width,
          minimum: Math.min(m.minimum, m.maximum, width),
          maximum: Math.min(m.maximum, width),
        });
      }
    });
  }

  it("stays inside the width with a title and caption longer than the table", () => {
    const t = new Table({
      box: ASCII,
      title: "A title far longer than this table will ever be",
      caption: "and a caption to match",
    });
    populate(t);
    for (const width of widths) {
      const widest = Math.max(0, ...collectLines(t, { maxWidth: width }).map(cellLen));
      expect({ width, widest }).toEqual({ width, widest: Math.min(widest, width) });
    }
  });

  /*
   * A `RichText`'s own `overflow` beats the options `render` is handed, so a
   * caller could hand the table a title with no edge at all — `"ignore"` — and
   * the frame had no say: the title left at its natural width and ran straight
   * through the corner. The invariant above is what makes this a bug and not a
   * preference — the table owns its canvas.
   */
  it("stays inside the width when the title and caption carry their own \"ignore\"", () => {
    const long = "A title far longer than this table will ever be";
    const title = new RichText(long, { overflow: "ignore" });
    const caption = new RichText(long, { overflow: "ignore" });
    const t = populate(new Table({ box: ASCII, title, caption }));

    for (const width of widths) {
      const widest = Math.max(0, ...collectLines(t, { maxWidth: width }).map(cellLen));
      expect({ width, widest }).toEqual({ width, widest: Math.min(widest, width) });
    }
  });

  /*
   * Where that rule stops. `"ignore"` lifts the bound, so the table takes it;
   * every other method, and `noWrap`, only decides how a line meets an edge it
   * cannot move. Clearing those too would overrule a caller for no invariant's
   * sake, so the caller keeps them — and this is the test that says so,
   * because the cheap way to fix the bug above is to clear them all and never
   * notice.
   */
  it("leaves a title's own overflow method and noWrap to the caller", () => {
    // Unbreakable, because that is the only text whose overflow method is
    // observable: anything a wrap can resolve is resolved before the method is
    // consulted, and `ellipsis` and `fold` render a wrappable title alike.
    const word = "Aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const titleOf = (title: RichText) => {
      const lines = collectLines(populate(new Table({ box: ASCII, title })), { maxWidth: 20 });
      return lines.slice(0, lines.findIndex((line) => line.startsWith("+")));
    };
    const overflowed = (overflow?: OverflowMethod) => titleOf(new RichText(word, { overflow }));

    expect(overflowed("ellipsis")).toHaveLength(1);
    expect(overflowed("ellipsis")[0]!.trim().endsWith("\u2026")).toBe(true);
    expect(overflowed(undefined).length).toBeGreaterThan(1);
    // A wrappable title under `noWrap` is Rich's `no_wrap`: one line, cut.
    expect(titleOf(new RichText("A title far longer than this table", { noWrap: true }))).toHaveLength(1);
  });

  it("crops a wide-character title by cells, not by code units", () => {
    // Each ideograph is two cells: a 10-code-unit slice would be 20 cells wide.
    const t = new Table({ box: ASCII, title: "\u5e45\u5e45\u5e45\u5e45\u5e45\u5e45\u5e45\u5e45\u5e45\u5e45" });
    t.addColumn("A");
    t.addRow("x");
    // The table's own natural width is 5, so the title crops to 5 cells — a
    // code-unit slice would have left it 10 characters and 20 cells wide.
    expect([...new Set(collectLines(t, { maxWidth: 6 }).map(cellLen))]).toEqual([5]);
  });

  it("keeps a fixed-width column at its width and squeezes the rest", () => {
    const t = new Table({ box: ASCII, padding: 0 });
    t.addColumn("Fixed", { width: 4 });
    t.addColumn("Elastic");
    t.addRow("abcd", "a much longer cell than the other one");
    // 2 edges + 1 divider + the declared 4 leaves 5 for the elastic column,
    // which is far wider naturally and would win every cell if a declared
    // width competed on weight. It is a minimum that may not wrap, and the
    // elastic column may, so the squeeze collapses the elastic column first.
    // The elastic cell wraps down its five cells rather than ellipsizing on
    // one, so the first body line is what pins the split.
    expect(collectLines(t, { maxWidth: 12 })).toContain("|abcd|a    |");
  });

  // Python Rich 15 draws the `width` row at width 20. Unheld, the 32-cell floor
  // took every cell of the even cut and left the declared column none. A
  // `minWidth` floor is this port's, and is held the same way.
  it.each<ColumnOptions>([{ ratio: 1, width: 30 }, { ratio: 1, minWidth: 30, noWrap: true }])(
    "holds a ratio column's floor %o to the table, so a declared neighbour keeps its even share",
    (ratioColumn) => {
      const t = new Table({ box: ASCII, showHeader: false, padding: [0, 1] });
      t.addColumn("A", ratioColumn);
      t.addColumn("B", { width: 4 });
      t.addRow("abcdefghijklmnopqrstuvwxyz", "x");
      expect(collectLines(t, { maxWidth: 20 })).toContain("| abcdefghijk… | x |");
    },
  );

  it("pays a cell's padding before its content, as Rich does", () => {
    // Python Rich 15, `render_lines` at each width. A cell is its padding and
    // then its content, so one too narrow for both sides draws blank, and the
    // first content cell arrives once a cell holds its padding and one more.
    const t = new Table({ box: ASCII, showHeader: false, padding: [0, 1] });
    t.addColumn(undefined, { overflow: "crop" });
    t.addColumn(undefined, { overflow: "crop" });
    t.addRow("ab", "cd");
    expect(collectLines(t, { maxWidth: 6 })).toContain("| |  |");
    expect(collectLines(t, { maxWidth: 7 })).toContain("|  |  |");
    expect(collectLines(t, { maxWidth: 9 })).toContain("| a | c |");
  });

  it("draws a column it collapsed to nothing, and drops one whose divider does not fit", () => {
    const t = new Table({ box: ASCII, showHeader: false, padding: 0 });
    t.addColumn();
    t.addColumn();
    t.addColumn();
    t.addRow("a", "b", "c");
    // 2 edges + 3 cells + 2 dividers needs 7; at 6 the last column is drawn
    // with no cell, as Python Rich 15 draws it.
    expect(collectLines(t, { maxWidth: 6 })).toContain("|a|b||");
    expect(collectLines(t, { maxWidth: 7 })).toContain("|a|b|c|");
    // At 3 the edges and one divider are all there is: the third column's
    // divider would cross the frame, so that column is not drawn.
    expect(collectLines(t, { maxWidth: 3 })).toEqual(["+-+", "|||", "+-+"]);
  });

  it("gives a width-0 column no content cell, only its padding and divider", () => {
    const t = new Table({ box: ASCII, showHeader: false });
    t.addColumn(undefined, { width: 0 });
    t.addColumn();
    t.addRow("hidden", "shown");
    // A spacer asks for nothing but its padding — the two cells.
    expect(collectLines(t, { maxWidth: 20 })).toContain("|  | shown |");
  });

  it("gives a column with no header and no content no content cell either", () => {
    const t = new Table({ box: ASCII, showHeader: false });
    t.addColumn();
    t.addColumn();
    t.addRow("", "x");
    expect(collectLines(t, { maxWidth: 20 })).toContain("|  | x |");
  });

  it("floors a negative declared width at zero instead of throwing", () => {
    const t = new Table({ box: ASCII, showHeader: false });
    t.addColumn(undefined, { width: -3 });
    t.addColumn();
    t.addRow("hidden", "shown");
    expect(collectLines(t, { maxWidth: 20 })).toContain("|  | shown |");
  });

  // A ratio column never reaches a cap of its own, so it is the shape that
  // decides whether the width apportionment terminates on its own or only
  // because the width happened to be small.
  function ratioTable(): Table {
    const t = new Table({ box: ASCII });
    t.addColumn("A", { ratio: 1 });
    t.addColumn("B", { ratio: 3 });
    t.addRow("x", "y");
    return t;
  }

  it("apportions a very large width exactly", () => {
    // A regression guard, not a demonstration: the cell-at-a-time version this
    // replaced also passed, in 11ms — a million rounds of a two-element loop is
    // not slow enough to catch that way.
    expect(Math.max(...collectLines(ratioTable(), { maxWidth: 1_000_000 }).map(cellLen)))
      .toBe(1_000_000);
  }, 2000);

  it("returns control on an unbounded width instead of looping forever", () => {
    // `Infinity - 1 === Infinity`, so a loop that drains a budget one cell at a
    // time never leaves it. An infinite cell count cannot be rendered, so this
    // fails — but it fails, which is the contract under test.
    //
    // Read the timeout below as documentation, not as a net: the regression is
    // a synchronous loop, so it blocks the event loop and vitest cannot
    // interrupt it. This test caught the bug by wedging the run until the CI
    // job was killed, which is how it will report a reintroduction too.
    expect(() => [...ratioTable().render({ maxWidth: Infinity })]).toThrow(RangeError);
  }, 2000);

  it("leaves an ordinary table renderable at an unbounded width", () => {
    // Every bounded column caps at its natural width, so there is nothing left
    // to apportion and no reason to fail. Rejecting non-finite widths outright
    // would have cost this.
    const t = new Table({ box: ASCII });
    t.addColumn("A");
    t.addColumn("B");
    t.addRow("x", "y");
    expect(collectLines(t, { maxWidth: Infinity })).toContain("| A | B |");
  }, 2000);

  it("renders at its natural width when the width offered exceeds it", () => {
    const wide = collectLines(populate(new Table({ box: HEAVY_HEAD })), { maxWidth: 200 });
    const exact = collectLines(populate(new Table({ box: HEAVY_HEAD })), { maxWidth: 25 });
    expect(wide).toEqual(exact);
    expect(Math.max(...wide.map(cellLen))).toBe(25);
  });

  it("treats a NaN declared width as zero rather than poisoning the budget", () => {
    // NaN fails every comparison, so `budget -= NaN` does not merely mis-size
    // this column — it poisons every share of the budget handed out after it.
    const t = new Table({ box: ASCII, showHeader: false });
    t.addColumn(undefined, { width: NaN });
    t.addColumn();
    t.addRow("hidden", "shown");
    expect(collectLines(t, { maxWidth: 20 })).toContain("|  | shown |");
  });

  it("reads a NaN minWidth as zero cells, which bounds nothing", () => {
    const t = new Table({ box: ASCII });
    t.addColumn("Name", { minWidth: NaN });
    t.addRow("val");
    expect(collectLines(t, { maxWidth: 50 })).toEqual([
      "+------+",
      "| Name |",
      "|------|",
      "| val  |",
      "+------+",
    ]);
  });

  it("reads a NaN maxWidth as zero cells, as it reads a NaN width", () => {
    const build = (maxWidth: number): Table => {
      const t = new Table({ box: ASCII });
      t.addColumn("Name", { maxWidth });
      t.addColumn("B");
      t.addRow("val", "shown");
      return t;
    };
    const zero = collectLines(build(0), { maxWidth: 50 });
    expect(zero).toContain("|  | shown |");
    expect(collectLines(build(NaN), { maxWidth: 50 })).toEqual(zero);
  });

  it("measures a NaN table minWidth as no floor", () => {
    const build = (minWidth: number | undefined): Table => {
      const t = new Table({ box: ASCII, minWidth });
      t.addColumn("Name");
      t.addRow("val");
      return t;
    };
    expect(build(NaN).measure({ maxWidth: 50 })).toEqual(
      build(undefined).measure({ maxWidth: 50 }),
    );
  });

  it("renders a NaN width as a zero width rather than an unbounded frame", () => {
    const build = (): Table => {
      const t = new Table({ box: ASCII, showHeader: false });
      t.addColumn();
      t.addColumn();
      t.addRow("a", "b");
      return t;
    };
    // Comparing against width 0 rather than asserting no line is too wide:
    // every line is narrower than NaN, so a width check alone passes on any
    // output at all.
    expect(collectLines(build(), { maxWidth: NaN })).toEqual(
      collectLines(build(), { maxWidth: 0 }),
    );
  });

  it("keeps the measurement range upright when the declared width exceeds the offer", () => {
    // `Measurement.get` clamps only the maximum, so a floor laid out against
    // the declared width lands above its own ceiling.
    const t = new Table({ width: 1000, box: ASCII, showHeader: false });
    t.addColumn();
    t.addColumn();
    t.addColumn();
    t.addRow("a", "b", "c");
    const m = t.measure({ maxWidth: 5 });
    expect(m.minimum).toBeLessThanOrEqual(m.maximum);
    expect(m.maximum).toBeLessThanOrEqual(5);
  });

  it("keeps a NaN padding side from poisoning the budget", () => {
    // `normalizePadding` floors it, so `layoutTable` trusts its argument: a
    // NaN `per` would subtract NaN from the shared budget and switch off every
    // bounds check after it.
    const build = (padding: number): Table => {
      const t = new Table({ box: ASCII, showHeader: false, padding });
      t.addColumn();
      t.addColumn();
      t.addRow("aa", "shown");
      return t;
    };
    expect(collectLines(build(NaN), { maxWidth: 20 })).toEqual(
      collectLines(build(0), { maxWidth: 20 }),
    );
  });

  it("keeps an infinite column bound from skewing the columns beside it", () => {
    // `Infinity` is a legal outer width and not a legal demand: it reaches
    // `distribute` as `Infinity / Infinity`, which is NaN, and the NaN spreads
    // to every other elastic column.
    const t = new Table({ box: ASCII, showHeader: false });
    t.addColumn(undefined, { minWidth: Infinity });
    t.addColumn();
    t.addRow("aa", "shown");
    const lines = collectLines(t, { maxWidth: 20 });
    expect(new Set(lines.map(cellLen))).toEqual(new Set([20]));
  });

  // `flexible` is the one definition of an elastic column. A column it calls
  // inflexible sizes to its content even beside a ratio column; the ratio
  // columns share only what is left. A `ratio: 0` column was once weighed at
  // zero instead, and collapsed to a single `…` while its one-cell neighbour
  // stretched to 42.
  it.each([0, -1, NaN, undefined])(
    "sizes a column with ratio %s to its content beside a ratio column",
    (ratio) => {
      const t = new Table({ box: ASCII });
      t.addColumn("AAAAAAAAAA", { ratio });
      t.addColumn("B", { ratio: 1 });
      t.addRow("1", "2");
      expect(collectLines(t, { maxWidth: 50 })).toEqual([
        "+------------------------------------------------+",
        "| AAAAAAAAAA | B                                 |",
        "|------------+-----------------------------------|",
        "| 1          | 2                                 |",
        "+------------------------------------------------+",
      ]);
    },
  );

  // A ratio is a proportion of the leftover, so scaling every ratio by one
  // factor changes nothing. Weighed against a content column's width in one
  // pool, `ratio: 100` cut a 40-cell neighbour to 16 in a 60-cell table.
  it("lays a content column out the same whatever scale the ratios use", () => {
    const build = (ratio: number): Table => {
      const t = new Table({ box: ASCII, showHeader: false });
      t.addColumn();
      t.addColumn(undefined, { ratio });
      t.addRow("0123456789".repeat(4), "R");
      return t;
    };
    const lines = collectLines(build(100), { maxWidth: 60 });
    expect(lines).toEqual(collectLines(build(1), { maxWidth: 60 }));
    expect(lines[1]).toContain("0123456789".repeat(4));
  });

  // A ratio column's share comes out of the leftover, but its `minWidth` is a
  // floor it bids for exactly as a content column bids for one: with nothing
  // left over it was drawn at a single seat, `he…`, under a declared ten.
  it("bids for a ratio column's minWidth as a content column bids for its own", () => {
    const build = (ratio: number | undefined): Table => {
      const t = new Table({ box: ASCII, showHeader: false });
      t.addColumn();
      t.addColumn(undefined, { ratio, minWidth: 10 });
      t.addRow("x".repeat(30), "hi");
      return t;
    };
    const lines = collectLines(build(1), { maxWidth: 40 });
    expect(lines).toEqual(collectLines(build(undefined), { maxWidth: 40 }));
    expect(lines[1]!.split("|")[2]!.length).toBeGreaterThan(3);
  });

  // Floored to a whole cell, `ratio: 0.5` weighed nothing and collapsed to `…`,
  // and `ratio: 1.5` against `1` split evenly.
  it.each([
    [0.5, 1, 1, 2],
    [1.5, 1, 3, 2],
  ])("splits ratios %s : %s as %s : %s", (a, b, scaledA, scaledB) => {
    const build = (left: number, right: number): Table => {
      const t = new Table({ box: ASCII, showHeader: false });
      t.addColumn(undefined, { ratio: left });
      t.addColumn(undefined, { ratio: right });
      t.addRow("a", "b");
      return t;
    };
    expect(collectLines(build(a, b), { maxWidth: 57 })).toEqual(
      collectLines(build(scaledA, scaledB), { maxWidth: 57 }),
    );
  });

  it("keeps an infinite ratio from skewing the columns beside it", () => {
    const t = new Table({ box: ASCII, showHeader: false });
    t.addColumn(undefined, { ratio: Infinity });
    t.addColumn(undefined, { ratio: 1 });
    t.addRow("a", "b");
    const lines = collectLines(t, { maxWidth: 20 });
    expect(new Set(lines.map(cellLen))).toEqual(new Set([20]));
  });

  // Shares compared in floating point came out 0.4285714285714284 against
  // …288 for one exact 6/14, so a spare cell could move between two tables
  // differing only in the scale of their ratios.
  it.each([
    [1, 3, 10],
    [0.5, 1.5, 5],
    [0.1, 0.3, 1],
  ])("splits the same at any scale of its ratios, %s : %s : %s", (...ratios) => {
    const t = Table.grid({ padding: 0 });
    for (const ratio of ratios) t.addColumn(undefined, { ratio });
    t.addRow("a", "b", "c");
    // Python Rich 9d8f9a3: ratio_distribute(19, [1, 3, 10], [1, 1, 1]) == [2, 4, 13].
    expect(collectLines(t, { maxWidth: 19 })).toEqual([
      "a" + " ".repeat(1) + "b" + " ".repeat(3) + "c" + " ".repeat(12),
    ]);
  });

  it("pads a fractional side as its floor, so the frame still closes", () => {
    // A fractional pad reaches `" ".repeat`, which truncates, while the box
    // rows are measured arithmetically: the content row came out 11 cells
    // under a 13-cell border.
    const build = (padding: number): Table => {
      const t = new Table({ box: ASCII, showHeader: false, padding });
      t.addColumn();
      t.addColumn();
      t.addRow("ab", "cd");
      return t;
    };
    expect(collectLines(build(1.5), { maxWidth: 20 })).toEqual(
      collectLines(build(1), { maxWidth: 20 }),
    );
  });

  it("buys no more cells for a fractional width than for its floor", () => {
    // A fractional budget survives into `distribute`'s largest-remainder pass,
    // which grants a whole cell against a fractional residue — so a request of
    // 10.5 bought 11.
    const build = (): Table => {
      const t = new Table({ box: ASCII, showHeader: false });
      t.addColumn();
      t.addRow("abcdefgh");
      return t;
    };
    for (const width of [3.5, 7.25, 9.5, 10.5, 20.5]) {
      expect(collectLines(build(), { maxWidth: width }), `width ${width}`).toEqual(
        collectLines(build(), { maxWidth: Math.floor(width) }),
      );
    }
  });
});

// `Table.measure` was the one `measure` in the library that did not begin at
// `withCellWidth`, taking `rawOptions.maxWidth` straight into `_outerWidth` and
// `layoutTable`. It reported sane numbers anyway, because `layoutTable` floors
// the width again internally — a protection belonging to a different function's
// contract, one call deep, and invisible to a reader auditing this one.
//
// [LAW:behavior-not-structure] So this asserts the contract rather than which
// call enforces it: whatever a caller hands `measure`, the range that comes back
// is a pair of cell counts, and it equals the range for the width that number
// floors to. It survives either enforcement point moving, and fails if both go.
describe("Table measures against a parsed width", () => {
  function populated(): Table {
    const t = new Table({ box: ASCII });
    t.addColumn("Name");
    t.addRow("Widget");
    return t;
  }

  it.each([
    ["NaN", NaN, 0],
    ["-5", -5, 0],
    ["7.5", 7.5, 7],
  ])("measures a maxWidth of %s as the width it floors to", (_n, given, floored) => {
    expect(populated().measure({ maxWidth: given })).toEqual(
      populated().measure({ maxWidth: floored }),
    );
  });

  it("never reports a fractional or negative range", () => {
    for (const maxWidth of [NaN, -5, 7.5, 0.5, 20]) {
      const m = populated().measure({ maxWidth });
      expect(Number.isInteger(m.minimum)).toBe(true);
      expect(Number.isInteger(m.maximum)).toBe(true);
      expect(m.minimum).toBeGreaterThanOrEqual(0);
      expect(m.maximum).toBeGreaterThanOrEqual(m.minimum);
    }
  });
});

describe("Table markup", () => {
  // The five positions a caller's string reaches the terminal through. Each
  // built its own `RichText` straight from the constructor, which does not
  // parse markup, so each shipped `[red]…[/red]` to the terminal verbatim.
  // They are one rule with five call sites, so they are one assertion driven
  // by five values rather than five copies of it.
  function markupTable(): Table {
    const t = new Table({
      title: "[red]Title[/red]",
      caption: "[red]Caption[/red]",
      showFooter: true,
    });
    t.addColumn("[red]Head[/red]", { footer: "[red]Foot[/red]" });
    t.addRow("[red]Cell[/red]");
    return t;
  }

  it.each(["Title", "Caption", "Head", "Foot", "Cell"])(
    "renders %s's markup as style rather than literal tag text",
    (word) => {
      const segs = [...markupTable().render({ maxWidth: 40 })];
      const plain = segs.map((s) => s.text).join("");

      // Both halves are load-bearing: consuming the tags without applying the
      // style would satisfy the first assertion alone.
      expect(plain).toContain(word);
      expect(plain).not.toContain("[red]");
      expect(segs.find((s) => s.text === word)?.style?.color?.name).toBe("red");
    },
  );

  it("renders docs/tables.md's flagship row styled, tags consumed", () => {
    const t = new Table();
    t.addColumn("Movie");
    t.addRow("[red]Solo[/red]: A Star Wars Story");
    const segs = [...t.render({ maxWidth: 40 })];
    const plain = segs.map((s) => s.text).join("");

    expect(plain).toContain("Solo: A Star Wars Story");
    expect(plain).not.toContain("[red]");
    expect(segs.find((s) => s.text === "Solo")?.style?.color?.name).toBe("red");
  });

  it("renders docs/live.md's basic-usage row styled, tags consumed", () => {
    // The other page whose snippet is a behavioural claim about cell markup.
    // It puts the markup in the second cell of the row, and it was reduced to
    // a plain "done" while `addRow` shipped tags verbatim — so it pins the
    // form the page is written in rather than the form the bug forced on it.
    const t = new Table();
    t.addColumn("Job");
    t.addColumn("Status");
    t.addRow("build", "[green]done[/green]");
    const segs = [...t.render({ maxWidth: 40 })];
    const plain = segs.map((s) => s.text).join("");

    expect(plain).toContain("done");
    expect(plain).not.toContain("[green]");
    expect(segs.find((s) => s.text === "done")?.style?.color?.name).toBe("green");
  });

  it("sizes a column to the text markup leaves behind, not to the tags", () => {
    // The measure path is the other consumer of a cell's text. Measuring the
    // raw value sized this column to `[red]Solo[/red]` — fifteen cells for
    // four cells of text — and the table still rendered, just far too wide.
    const t = new Table();
    t.addColumn("H");
    t.addRow("[red]Solo[/red]");
    expect(collectLines(t, { maxWidth: 60 })).toEqual([
      "\u250f\u2501\u2501\u2501\u2501\u2501\u2501\u2513",
      "\u2503 H    \u2503",
      "\u2521\u2501\u2501\u2501\u2501\u2501\u2501\u2529",
      "\u2502 Solo \u2502",
      "\u2514\u2500\u2500\u2500\u2500\u2500\u2500\u2518",
    ]);
  });

  it("renders every line of a title, not just the first", () => {
    // Frame copied from the reference, which renders both lines centered.
    // Taking `splitLines(...)[0]` dropped the rest with no truncation mark.
    const t = new Table({ title: "Line one\nLine two" });
    t.addColumn("HeaderIsWide");
    t.addRow("x");
    expect(collectLines(t, { maxWidth: 40 }).slice(0, 2)).toEqual([
      "    Line one    ",
      "    Line two    ",
    ]);
  });

  // The reference emits no line for empty content in either position, and
  // `title`/`caption` each document two input shapes. The rule is one rule, so
  // it is one assertion driven by four values \u2014 a `RichText` arriving with its
  // default `end` of "\n" drew a blank line where a string drew none. The whole
  // frame is compared rather than its first line: a stray caption line lands at
  // the bottom, where reading `[0]` alone could never have found it.
  it.each([
    ["a string title", { title: "" }],
    ["a RichText title", { title: new RichText("") }],
    ["a string caption", { caption: "" }],
    ["a RichText caption", { caption: new RichText("") }],
  ])("gives %s with no content no line at all", (_, options) => {
    const t = new Table(options);
    t.addColumn("H");
    t.addRow("x");
    expect(collectLines(t, { maxWidth: 30 })).toEqual([
      "\u250f\u2501\u2501\u2501\u2513",
      "\u2503 H \u2503",
      "\u2521\u2501\u2501\u2501\u2529",
      "\u2502 x \u2502",
      "\u2514\u2500\u2500\u2500\u2518",
    ]);
  });

  // Rich asks `if self.title` of the title as given, so markup that styles
  // nothing is a title — a blank row — though it reads as empty text.
  it("draws a blank row for a title or caption of markup that styles nothing", () => {
    const titled = new Table({ title: "[b][/b]" });
    titled.addColumn("A");
    titled.addRow("x");
    expect(collectLines(titled, { maxWidth: 20 })).toEqual(["     ", "┏━━━┓", "┃ A ┃", "┡━━━┩", "│ x │", "└───┘"]);
    const captioned = new Table({ caption: "[b][/b]" });
    captioned.addColumn("A");
    captioned.addRow("x");
    expect(collectLines(captioned, { maxWidth: 20 })).toEqual(["┏━━━┓", "┃ A ┃", "┡━━━┩", "│ x │", "└───┘", "     "]);
  });

  it("sizes a column holding a renderable cell to something it can hold", () => {
    // `String(panel)` is `[object Object]`, which the tag pattern swallows
    // whole — markup-parsing a non-string cell measured this column as zero.
    const t = new Table();
    t.addColumn("H");
    t.addRow(new Panel(new RichText("hello")));
    const lines = collectLines(t, { maxWidth: 40 });
    expect(lines.some((l) => l.includes("hello"))).toBe(true);
    expect(lines.every((l) => cellLen(l) > 1)).toBe(true);
  });

  it("leaves brackets that are not tags alone", () => {
    // Matches the reference: `TAG_RE` needs `[a-zA-Z#]` after the bracket, so
    // indices and array literals in data survive as themselves.
    const t = new Table();
    t.addColumn("H");
    t.addRow("array[0] and [1, 2, 3]");
    const plain = [...t.render({ maxWidth: 40 })].map((s) => s.text).join("");
    expect(plain).toContain("array[0] and [1, 2, 3]");
  });

  // The same five positions and the same argument as above: one rule, one
  // assertion, five values. A string is read when it is drawn, under the
  // options it is drawn with, so Rich's `MarkupError` comes from the render, as
  // Rich's does — and a render with markup off draws the tag as text.
  const malformed: Array<[string, () => Table]> = [
    ["a title", () => new Table({ title: "[/bad]" }).addColumn("Header")],
    ["a caption", () => new Table({ caption: "[/bad]" }).addColumn("Header")],
    ["a header", () => new Table().addColumn("[/bad]")],
    ["a footer", () => new Table({ showFooter: true }).addColumn("H", { footer: "[/bad]" })],
    ["a cell", () => new Table().addColumn("H").addRow("[/bad]")],
  ];

  it.each(malformed)("raises %s's malformed markup from the render that draws it", (_, build) => {
    const t = build();
    expect(() => [...t.render({ maxWidth: 40 })]).toThrow(MarkupError);
  });

  it.each(malformed)("draws %s's malformed markup as text when markup is off", (_, build) => {
    const plain = [...build().render({ maxWidth: 40, markup: false })].map((s) => s.text).join("");
    expect(plain).toContain("[/bad]");
  });

  it("adds no column when a later cell in the same row throws", () => {
    // `addRow` is all-or-nothing: a caller that catches the error and retries
    // with valid data must not find a phantom column from the failed attempt.
    const t = new Table();
    t.addColumn("H");
    const unprintable = { toString(): string { throw new Error("unprintable"); } };
    expect(() => t.addRow("ok", unprintable)).toThrow("unprintable");
    expect(t.columns.length).toBe(1);
  });
});

describe("Table cells wrap before the overflow method sees them", () => {
  // Both arms are the same column, the same width and the same overflow
  // method — `ellipsis`, which is what a column defaults to here and in the
  // reference. Only the cell text differs, which is the point: the method is
  // not what decides whether a wide cell is cut, so a default-value fix could
  // not have produced either of these. Wrapping runs first and the method
  // answers only what wrapping could not help.
  function cell(text: string): string[] {
    const table = new Table();
    table.addColumn("H", { width: 10 });
    table.addRow(text);
    return collectLines(table, { maxWidth: 30 });
  }

  it("grows the row for a cell that word-wraps", () => {
    expect(cell("aaaa bbbb cccc dddd")).toEqual([
      "┏━━━━━━━━━━━━┓",
      "┃ H          ┃",
      "┡━━━━━━━━━━━━┩",
      "│ aaaa bbbb  │",
      "│ cccc dddd  │",
      "└────────────┘",
    ]);
  });

  it("still ellipsizes a word no break can help", () => {
    expect(cell("aaaaaaaaaaaaaaaaaaaa")).toEqual([
      "┏━━━━━━━━━━━━┓",
      "┃ H          ┃",
      "┡━━━━━━━━━━━━┩",
      "│ aaaaaaaaa… │",
      "└────────────┘",
    ]);
  });

  // rich-embed-1r2m: a cell keeps its own `end`, so a trailing newline draws
  // the blank row it makes. Python Rich 9d8f9a3 prints this frame at width 40
  // for a `Text` and a string alike.
  // rich-embed-1r2m review: a title and caption are yielded as the text emits
  // them, so an `end` that is not a newline runs on into the next line rather
  // than widening the title's own row. Python Rich 9d8f9a3 prints these bytes
  // at width 30.
  it.each([
    ["!!", "    T     !!┏━━━━━━━━┓\n┃ abcdef ┃\n┡━━━━━━━━┩\n└────────┘\n    C     !!"],
    ["", "    T     ┏━━━━━━━━┓\n┃ abcdef ┃\n┡━━━━━━━━┩\n└────────┘\n    C     "],
    ["\n\n", "    T     \n\n┏━━━━━━━━┓\n┃ abcdef ┃\n┡━━━━━━━━┩\n└────────┘\n    C     \n\n"],
  ])("draws a title and caption with end %j as Rich does", (end, expected) => {
    const table = new Table({ title: new RichText("T", { end }), caption: new RichText("C", { end }) });
    table.addColumn("abcdef");
    expect([...table.render({ maxWidth: 30 })].map((s) => s.text).join("")).toBe(expected);
  });

  // The title style fills the row its justify pads: Python Rich 9d8f9a3 draws
  // `Table(title="T", title_style="on red")` over a "header" column as one
  // "on red" run of ten cells.
  it("draws a title's justify padding in the title style, as Rich does", () => {
    const table = new Table({ title: "T", titleStyle: "on red" });
    table.addColumn("header");
    const titleRow = Segment.splitLines(table.render({ maxWidth: 30 }))[0]!;
    expect(titleRow.map((s) => s.text).join("")).toBe("    T     ");
    expect(titleRow.every((s) => String(s.style) === "on red")).toBe(true);
  });

  it.each([new RichText("foo\n"), "foo\n"])("draws the blank row a cell's trailing newline makes, as Rich does", (cell) => {
    const table = new Table();
    table.addColumn("a");
    table.addColumn("b");
    table.addRow(cell, "bar");
    expect(collectLines(table, { maxWidth: 40 })).toEqual([
      "┏━━━━━┳━━━━━┓",
      "┃ a   ┃ b   ┃",
      "┡━━━━━╇━━━━━┩",
      "│ foo │ bar │",
      "│     │     │",
      "└─────┴─────┘",
    ]);
  });

  // rich-table-3u2: every column is paid its minimum — its longest word, or its
  // whole line under `noWrap` — before any is paid past it.
  const pair = (left: [string, boolean], right: [string, boolean]): Table => {
    const g = Table.grid({ padding: [0, 1, 0, 0] });
    g.addColumn("", { noWrap: left[1] });
    g.addColumn("", { noWrap: right[1] });
    g.addRow(left[0], right[0]);
    return g;
  };
  const trimmed = (r: Renderable, maxWidth: number): string[] =>
    collectLines(r, { maxWidth }).map((line) => line.trimEnd());

  it("keeps a figure whole while a neighbour still has a wrap to give", () => {
    // Deliberately not Rich, which cuts the figure to `$1,332,539,…` here.
    expect(trimmed(pair(["Star Wars Ep. VIII: The Last Jedi", false], ["$1,332,539,889", false]), 24)).toEqual([
      "Star Wars $1,332,539,889",
      "Ep. VIII:",
      "The Last",
      "Jedi",
    ]);
  });

  it("gives a column that may not wrap its whole line, as Rich does", () => {
    expect(trimmed(pair(["one two three", true], ["alpha beta gamma delta", false]), 24)).toEqual([
      "one two three alpha beta",
      "              gamma",
      "              delta",
    ]);
  });

  // rich-table-frxv: Python Rich 9d8f9a3,
  // `Table.grid(Column(no_wrap=True), Column(no_wrap=True), padding=(0, 1))` at
  // width 30. No column may wrap, so the excess is taken from each evenly —
  // `ratio_reduce(9, [1, 1], [9, 30], [9, 30])` — rather than in proportion
  // to their widths, which cut `download` to `downlo…`.
  it("cuts columns that may not wrap evenly when they do not fit, as Rich does", () => {
    const g = Table.grid({ padding: [0, 1] });
    g.addColumn("", { noWrap: true });
    g.addColumn("", { noWrap: true });
    g.addRow("download", "x".repeat(40));
    expect(collectLines(g, { maxWidth: 30 })).toEqual(["dow… xxxxxxxxxxxxxxxxxxxxxxxx…"]);
  });

  // Python Rich 9d8f9a3, the same grid with three wrapping one-word columns at
  // width 20: the widest narrows to the next, then the two narrow together.
  it("narrows the widest column that may wrap down to the next, then both alike", () => {
    const g = Table.grid({ padding: [0, 1] });
    g.addColumn("");
    g.addColumn("");
    g.addColumn("");
    g.addRow("a".repeat(12), "b".repeat(8), "c".repeat(4));
    expect(collectLines(g, { maxWidth: 20 })).toEqual(["aaaaaa… bbbbbb… cccc"]);
  });

  // One even cut, `ratio_reduce(4, [1, 1, 1], [3, 1, 1], [3, 1, 1])`, leaves
  // `[2, 0, 0]` where the grid has one cell past its three seats; Rich keeps
  // what one cut leaves and draws past its width. The cut repeats until it fits.
  it("repeats the even cut until the columns fit", () => {
    const g = Table.grid({ padding: 0 });
    g.addColumn("", { noWrap: true });
    g.addColumn("", { noWrap: true });
    g.addColumn("", { noWrap: true });
    g.addRow("xxxx", "yy", "zz");
    // Python Rich 15's row: each column measured no wider than the table, then cut evenly.
    expect(collectLines(g, { maxWidth: 4 })).toEqual(["xx……"]);
  });

  it("reports its column minimums to a parent that squeezes it", () => {
    const inner = pair(["Star Wars Ep. VIII: The Last Jedi", false], ["$1,332,539,889", false]);
    // The reference's measure: the sum of each column's longest word and padding.
    expect(inner.measure({ maxWidth: 40 }).minimum).toBe(20);
    const outer = Table.grid();
    outer.addColumn("");
    outer.addColumn("");
    outer.addRow(inner, "some long text here to wrap around nicely");
    expect(trimmed(outer, 40)[0]).toContain("$1,332,539,889");
  });
});

// --- Table and column styles ---

// Every expected literal here is what Python Rich 9d8f9a3 prints for the same
// table at width 30, truecolor, verbatim.
describe("Table and Column styles", () => {
  const draw = (t: Table): string => renderToString(t, { width: 30 });

  it("layers the border style over the table's style, and styles nothing else with it", () => {
    const t = new Table({ style: "on blue", borderStyle: "red" });
    t.addColumn("A");
    t.addRow("x");
    expect(draw(t)).toBe(
      "\x1b[31;44m┏━━━┓\x1b[0m\n\x1b[31;44m┃\x1b[0m\x1b[1m \x1b[0m\x1b[1mA\x1b[0m\x1b[1m \x1b[0m\x1b[31;44m┃\x1b[0m\n\x1b[31;44m┡━━━┩\x1b[0m\n\x1b[31;44m│\x1b[0m x \x1b[31;44m│\x1b[0m\n\x1b[31;44m└───┘\x1b[0m\n",
    );
  });

  // rich-table-qj6i: Rich hands a `Text` title or caption over as it is, and
  // only a string reads with the title or caption style as its base.
  const FRAME = "┏━━━━━━━━┓\n┃\x1b[1m \x1b[0m\x1b[1mheader\x1b[0m\x1b[1m \x1b[0m┃\n┡━━━━━━━━┩\n└────────┘\n";
  it.each([
    ["plain RichText", new RichText("T"), new RichText("C"), `    T     \n${FRAME}    C     \n`],
    [
      "styled RichText",
      new RichText("T", { style: "bold" }),
      renderMarkup("[red]C[/] x"),
      `\x1b[1m    T     \x1b[0m\n${FRAME}   \x1b[31mC\x1b[0m x    \n`,
    ],
    ["string", "T", "C", `\x1b[44m    T     \x1b[0m\n${FRAME}\x1b[42m    C     \x1b[0m\n`],
  ])("draws a %s title and caption in the styles Rich does", (_, title, caption, expected) => {
    const t = new Table({ title, titleStyle: "on blue", caption, captionStyle: "on green" });
    t.addColumn("header");
    expect(draw(t)).toBe(expected);
  });

  // rich-table-qj6i.kpp: a `Text`'s own justify outranks an explicit
  // titleJustify and captionJustify in Rich 9d8f9a3, which drew each of these
  // bytes.
  it.each([
    [
      "title",
      { title: new RichText("T", { style: "bold", justify: "left" }), titleJustify: "right" as const },
      "h",
      "\x1b[1mT    \x1b[0m\n┏━━━┓\n┃\x1b[1m \x1b[0m\x1b[1mh\x1b[0m\x1b[1m \x1b[0m┃\n┡━━━┩\n└───┘\n",
    ],
    [
      "caption",
      { caption: new RichText("C", { justify: "right" }), captionJustify: "left" as const },
      "header",
      `${FRAME}         C\n`,
    ],
  ])("justifies a RichText %s by its own justify, as Rich does", (_, options, header, expected) => {
    const t = new Table(options);
    t.addColumn(header);
    expect(draw(t)).toBe(expected);
  });

  // Rich pads inside the text and cuts at span edges: a pad joins the run
  // beside it only when no span covers that run, whatever its style draws as.
  it.each([
    ["[red]T[/] x", "left", "\x1b[31;44mT\x1b[0m\x1b[44m x       \x1b[0m"],
    ["[on blue]T[/] x", "left", "\x1b[44mT\x1b[0m\x1b[44m x       \x1b[0m"],
    ["x [on blue]T[/]", "right", "\x1b[44m       x \x1b[0m\x1b[44mT\x1b[0m"],
    ["[on blue]T[/] x", "center", "\x1b[44m   \x1b[0m\x1b[44mT\x1b[0m\x1b[44m x    \x1b[0m"],
    [new RichText("ab", { style: "red" }).stylize("red"), "left", "\x1b[31mab\x1b[0m\x1b[31m        \x1b[0m"],
    [new RichText("ab", { style: "red" }).stylize("red"), "right", "\x1b[31m        \x1b[0m\x1b[31mab\x1b[0m"],
  ] as const)("pads the title %o, justified %s, where Rich does", (title, titleJustify, expected) => {
    const t = new Table({ title, titleStyle: "on blue", titleJustify });
    t.addColumn("header");
    expect(draw(t).split("\n")[0]).toBe(expected);
  });

  it("draws a table's style on its frame when it names no border style", () => {
    const t = new Table({ style: "on blue" });
    t.addColumn("A");
    t.addRow("x");
    expect(draw(t)).toBe(
      "\x1b[44m┏━━━┓\x1b[0m\n\x1b[44m┃\x1b[0m\x1b[1m \x1b[0m\x1b[1mA\x1b[0m\x1b[1m \x1b[0m\x1b[44m┃\x1b[0m\n\x1b[44m┡━━━┩\x1b[0m\n\x1b[44m│\x1b[0m x \x1b[44m│\x1b[0m\n\x1b[44m└───┘\x1b[0m\n",
    );
  });

  it("styles a column's header, cells and footer with its own styles over the table's", () => {
    const t = new Table({ showFooter: true });
    t.addColumn("A", { style: "on green", headerStyle: "italic", footerStyle: "underline", footer: "f" });
    t.addColumn("B");
    t.addRow("x", "y");
    expect(draw(t)).toBe(
      "┏━━━┳━━━┓\n┃\x1b[1;3m \x1b[0m\x1b[1;3mA\x1b[0m\x1b[1;3m \x1b[0m┃\x1b[1m \x1b[0m\x1b[1mB\x1b[0m\x1b[1m \x1b[0m┃\n┡━━━╇━━━┩\n│\x1b[42m \x1b[0m\x1b[42mx\x1b[0m\x1b[42m \x1b[0m│ y │\n├───┼───┤\n│\x1b[1;4m \x1b[0m\x1b[1;4mf\x1b[0m\x1b[1;4m \x1b[0m│\x1b[1m \x1b[0m\x1b[1m \x1b[0m\x1b[1m \x1b[0m│\n└───┴───┘\n",
    );
  });

  it("layers a row style over the column's cell style, padding included", () => {
    const t = new Table({ rowStyles: ["on red"] });
    t.addColumn("A", { style: "bold" });
    t.addRow("x");
    expect(draw(t)).toBe(
      "┏━━━┓\n┃\x1b[1m \x1b[0m\x1b[1mA\x1b[0m\x1b[1m \x1b[0m┃\n┡━━━┩\n│\x1b[1;41m \x1b[0m\x1b[1;41mx\x1b[0m\x1b[1;41m \x1b[0m│\n└───┘\n",
    );
  });

  it("fills the lines a short cell runs out of with its column's style", () => {
    const t = new Table();
    t.addColumn("A", { style: "on green" });
    t.addColumn("B", { width: 1 });
    t.addRow("x", "y z");
    expect(draw(t)).toBe(
      "┏━━━┳━━━┓\n┃\x1b[1m \x1b[0m\x1b[1mA\x1b[0m\x1b[1m \x1b[0m┃\x1b[1m \x1b[0m\x1b[1mB\x1b[0m\x1b[1m \x1b[0m┃\n┡━━━╇━━━┩\n│\x1b[42m \x1b[0m\x1b[42mx\x1b[0m\x1b[42m \x1b[0m│ y │\n│\x1b[42m   \x1b[0m│ z │\n└───┴───┘\n",
    );
  });

  it("keeps a cell's own markup over the styles it sits on", () => {
    const t = new Table({ headerStyle: "red", rowStyles: ["italic", ""] });
    t.addColumn("A", { style: "bold", headerStyle: "on white" });
    t.addRow("[red]x[/]");
    t.addRow("y");
    expect(draw(t)).toBe(
      "┏━━━┓\n┃\x1b[31;47m \x1b[0m\x1b[31;47mA\x1b[0m\x1b[31;47m \x1b[0m┃\n┡━━━┩\n│\x1b[1;3m \x1b[0m\x1b[1;3;31mx\x1b[0m\x1b[1;3m \x1b[0m│\n│\x1b[1m \x1b[0m\x1b[1my\x1b[0m\x1b[1m \x1b[0m│\n└───┘\n",
    );
  });

  it("draws the same table without a box", () => {
    const t = new Table({ box: null, style: "on blue" });
    t.addColumn("A", { style: "on green" });
    t.addRow("x");
    expect(draw(t)).toBe(
      "\x1b[1m \x1b[0m\x1b[1mA\x1b[0m\x1b[1m \x1b[0m\n\x1b[42m \x1b[0m\x1b[42mx\x1b[0m\x1b[42m \x1b[0m\n",
    );
  });

  it("runs a row's background under a divider drawn in blanks", () => {
    const t = new Table({ box: SIMPLE, rowStyles: ["on red"] });
    t.addColumn("A");
    t.addColumn("B");
    t.addRow("x", "y");
    expect(draw(t)).toBe(
      "         \n \x1b[1m \x1b[0m\x1b[1mA\x1b[0m\x1b[1m \x1b[0m \x1b[1m \x1b[0m\x1b[1mB\x1b[0m\x1b[1m \x1b[0m \n ─────── \n \x1b[41m \x1b[0m\x1b[41mx\x1b[0m\x1b[41m \x1b[0m\x1b[41m \x1b[0m\x1b[41m \x1b[0m\x1b[41my\x1b[0m\x1b[41m \x1b[0m \n         \n",
    );
  });

  it("sits a short header on the row's floor, its style filling the lines above", () => {
    const t = new Table({ headerStyle: "on white" });
    t.addColumn("A");
    t.addColumn("p q", { width: 1 });
    t.addRow("x", "y");
    expect(draw(t)).toBe(
      "┏━━━┳━━━┓\n┃\x1b[47m   \x1b[0m┃\x1b[47m \x1b[0m\x1b[47mp\x1b[0m\x1b[47m \x1b[0m┃\n┃\x1b[47m \x1b[0m\x1b[47mA\x1b[0m\x1b[47m \x1b[0m┃\x1b[47m \x1b[0m\x1b[47mq\x1b[0m\x1b[47m \x1b[0m┃\n┡━━━╇━━━┩\n│ x │ y │\n└───┴───┘\n",
    );
  });
});

// Every expected value in this block is what Python Rich 9d8f9a3 prints for the
// same call, `Console(width=…).render_lines(…, pad=False)`.
describe("Table sizes and pads cells as Rich does", () => {
  const lines = (r: Renderable, maxWidth: number): string[] => collectLines(r, { maxWidth });
  const grid = (options: TableOptions, ...cells: unknown[]): Table => {
    const g = Table.grid(options);
    g.addRow(...cells);
    return g;
  };

  it("draws an empty column one cell wide, and weighs it one cell when expanding (rich-table-r9aq)", () => {
    expect(lines(grid({ padding: 0 }, "a", "", "b"), 10)).toEqual(["a b"]);
    expect(lines(grid({ padding: 0, expand: true }, "", "aa"), 20)).toEqual(["       aa           "]);
    expect(lines(grid({ padding: 0, expand: true }, "", ""), 10)).toEqual(["          "]);
  });

  it("gives an empty column's cell back when the table is squeezed", () => {
    // Rich re-measures a collapsed table's columns with `maximum or 0`: the
    // empty column competes for its cell and then draws nothing, so the table
    // ends narrower than the offer.
    expect(lines(grid({ padding: [0, 1, 0, 0] }, "aaaa", ""), 5)).toEqual(["aa… "]);
    expect(lines(grid({ padding: 0 }, "a", "", "b"), 2)).toEqual(["a"]);
  });

  it("sizes a multi-line cell by its widest line (rich-table-pyrl)", () => {
    const t = new Table();
    t.addColumn("A");
    t.addRow("Opening position\nwhite to move");
    expect(lines(t, 40)).toEqual([
      "┏━━━━━━━━━━━━━━━━━━┓",
      "┃ A                ┃",
      "┡━━━━━━━━━━━━━━━━━━┩",
      "│ Opening position │",
      "│ white to move    │",
      "└──────────────────┘",
    ]);
  });

  it("sizes a cell that draws itself by its own measurement (rich-table-ca0)", () => {
    expect(lines(grid({ padding: 0 }, new Panel("x", { expand: false }), "b"), 20)).toEqual([
      "╭───╮b",
      "│ x │ ",
      "╰───╯ ",
    ]);
    const board: Renderable & { measure: () => { minimum: number; maximum: number } } = {
      *render() {
        yield new Segment("#".repeat(16));
      },
      measure: () => ({ minimum: 16, maximum: 16 }),
    };
    expect(lines(grid({ padding: 0 }, board, "b"), 40)).toEqual(["#".repeat(16) + "b"]);
  });

  it("sizes a Group cell by its widest member, and renders it at an unbounded width", () => {
    const g = grid({ padding: 0 }, new Group(new RichText("ab"), new RichText("longer")), "x");
    expect(lines(g, 40)).toEqual(["ab    x", "longer "]);
    expect(lines(g, Infinity)).toEqual(["ab    x", "longer "]);
  });

  it("draws the padding above and below every cell", () => {
    const t = new Table({ padding: 1 });
    t.addColumn("H");
    t.addRow("a");
    t.addRow("b");
    expect(lines(t, 20)).toEqual([
      "┏━━━┓", "┃   ┃", "┃ H ┃", "┃   ┃", "┡━━━┩",
      "│   │", "│ a │", "│   │", "│   │", "│ b │", "│   │", "└───┘",
    ]);
  });

  it("draws a row's stripe across its padding above and below, padEdge dropping the outer rows' (rich-table-7m57)", () => {
    const ansi = (t: Table): string => renderToString(t, { width: 20 });
    const B = (s: string): string => `\x1b[44m${s}\x1b[0m`;
    const R = (s: string): string => `\x1b[41m${s}\x1b[0m`;
    const H = (s: string): string => `\x1b[1m${s}\x1b[0m`;

    const one = new Table({ padding: [1, 1], rowStyles: ["on blue"], showHeader: false });
    one.addColumn();
    one.addRow("a");
    expect(ansi(one)).toBe(`┌───┐\n│${B("   ")}│\n│${B(" ")}${B("a")}${B(" ")}│\n│${B("   ")}│\n└───┘\n`);

    const collapsed = new Table({ padding: [1, 1], rowStyles: ["on blue", "on red"], collapsePadding: true, showHeader: false });
    collapsed.addColumn();
    collapsed.addRow("a");
    collapsed.addRow("b");
    expect(ansi(collapsed)).toBe(
      `┌───┐\n│${B("   ")}│\n│${B(" ")}${B("a")}${B(" ")}│\n│${R("   ")}│\n│${R(" ")}${R("b")}${R(" ")}│\n│${R("   ")}│\n└───┘\n`,
    );

    const edgeless = new Table({ padding: [2, 1, 1, 1], padEdge: false, rowStyles: ["on blue"] });
    edgeless.addColumn("H");
    edgeless.addColumn("I");
    edgeless.addRow("a", "b");
    edgeless.addRow("c", "d");
    const blank = `│${B("  ")}│${B("  ")}│\n`;
    expect(ansi(edgeless)).toBe(
      `┏━━┳━━┓\n┃${H("H")}${H(" ")}┃${H(" ")}${H("I")}┃\n┃${H("  ")}┃${H("  ")}┃\n┡━━╇━━┩\n` +
        `${blank}${blank}│${B("a")}${B(" ")}│${B(" ")}${B("b")}│\n${blank}` +
        `${blank}${blank}│${B("c")}${B(" ")}│${B(" ")}${B("d")}│\n└──┴──┘\n`,
    );
  });

  it("splits an expanding table's ratio columns as Rich's ratio_distribute does (rich-table-7m57)", () => {
    const flex = (width: number, padding: PaddingDimensions, columns: ColumnOptions[], ...cells: string[]): string[] => {
      const g = Table.grid({ expand: true, padding });
      for (const column of columns) g.addColumn(undefined, column);
      g.addRow(...cells);
      return lines(g, width);
    };
    expect(flex(17, 0, [{ ratio: 2 }, { ratio: 1 }], "a", "b")).toEqual(["a           b    "]);
    expect(flex(30, [0, 1, 0, 0], [{}, { ratio: 1 }, { ratio: 3 }], "fixed", "x", "y")).toEqual([
      "fixed x     y                 ",
    ]);
    expect(flex(23, [0, 1], [{ ratio: 1 }, { ratio: 1 }, { ratio: 1 }], "a", "b", "c")).toEqual(["a       b       c      "]);
    expect(flex(10, 0, [{ ratio: 1 }, { ratio: 1 }], "abcdefgh", "ijklmnop")).toEqual(["abcd…ijkl…"]);

    const boxed = new Table({ expand: true });
    boxed.addColumn("A", { ratio: 1 });
    boxed.addColumn("Bee", { ratio: 2 });
    boxed.addColumn("fixed col");
    boxed.addRow("1", "2", "3");
    expect(lines(boxed, 40)).toEqual([
      "┏━━━━━━━━━┳━━━━━━━━━━━━━━━━┳━━━━━━━━━━━┓",
      "┃ A       ┃ Bee            ┃ fixed col ┃",
      "┡━━━━━━━━━╇━━━━━━━━━━━━━━━━╇━━━━━━━━━━━┩",
      "│ 1       │ 2              │ 3         │",
      "└─────────┴────────────────┴───────────┘",
    ]);
  });

  it("shares out a ratio column with a width, the width its floor, as Rich's flex_minimum reads it", () => {
    const t = new Table({ expand: true });
    t.addColumn("A", { width: 12, ratio: 1 });
    t.addColumn("B", { ratio: 1 });
    t.addRow("a", "b");
    expect(t.columns[0]!.flexible).toBe(true);
    // Python Rich 15.0.0, Console(width=60).
    expect(lines(t, 60)).toEqual([
      "┏" + "━".repeat(29) + "┳" + "━".repeat(28) + "┓",
      "┃ A" + " ".repeat(27) + "┃ B" + " ".repeat(26) + "┃",
      "┡" + "━".repeat(29) + "╇" + "━".repeat(28) + "┩",
      "│ a" + " ".repeat(27) + "│ b" + " ".repeat(26) + "│",
      "└" + "─".repeat(29) + "┴" + "─".repeat(28) + "┘",
    ]);
    // Rich 15.0.0 at width 40, ratio 1 : 3: the share of 10 falls short of the
    // padded floor of 14, so A is drawn 12 wide.
    const floored = new Table({ expand: true });
    floored.addColumn("A", { width: 12, ratio: 1 });
    floored.addColumn("B", { ratio: 3 });
    floored.addRow("a", "b");
    expect(lines(floored, 40)[1]).toBe("┃ A" + " ".repeat(12) + "┃ B" + " ".repeat(21) + "┃");
  });

  it("holds a ratio column to its minWidth in the split, where Rich reads no minWidth there", () => {
    // Rich's flexible minimum is `column.width or 1` and draws this `a` five
    // cells wide: `ratio_distribute(20, [1, 3], [1, 1])`. Here it is
    // `ratio_distribute(20, [1, 3], [12, 1])`.
    const g = Table.grid({ expand: true, padding: 0 });
    g.addColumn(undefined, { ratio: 1, minWidth: 12 });
    g.addColumn(undefined, { ratio: 3 });
    g.addRow("a", "b");
    expect(lines(g, 20)).toEqual(["a           b       "]);
  });

  it("collapsePadding merges a row's bottom padding into the next row's top", () => {
    const t = new Table({ padding: [1, 1], collapsePadding: true, showHeader: false });
    t.addColumn();
    t.addRow("a");
    t.addRow("b");
    expect(lines(t, 20)).toEqual(["┌───┐", "│   │", "│ a │", "│   │", "│ b │", "│   │", "└───┘"]);
  });

  it("collapsePadding merges a cell's left padding into its neighbour's right, and padEdge: false drops the outer sides", () => {
    const t = new Table({ padding: [0, 2, 0, 1], collapsePadding: true, padEdge: false });
    t.addColumn("A");
    t.addColumn("B");
    t.addRow("a", "b");
    expect(lines(t, 20)).toEqual(["┏━━━┳━┓", "┃A  ┃B┃", "┡━━━╇━┩", "│a  │b│", "└───┴─┘"]);
    const bare = new Table({ padding: [0, 1], padEdge: false, box: null });
    bare.addColumn("A");
    bare.addColumn("B");
    bare.addRow("a", "b");
    expect(lines(bare, 20)).toEqual(["A  B", "a  b"]);
  });
});
