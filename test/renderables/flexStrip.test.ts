import { describe, it, expect } from "vitest";
import { FlexStrip, Padding, SEPARATOR_STYLES, Segment, explicitOutputTarget, render, segmentsToString } from "../../src/index.js";
import { drawnBy } from "../../src/core/anchor.js";
import { afterPass } from "../../src/core/protocol.js";
import { arrows } from "../core/arrows.js";
import { END_CAPS, CellSeparator, type JoinCell, type SeamForm } from "../../src/core/strip.js";
import { Style } from "../../src/core/style.js";
import { RichText } from "../../src/core/text.js";
import type { RenderOptions } from "../../src/core/protocol.js";

function cell(text: string, style?: string | Style): RichText {
  return new RichText(text, { style, end: "", overflow: "ignore" });
}

// [LAW:behavior-not-structure] Tests assert what callers observe — packed
// lines, line widths, separator placement at line boundaries — not the packer's
// internals.

const OPTS = (maxWidth: number): RenderOptions => ({ maxWidth });

function renderLines(strip: FlexStrip, opts: RenderOptions): string[] {
  const segs = [...strip.render(opts)];
  const lines: string[] = [];
  let buf = "";
  for (const s of segs) {
    if (s.text === "\n" && !s.style && !s.control) {
      lines.push(buf);
      buf = "";
    } else {
      buf += s.text;
    }
  }
  if (buf.length > 0) lines.push(buf);
  return lines;
}

describe("FlexStrip", () => {
  it("emits nothing for an empty strip", () => {
    const strip = new FlexStrip([]);
    expect([...strip.render(OPTS(40))]).toEqual([]);
  });

  it("packs a single item onto one line", () => {
    const strip = new FlexStrip([cell("hello")]);
    expect(renderLines(strip, OPTS(40))).toEqual(["hello"]);
  });

  it("packs multiple items greedily and wraps when next would overflow", () => {
    // gap=1 → between items: 1 space + 1 space = 2 cells. Items widths: 5,5,5,5,5.
    // First fit on line: a(5) + 2 + b(5) + 2 + c(5) = 19 cells. Next add: 2 + 5 = 26 ≤ 40 → fits all five? 5+2+5+2+5+2+5+2+5 = 29.
    // Use width 18 so only 3 fit: 5+2+5+2+5 = 19 > 18, so 5+2+5 = 12 fits, +2+5 = 19 > 18 → break after 2 items.
    const items = ["aaaaa", "bbbbb", "ccccc", "ddddd", "eeeee"].map(
      (t) => cell(t),
    );
    const strip = new FlexStrip(items, { gap: 1 });
    const lines = renderLines(strip, OPTS(18));
    // Each line ≤ 18 cells.
    for (const ln of lines) {
      expect(ln.replace(/\s/g, " ").length).toBeLessThanOrEqual(18);
    }
    // All items appear in order.
    expect(lines.join("|")).toContain("aaaaa");
    expect(lines.join("|")).toContain("eeeee");
    // Should have wrapped to >1 line.
    expect(lines.length).toBeGreaterThan(1);
  });

  it("wraps with a powerline separator: every line opens with the lead and closes with the tail", () => {
    const items = [
      cell(" main ", "white on blue"),
      cell(" foo ", "white on cyan"),
      cell(" bar ", "white on green"),
      cell(" baz ", "white on magenta"),
    ];
    // powerline: start-cap = lead fg=item.bg no bg; end-cap = tail fg=item.bg no bg;
    // mid = glyph fg=L.bg bg=R.bg. Caps distinct from the arrow so each is seen.
    const strip = new FlexStrip(items, { separator: arrows({ lead: "(", tail: ")" }) });
    // Each item is 6 wide. One item per line is (+6+) = 8; a second adds
    // >+6 = 7 → 15 > 14, so every line holds exactly one item.
    const lines = renderLines(strip, OPTS(14));
    expect(lines.length).toBeGreaterThan(1);
    // The protocol fires both caps at every line boundary, so every wrapped
    // line opens with the lead and closes with the tail.
    for (const ln of lines) {
      expect(ln.startsWith("(")).toBe(true);
      expect(ln.endsWith(")")).toBe(true);
    }
  });

  it("falls back gracefully when an item is wider than the terminal", () => {
    const items = [
      cell("aaaaaaaaaa"),
      cell("bbbbbbbbbb"),
    ];
    const strip = new FlexStrip(items);
    const lines = renderLines(strip, OPTS(5));
    expect(lines).toEqual(["aaaaaaaaaa", "bbbbbbbbbb"]);
  });

  it("right-aligns lines by padding on the left", () => {
    const items = [cell("hi"), cell("yo")];
    const strip = new FlexStrip(items, { align: "right", gap: 1 });
    // width 10, content = "hi  yo" (2+2+2=6), pad 4 spaces left.
    const lines = renderLines(strip, OPTS(10));
    expect(lines).toEqual(["    hi  yo"]);
  });

  it("center-aligns lines", () => {
    const items = [cell("hi")];
    const strip = new FlexStrip(items, { align: "center" });
    const lines = renderLines(strip, OPTS(10));
    expect(lines).toEqual(["    hi"]);
  });

  it("measures: minimum = widest item+caps; maximum = single-line total", () => {
    const items = [cell("aaa"), cell("bbbbb")];
    const strip = new FlexStrip(items, { gap: 1 });
    const m = strip.measure(OPTS(80));
    expect(m.minimum).toBe(5);
    // 3 + 2(gaps) + 0(no separator) + 5 = 10
    expect(m.maximum).toBe(10);
  });
});

describe("FlexStrip.fitRows", () => {
  it("ends strips at gaps and keeps the gap and empty row out of hit testing", () => {
    const content = cell("OK", "white on blue");
    const fit = FlexStrip.fitRows([
      [{ key: "build", content }, { key: "test", content }, { key: "deploy", content, spaceBefore: 3 }],
      [],
      [{ key: "logs", content, spaceBefore: 2 }],
    ], { separator: SEPARATOR_STYLES.powerline });
    expect([...fit.spansByKey]).toEqual([
      ["build", [{ row: 0, start: 1, end: 3 }]],
      ["test", [{ row: 0, start: 4, end: 6 }]],
      ["deploy", [{ row: 0, start: 11, end: 13 }]],
      ["logs", [{ row: 2, start: 3, end: 5 }]],
    ]);
    const frame = Segment.splitLines(fit.segments);
    const at = (x: number, y = 0) => fit.partAt(Segment.anchorAt(frame, x, y));
    expect(at(3)).toEqual({ kind: "join", left: "build", right: "test" });
    expect(at(6)).toEqual({ kind: "join", left: "test", right: null });
    expect(fit.lines[0]).toContainEqual(expect.objectContaining({
      start: 7, end: 10, part: { kind: "space" }, segment: new Segment("   "),
    }));
    expect(at(8)).toBeUndefined();
    expect(at(10)).toEqual({ kind: "join", left: null, right: "deploy" });
    expect(at(11)).toEqual({ kind: "body", key: "deploy" });
    expect(fit.lines[1]).toEqual([]);
    expect(at(1, 2)).toBeUndefined();
    expect(at(3, 2)).toEqual({ kind: "body", key: "logs" });
  });

  it("keeps natural cell widths and trailing empty rows without a separator", () => {
    const content = cell("東");
    const fit = FlexStrip.fitRows([[{ key: 1, content }, { key: 2, content, spaceBefore: 1 }], []]);
    expect(fit.segments.map(s => s.text).join("")).toBe("東 東\n\n");
    expect(fit.spansByKey.get(2)).toEqual([{ row: 0, start: 3, end: 5 }]);
    expect(fit.lines[1]).toEqual([]);
  });

  it("checks every key before drawing and commits all rows in one pass", () => {
    const log: string[] = [];
    const content = {
      edgeStyle: () => Style.null(),
      render(options: RenderOptions) {
        log.push("draw");
        afterPass(() => log.push("commit"));
        options.onValidity?.({ validFrom: 0, validUntil: 3 });
        return [new Segment("OK")];
      },
    };
    const entry = { key: "build", content };
    expect(() => FlexStrip.fitRows([[entry], [entry]])).toThrow(/Duplicate.*build/);
    expect(log).toEqual([]);
    const deadlines: number[] = [];
    FlexStrip.fitRows([[entry], [{ key: "deploy", content }]], {
      onValidity: ({ validUntil }) => deadlines.push(validUntil),
    });
    expect(log).toEqual(["draw", "draw", "commit", "commit"]);
    expect(deadlines).toEqual([3, 3]);
  });
});

describe("FlexStrip.fit", () => {
  const separator = SEPARATOR_STYLES.powerline;
  const repeated = (content: RichText) => [{ key: "left", content }, { key: "right", content }];

  it("locates two occurrences of a styled multiline item without replacing its anchor", () => {
    const text = cell("One\nTwo", "white on red").stylize("underline", 0, 1);
    const fit = FlexStrip.fit(repeated(text), { maxWidth: 40, separator });
    expect(fit.spansByKey.get("left")).toEqual([{ row: 0, start: 1, end: 4 }, { row: 1, start: 0, end: 3 }]);
    expect(fit.spansByKey.get("right")).toEqual([{ row: 1, start: 4, end: 7 }, { row: 2, start: 0, end: 3 }]);
    expect(fit.lines[0]!.filter(run => run.part.kind === "body")).toHaveLength(2);
    expect(fit.lines[1]![1]!.part).toEqual({ kind: "join", left: "left", right: "right" });
    expect(drawnBy(fit.lines[1]!.at(-1)!.segment.style?.anchor, text)).toBe(true);
    expect(fit.lines.map(line => line.map(run => run.segment))).toEqual(Segment.splitLines(fit.segments));
  });

  it("finds both copies and their seam in a padded, cropped frame", () => {
    const pair = repeated(cell("OK", "white on blue"));
    const fit = FlexStrip.fit(pair, { maxWidth: 20, separator });
    const panel = new Padding({ render: () => fit.segments }, [1, 0, 0, 3]);
    const frame = Segment.splitLines(render(panel, OPTS(9)));
    const at = (x: number) => fit.partAt(Segment.anchorAt(frame, x, 1));
    expect(at(2)).toBeUndefined();
    expect(at(5)).toEqual({ kind: "body", key: "left" });
    expect(at(6)).toEqual({ kind: "join", left: "left", right: "right" });
    expect(at(8)).toEqual({ kind: "body", key: "right" });
    expect(at(9)).toBeUndefined();
    const other = FlexStrip.fit(pair, { maxWidth: 20, separator });
    expect(other.partAt(Segment.anchorAt(frame, 5, 1))).toBeUndefined();
  });

  it("replaces a seam at exact fit with two caps one cell narrower", () => {
    const pair = repeated(cell("東e\u0301", "white on blue"));
    const exact = FlexStrip.fit(pair, { separator, maxWidth: 9 });
    expect(exact.lines[0]![2]).toMatchObject({ start: 4, end: 5, part: { kind: "join", left: "left", right: "right" } });
    const narrow = FlexStrip.fit(pair, { separator, maxWidth: 8 });
    expect(narrow.lines[0]!.at(-1)!.part).toEqual({ kind: "join", left: "left", right: null });
    expect(narrow.lines[1]![0]!.part).toEqual({ kind: "join", left: null, right: "right" });
    expect(narrow.spansByKey.get("right")).toEqual([{ row: 1, start: 1, end: 4 }]);
  });

  it("keeps both caps distinct even between occurrences on one line", () => {
    const pair = repeated(cell("a", "white on blue"));
    const result = FlexStrip.fit(pair, { separator: SEPARATOR_STYLES.wrapper, maxWidth: 10 });
    expect(result.lines[0]!.slice(2, 4).map(run => run.part)).toEqual([
      { kind: "join", left: "left", right: null },
      { kind: "join", left: null, right: "right" },
    ]);
  });

  it("attributes the space between capsules to the edge it follows", () => {
    const pair = repeated(cell("a", "white on blue"));
    const fit = FlexStrip.fit(pair, { maxWidth: 10, separator: SEPARATOR_STYLES.capsule });
    const space = fit.lines[0]!.find(run => run.segment.text === " ");
    expect(space?.part).toEqual({ kind: "join", left: "left", right: null });
  });

  it("aligns at natural width when the host has no column limit", () => {
    const pair = repeated(cell("ok"));
    const fit = FlexStrip.fit(pair, { maxWidth: Infinity, gap: 1, align: "right" });
    expect(fit.spansByKey.get("right")).toEqual([{ row: 0, start: 4, end: 6 }]);
    const strip = new FlexStrip(pair.map(item => item.content), { gap: Infinity });
    expect(renderLines(strip, OPTS(4))).toEqual(["okok"]);
    expect(strip.measure(OPTS(4))).toEqual({ minimum: 2, maximum: 4 });
  });

  it("keeps a zero-cell seam's deadline and passes the actual items to the separator", () => {
    const text = cell("OK");
    const fit = FlexStrip.fit(repeated(text), { maxWidth: 4, separator: {
      join(left, right) {
        if (!left || !right) return { render: () => [] };
        expect(left).toBe(text);
        expect(right).toBe(text);
        return { render: () => [new Segment("", new Style({ validity: { validFrom: 1, validUntil: 2 } }))] };
      },
    } });
    expect(Segment.validUntil(fit.segments)).toBe(2);
    expect(fit.spansByKey.get("right")).toEqual([{ row: 0, start: 2, end: 4 }]);
  });

  it.each(["left", "right", "center", "justify"] as const)("matches %s rendering with gaps and a plain divider", align => {
    const items = ["aa", "bb", "ccc"].map((label, key) => ({ key, content: cell(label) }));
    const options = { maxWidth: 12, gap: 1, separator: SEPARATOR_STYLES.plain, align };
    const fit = FlexStrip.fit(items, options);
    const strip = new FlexStrip(items.map(item => item.content), options);
    const target = explicitOutputTarget("truecolor");
    expect(segmentsToString(fit.segments, target)).toBe(segmentsToString(render(strip, OPTS(12)), target));
    expect(fit.lines[0]!.filter(r => r.part.kind === "join").map(r => r.segment.text).join("")).toBe(" | ");
    for (const [row, line] of fit.lines.entries()) {
      const text = line.map(run => run.segment.text).join("");
      for (const { part, start, end } of line) {
        if (part.kind === "space") expect(text.slice(start, end)).toMatch(/^ +$/);
        if (part.kind === "body") expect(fit.spansByKey.get(part.key)).toEqual([{ row, start, end }]);
      }
    }
    expect(fit.spansByKey.get(1)![0]!.end).toBe({ left: 9, right: 12, center: 10, justify: 12 }[align]);
  });

  it("fits custom separators without evaluating a candidate tail twice on wrap", () => {
    const joins: string[] = [];
    const fit = FlexStrip.fit(repeated(cell("xx")), { maxWidth: 4, separator: {
      join(left, right, { index }) {
        const glyph = left && right ? "|" : left ? "]" : "[";
        joins.push(glyph + index);
        return cell(glyph);
      },
    } });
    expect(joins.filter(name => name === "]2")).toHaveLength(1);
    expect(fit.lines[1]![0]!.part).toEqual({ kind: "join", left: null, right: "right" });
    expect(fit.lines.map(line => line.map(r => r.segment.text).join(""))).toEqual(["[xx]", "[xx]"]);
  });

  it("keeps one pass for the frame, including an empty item's layout deadline", () => {
    const log: string[] = [];
    const item = (name: string) => ({
      edgeStyle: () => Style.null(),
      render(options: RenderOptions) {
        log.push(name);
        afterPass(() => log.push("commit " + name));
        if (name === "pending") {
          options.onValidity?.({ validFrom: 0, validUntil: 3 });
          return [];
        }
        return [new Segment("OK", new Style({ validity: { validFrom: 1, validUntil: 5 } }))];
      },
    });
    const entries = ["now", "pending"].map(key => ({ key, content: item(key) }));
    const deadlines: number[] = [];
    const options = { maxWidth: 10, onValidity: ({ validUntil }: { validUntil: number }) => deadlines.push(validUntil) };
    const fit = FlexStrip.fit(entries, options);
    expect(log).toEqual(["now", "pending", "commit now", "commit pending"]);
    expect(fit.spansByKey.get("pending")).toEqual([]);
    expect(deadlines).toEqual([3]);
    expect(Segment.validUntil(fit.segments)).toBe(5);
    expect(Segment.validFrom(fit.segments)).toBe(1);
    log.length = 0;
    const hidden = FlexStrip.fit(entries, { ...options, maxWidth: 0 });
    expect(hidden.lines).toEqual([]);
    expect(hidden.segments).toEqual([]);
    expect([...hidden.spansByKey.values()]).toEqual([[], []]);
    expect(log).toEqual(["now", "pending"]);
    expect(deadlines).toEqual([3, 3]);
  });

  it("rejects ambiguous placement keys before drawing", () => {
    const entry = { key: "build", content: cell("Build") };
    expect(() => FlexStrip.fit([entry, entry], OPTS(10))).toThrow(/Duplicate.*build/);
  });
});

describe("FlexStrip seam index", () => {
  it("gives each surviving seam the glyph it has unwrapped", () => {
    const pick: JoinCell = { glyph: { oneOf: ["a", "b", "c", "d"] }, fg: { role: "strip.separator" }, bg: "ground" };
    const seam: SeamForm = { seam: [pick] };
    const items = Array.from({ length: 12 }, (_, i) => cell(String.fromCharCode(65 + i)));
    const strip = new FlexStrip(items, { separator: new CellSeparator({ glyph: seam, ascii: seam }, END_CAPS.flat) });
    const [wide] = renderLines(strip, OPTS(200));
    // Each seam in a wrapped line sits between the same two letters, and no two seams share a pair,, so it
    // must read the same as in the unwrapped line.
    const narrow = renderLines(strip, OPTS(7));
    expect(narrow.length).toBeGreaterThan(1);
    for (const line of narrow) expect(wide).toContain(line);
  });
});
