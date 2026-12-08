import { describe, it, expect } from "vitest";
import { runInNewContext } from "node:vm";
import { Pretty, isExpandable } from "../../src/core/pretty.js";
import type { PrettyOptions } from "../../src/core/pretty.js";
import { cellLen } from "../../src/core/cells.js";
import type { Renderable, RenderOptions } from "../../src/core/protocol.js";
import { Highlighter, NullHighlighter } from "../../src/core/highlighter.js";
import type { RichText, RichTextBuilder } from "../../src/core/text.js";

// [LAW:behavior-not-structure] Tests assert behavioral contracts, not implementation details

function collectText(r: Renderable, opts: RenderOptions): string {
  return [...r.render(opts)].map((s) => s.text).join("");
}

describe("Pretty", () => {
  // --- Plain Values ---

  it("formats primitive values", () => {
    expect(collectText(new Pretty(42), { maxWidth: 80 })).toContain("42");
    expect(collectText(new Pretty("hello"), { maxWidth: 80 })).toContain('"hello"');
    expect(collectText(new Pretty(true), { maxWidth: 80 })).toContain("true");
    expect(collectText(new Pretty(null), { maxWidth: 80 })).toContain("null");
    expect(collectText(new Pretty(undefined), { maxWidth: 80 })).toContain("undefined");
  });

  // --- Arrays ---

  it("formats arrays", () => {
    const text = collectText(new Pretty([1, 2, 3]), { maxWidth: 80 });
    expect(text).toContain("1");
    expect(text).toContain("2");
    expect(text).toContain("3");
  });

  it("formats empty arrays", () => {
    const text = collectText(new Pretty([]), { maxWidth: 80 });
    expect(text).toContain("[]");
  });

  // --- Objects ---

  it("formats objects", () => {
    const text = collectText(new Pretty({ name: "Alice" }), { maxWidth: 80 });
    expect(text).toContain("name");
    expect(text).toContain("Alice");
  });

  it("formats empty objects", () => {
    const text = collectText(new Pretty({}), { maxWidth: 80 });
    expect(text).toContain("{}");
  });

  // --- Maps ---

  it("formats Maps", () => {
    const map = new Map([["key", "value"]]);
    const text = collectText(new Pretty(map), { maxWidth: 80 });
    expect(text).toContain("Map");
    expect(text).toContain("key");
    expect(text).toContain("value");
  });

  it("formats empty Maps", () => {
    const text = collectText(new Pretty(new Map()), { maxWidth: 80 });
    expect(text).toContain("Map {}");
  });

  describe("a Map's arrows are not the data's > (rich-pretty-h1uu)", () => {
    const tags = (value: unknown, options?: PrettyOptions, render: Partial<RenderOptions> = {}): string[] => {
      const text = new Pretty(value, options).toText({ maxWidth: 80, ...render });
      return text.spans
        .filter((s) => String(s.style).startsWith("repr.tag"))
        .map((s) => `${String(s.style)} ${text.plain.slice(s.start, s.end)}`);
    };

    it("a < in a key opens no tag that an arrow closes", () => {
      const map = new Map<unknown, unknown>([["a<b", 1], ["c", 2]]);
      const text = new Pretty(map).toText({ maxWidth: 80 });
      expect(text.plain).toBe('Map { "a<b" => 1, "c" => 2 }');
      expect(tags(map)).toEqual([]);
    });

    it("a > the data wrote still closes one, across an arrow, as Rich's does across a dict's colon", () => {
      expect(tags(new Map([["<a", "b>"]]))).toEqual([
        "repr.tag_start <",
        "repr.tag_name a",
        'repr.tag_contents " => "b',
        "repr.tag_end >",
      ]);
    });

    it("an arrow is found on an expanded line, past stripped control characters and dropped blank lines", () => {
      const key = { toString: () => "\x07\x07<k" };
      const map = new Map<unknown, unknown>([
        [key, 1],
        ["d", { toString: () => "x\n\n  y" }],
        ["e", new Map([["f", [1, 2, 3, 4, 5, 6]]])],
      ]);
      for (const indentGuides of [false, true]) {
        for (const asciiOnly of [false, true]) {
          const render = { maxWidth: 16, asciiOnly };
          const text = new Pretty(map, { indentGuides }).toText(render);
          expect(text.plain.split("\n").length).toBeGreaterThan(4);
          expect(text.plain.match(/ => /g)).toHaveLength(4);
          expect(tags(map, { indentGuides }, render)).toEqual([]);
        }
      }
    });

    it("any highlighter reads the shown text with each arrow's > a space, and nothing else changed", () => {
      const read: string[] = [];
      const highlighter = new (class extends Highlighter {
        applyTo(text: RichTextBuilder): void {
          read.push(text.plain);
        }
      })();
      const map = new Map<unknown, unknown>([["a>b", "=>"], ["c", new Map([["d", 1]])]]);
      const shown = new Pretty(map, { highlighter }).toText({ maxWidth: 80 }).plain;
      expect(shown).toBe('Map { "a>b" => "=>", "c" => Map { "d" => 1 } }');
      expect(read).toEqual(['Map { "a>b" =  "=>", "c" =  Map { "d" =  1 } }']);
    });
  });

  // --- Sets ---

  it("formats Sets", () => {
    const set = new Set([1, 2, 3]);
    const text = collectText(new Pretty(set), { maxWidth: 80 });
    expect(text).toContain("Set");
    expect(text).toContain("1");
  });

  it("formats empty Sets", () => {
    const text = collectText(new Pretty(new Set()), { maxWidth: 80 });
    expect(text).toContain("Set {}");
  });

  // --- Compact Mode (default) ---

  it("fits content on one line when it fits within width", () => {
    const text = collectText(new Pretty([1, 2, 3]), { maxWidth: 80 });
    // Short array should be compact on one line
    expect(text).toContain("[");
    expect(text).not.toContain("\n["); // no expansion needed
  });

  it("expands when content exceeds available width", () => {
    const data = { longKeyName: "a long value that takes space", anotherKey: "more content here" };
    const text = collectText(new Pretty(data), { maxWidth: 30 });
    // Should expand to multiple lines when narrow
    expect(text).toContain("\n");
  });

  it("answers a one-line probe with one line, never with an expansion", () => {
    // `cellLen` scores a newline as zero cells, so a width check alone counted
    // multi-line text as fitting. A Map had no single-line form at all, so a Map
    // nested in an object came back from the probe already expanded and was
    // accepted: `{ m: Map {`, the entry on its own line, the closing brace back
    // at column 0 and the object's own `}` after it.
    expect(collectText(new Pretty({ m: new Map([["k", "v"]]) }), { maxWidth: 80 }))
      .toBe('{ m: Map { "k" => "v" } }\n');
    expect(collectText(new Pretty({ s: new Set([1, 2]) }), { maxWidth: 80 }))
      .toBe("{ s: Set { 1, 2 } }\n");
  });

  it("charges a container's compact try for the key it sits under (rich-pretty-xms)", () => {
    // `metadata`'s own compact form is 30 cells, and the indent expanding
    // it sits under is 4 — 34 <= 43 — but the line it lands on also carries
    // `metadata: `, another 10 cells, for 44: one past the width. Budgeting
    // from the indent alone (ignoring the key) let this pass and wrap
    // mid-container. No line below may exceed the console width, and
    // `metadata` must break structurally — onto its own lines — rather than
    // wrap inside the compact form.
    const data = {
      name: "Alice",
      scores: [98, 87, 95],
      metadata: { active: true, role: "admin" },
    };
    const text = collectText(new Pretty(data), { maxWidth: 43 });
    const lines = text.split("\n");
    for (const line of lines) {
      expect(cellLen(line)).toBeLessThanOrEqual(43);
    }
    expect(text).toContain("metadata: {\n");
    expect(text).not.toContain("metadata: { active");
  });

  it("charges a container's compact try for the trailing comma a non-last slot gets (rich-pretty-xms)", () => {
    // `k`'s array `[1, 2, 3, 10]` is exactly 13 cells, and the budget left
    // after `    k: ` (column 7) at width 20 is also exactly 13 — but `k`
    // isn't the container's last slot, so `_formatObject` appends a `,`
    // right after it before the newline. Uncharged, that `,` pushes the
    // line to 21 cells and wraps mid-array instead of expanding `k`.
    const data = { k: [1, 2, 3, 10], z: 1 };
    const text = collectText(new Pretty(data), { maxWidth: 20 });
    const lines = text.split("\n");
    for (const line of lines) {
      expect(cellLen(line)).toBeLessThanOrEqual(20);
    }
    expect(text).toContain("k: [\n");
    expect(text).not.toContain("k: [1, 2, 3, 10]");
  });

  it("charges a Map key's compact try for the tail that follows it", () => {
    // The key holds the first hole of a Map slot, and its tail (`" => "`)
    // is fixed literal text that lands right after it — the same shape of
    // charge as a non-last slot's trailing comma, just within one slot
    // instead of between two.
    const data = new Map([[[1, 2, 3, 10], "x"]]);
    const text = collectText(new Pretty(data), { maxWidth: 20 });
    const lines = text.split("\n");
    for (const line of lines) {
      expect(cellLen(line)).toBeLessThanOrEqual(20);
    }
    expect(text).not.toContain("[1, 2, 3, 10] =>");
  });

  it("still fits a keyed container compactly when the key leaves room", () => {
    // The fix must not overcorrect into expanding everything that sits under
    // a key — only what the key's width actually pushes past the budget.
    const text = collectText(new Pretty({ metadata: { active: true } }), { maxWidth: 80 });
    expect(text).toBe('{ metadata: { active: true } }\n');
  });

  describe("text that is one piece wraps under the key it belongs to (rich-pretty-xms.tmf)", () => {
    const laidOut = (value: unknown, maxWidth: number): string[] =>
      new Pretty(value).toText({ maxWidth }).plain.split("\n");

    it("hangs a self-describing value's own lines, and cuts them to the width", () => {
      // `String(err)` is two lines, the second 60 cells. Emitted verbatim, it
      // started at column 0 and ran past the width, for `RichText` to wrap back
      // to column 0 again.
      const err = new Error("line1\n" + "B".repeat(60));
      expect(laidOut({ err }, 43)).toEqual([
        "{",
        "    err: Error: line1",
        "        " + "B".repeat(35),
        "        " + "B".repeat(25),
        "}",
      ]);
    });

    it("starts a value on a hanging line when not even its first word fits after its key", () => {
      // The Map key fits with its `" => "` charged, which leaves `"v"` one cell
      // at column 25 of 26.
      const m = new Map([[[1, 2, 3, 10], "v"]]);
      expect(laidOut({ m, z: 1 }, 26)).toEqual([
        "{",
        "    m: Map {",
        "        [1, 2, 3, 10] =>",
        '            "v"',
        "    },",
        "    z: 1",
        "}",
      ]);
    });

    it("keeps a line's own indent on the rows it wraps into", () => {
      const value = { toString: () => "head\n    indented line that is long enough to wrap" };
      expect(laidOut({ a: value }, 24)).toEqual([
        "{",
        "    a: head",
        "            indented",
        "            line that is",
        "            long enough",
        "            to wrap",
        "}",
      ]);
    });

    it("hangs under the value itself when one indent past its slot is the edge", () => {
      // The element starts at column 8 of 12; one indent past it is column 12,
      // where a hanging row has no cell left and would wrap back to column 0.
      expect(laidOut([["abcdefghijklmnopqrstu"]], 12)).toEqual([
        "[",
        "    [",
        '        "abc',
        "        defg",
        "        hijk",
        "        lmno",
        "        pqrs",
        '        tu"',
        "    ]",
        "]",
      ]);
    });

    it("wraps a long string at its words, leaving room for the comma after it", () => {
      const s = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do";
      expect(laidOut({ s, t: 1 }, 30)).toEqual([
        "{",
        '    s: "lorem ipsum dolor sit',
        "        amet consectetur",
        "        adipiscing elit sed",
        '        do",',
        "    t: 1",
        "}",
      ]);
    });

    it("folds a word in place when a hanging line would have no more room", () => {
      // An array element starts left of where a hanging line would, so moving
      // it gains nothing: it is cut where it stands.
      const lines = laidOut(["x".repeat(30)], 20);
      expect(lines[1]).toBe('    "' + "x".repeat(15));
      for (const line of lines) expect(cellLen(line)).toBeLessThanOrEqual(20);
    });

    it("leaves no row behind that a break alone made", () => {
      // A folded word that ends exactly at the width left an empty remainder,
      // and a folded word's trailing space a row of its own: blank lines, one
      // inside the string literal.
      expect(laidOut({ a: ["xxxxxxxxxx", 1] }, 8)).toEqual([
        "{", "    a: [", '        "xxxxxxxxxx",', "        1", "    ]", "}",
      ]);
      expect(laidOut({ k: "a".repeat(40) + " bbb ccc" }, 30)).toEqual([
        "{", '    k: "' + "a".repeat(22), "        " + "a".repeat(18) + " bbb", '        ccc"', "}",
      ]);
    });

    it("starts a container on a hanging line when its opener does not fit after its key (rich-pretty-xms.0l4)", () => {
      // `    someLongKeyName: Set {` is 26 cells at width 25: the opener used to
      // stay after the key and wrap `{` back to column 0.
      const set = new Set([1, 2, 3, 4, 5]);
      expect(laidOut({ someLongKeyName: set, z: 1 }, 25)).toEqual([
        "{",
        "    someLongKeyName:",
        "        Set {",
        "            1,",
        "            2,",
        "            3,",
        "            4,",
        "            5",
        "        },",
        "    z: 1",
        "}",
      ]);
      // Once there it is a value like any other, so it takes one line if it fits.
      expect(laidOut({ someLongKeyName: new Set([1, 2]) }, 22)).toEqual([
        "{", "    someLongKeyName:", "        Set { 1, 2 }", "}",
      ]);
    });

    it("leaves an opener after its key when a hanging line would not fit it either", () => {
      // Column 8 and the hanging column 8 are the same line start, so moving gains nothing.
      expect(laidOut({ kk: new Map([[1, 2]]) }, 12)[1]).toBe("    kk: Map {");
    });

    it("wraps a key wider than its line under its slot (rich-pretty-xms.0l4)", () => {
      expect(laidOut({ ["k".repeat(30)]: 1 }, 20)).toEqual([
        "{", "    " + "k".repeat(14), "        " + "k".repeat(10), "        kkkkkk: 1", "}",
      ]);
    });

    it("keeps a wrapped key's colon on the key's last row", () => {
      // Folded as part of the key, a key that filled its line put `: 1,` on a row of its own.
      expect(laidOut({ ["k".repeat(16)]: 1, b: 2 }, 20)).toEqual([
        "{", "    " + "k".repeat(14), "        kk: 1,", "    b: 2", "}",
      ]);
    });

    it("indents from where a Map key's last row starts, not from the whitespace it opens with", () => {
      // Read back out of the text, `   b`'s own spaces moved the entries to column 19 and `}` to 15.
      const key = { toString: () => "a\n   b" };
      expect(laidOut({ k: new Map([[key, new Map([[1, 2]])]]) }, 20)).toEqual([
        "{", "    k: Map {", "        a", "               b => Map {", "                1 =>", "                    2",
        "            }", "    }", "}",
      ]);
    });

    it("indents a container after a wrapped key from the key's last line", () => {
      // Indented from the slot instead, the entries sat level with `kkkk: Map {`.
      expect(laidOut({ ["k".repeat(24)]: new Map([["alpha", 1], ["beta", 2]]) }, 26)).toEqual([
        "{",
        "    " + "k".repeat(20),
        "        kkkk: Map {",
        '            "alpha" => 1,',
        '            "beta" => 2',
        "        }",
        "}",
      ]);
    });

    it("lays a value that threw out from where it stands after its key", () => {
      const value = { a: 1, get zzzzzzzzzzzzzzzz(): never { throw new Error("boom bam bim"); } };
      expect(laidOut(value, 30)).toEqual([
        "{", "    a: 1,", "    zzzzzzzzzzzzzzzz: [Threw:", "        boom bam bim]", "}",
      ]);
    });

    it("leaves the root alone, whose line belongs to whoever prints it", () => {
      expect(laidOut(new Error("root\nsecond"), 8)).toEqual(["Error: root", "second"]);
    });
  });

  // --- Expand All Mode ---

  it("expandAll forces expansion of all containers", () => {
    const text = collectText(new Pretty({ a: 1 }, { expandAll: true }), { maxWidth: 80 });
    expect(text).toContain("\n");
  });

  it("expandAll expands arrays one element per line", () => {
    const text = collectText(new Pretty([1, 2], { expandAll: true }), { maxWidth: 80 });
    expect(text).toContain("\n");
  });

  // --- Truncation: maxLength ---

  it("truncates arrays with maxLength", () => {
    const text = collectText(new Pretty([1, 2, 3, 4, 5], { maxLength: 2 }), { maxWidth: 80 });
    expect(text).toContain("1");
    expect(text).toContain("2");
    expect(text).toContain("+3");
  });

  it("truncates objects with maxLength", () => {
    const obj = { a: 1, b: 2, c: 3, d: 4 };
    const text = collectText(new Pretty(obj, { maxLength: 2 }), { maxWidth: 80 });
    expect(text).toContain("+2");
  });

  // --- Truncation: maxString ---

  it("truncates strings with maxString and shows hidden count", () => {
    const long = "a".repeat(100);
    const text = collectText(new Pretty(long, { maxString: 10 }), { maxWidth: 80 });
    expect(text).toContain("+90");
  });

  it("puts maxString's dropped count outside the closing quote", () => {
    // Inside the quotes the count reads as the string's own content — a
    // `+90` the value never held. `maxLength`'s `... +N` already sits beside
    // the kept entries; a cut string is annotated the same way.
    const long = "a".repeat(100);
    expect(collectText(new Pretty(long, { maxString: 10 }), { maxWidth: 80 }))
      .toBe('"aaaaaaaaaa"+90\n');
    expect(collectText(new Pretty({ s: long }, { maxString: 10 }), { maxWidth: 80 }))
      .toBe('{ s: "aaaaaaaaaa"+90 }\n');
  });

  it("leaves a string at exactly maxString untouched", () => {
    expect(collectText(new Pretty("abc", { maxString: 3 }), { maxWidth: 80 })).toBe('"abc"\n');
  });

  it("cuts maxString between glyphs, never inside an emoji", () => {
    // A code-unit cut at 3 keeps the high surrogate of 😀 alone, and
    // JSON.stringify prints it as an escape the value never held.
    expect(collectText(new Pretty({ s: "ab😀cd" }, { maxString: 3 }), { maxWidth: 80 }))
      .toBe('{ s: "ab😀"+2 }\n');
    // A ZWJ family is five code points and one glyph: it is kept or dropped whole.
    expect(collectText(new Pretty("a👨‍👩‍👧b", { maxString: 2 }), { maxWidth: 80 }))
      .toBe('"a👨\\u200d👩\\u200d👧"+1\n');
    // A flag is two regional indicators, a toned hand a base and a modifier.
    expect(collectText(new Pretty("🇺🇸🇫🇷x", { maxString: 1 }), { maxWidth: 80 }))
      .toBe('"🇺🇸"+2\n');
    expect(collectText(new Pretty("👍🏽ab", { maxString: 1 }), { maxWidth: 80 }))
      .toBe('"👍🏽"+2\n');
  });

  it("counts maxString before escaping, so a control character is one", () => {
    expect(collectText(new Pretty("a\nbcd", { maxString: 2 }), { maxWidth: 80 }))
      .toBe('"a\\n"+3\n');
  });

  it("counts maxString in glyphs, so a short string of emoji is not cut", () => {
    // Four code units, two glyphs: within a maxString of 2.
    expect(collectText(new Pretty("😀😀", { maxString: 2 }), { maxWidth: 80 })).toBe('"😀😀"\n');
  });

  // --- Indent ---

  it("accepts indent option to control indentation width", () => {
    // With a narrow width to force expansion and indent of 2
    const text = collectText(new Pretty({ a: 1, b: 2 }, { expandAll: true, indent: 2 }), { maxWidth: 80 });
    expect(text).toContain("\n");
  });

  // --- Indent Guides ---

  describe("indent guides", () => {
    const guided = (value: unknown, maxWidth: number, options: PrettyOptions = {}): RichText =>
      new Pretty(value, { indentGuides: true, ...options }).toText({ maxWidth });
    const guideRuns = (text: RichText): string[] =>
      text.spans.filter((s) => s.style === "repr.indent").map((s) => text.plain.slice(s.start, s.end));

    it("draws a guide at each level of indent, styled repr.indent", () => {
      const text = guided({ a: { b: { c: 1 } } }, 80, { expandAll: true });
      expect(text.plain).toBe(
        ["{", "│   a: {", "│   │   b: {", "│   │   │   c: 1", "│   │   }", "│   }", "}"].join("\n"),
      );
      expect(guideRuns(text)).toEqual(["│   ", "│   │   ", "│   │   │   ", "│   │   ", "│   "]);
    });

    it("draws a guide per indent of the width it is given", () => {
      expect(guided({ a: [1] }, 80, { expandAll: true, indent: 2 }).plain)
        .toBe(["{", "│ a: [", "│ │ 1", "│ ]", "}"].join("\n"));
    });

    // A row that hangs is the value's continuation, not a level of the data, so
    // only its slot's guides reach it. Read back out of the whitespace, a `│`
    // landed inside the string's quotes, and copying the output copied it.
    it("draws no guide inside a string that wraps", () => {
      const text = guided({ key: "a b c d e f g h i j k l m n o p q r s t u v w x y z" }, 30);
      expect(text.plain).toBe(
        ["{", '│   key: "a b c d e f g h i j', "│       k l m n o p q r s t u", '│       v w x y z"', "}"].join("\n"),
      );
    });

    it("draws no guide over a toString's own indent", () => {
      const text = guided({ a: { toString: () => "Foo(\n        deep\n)" } }, 80, { expandAll: true });
      expect(text.plain).toBe(["{", "│   a: Foo(", "│               deep", "│       )", "}"].join("\n"));
    });

    it("carries the guide through a blank line", () => {
      const text = guided([{ toString: () => "top\n\nbottom" }], 80, { expandAll: true });
      expect(text.plain).toBe(["[", "│   top", "│   ", "│       bottom", "]"].join("\n"));
    });

    it("keeps each guide on its glyphs past a control character the text drops", () => {
      const text = guided({ a: { toString: () => "k\rx" }, b: { c: 1 } }, 80, { expandAll: true });
      expect(text.plain).toBe(["{", "│   a: kx,", "│   b: {", "│   │   c: 1", "│   }", "}"].join("\n"));
      expect(guideRuns(text)).toEqual(["│   ", "│   ", "│   │   ", "│   "]);
    });

    it("draws none on an ASCII-only console, as the reference does", () => {
      const text = new Pretty({ a: 1 }, { expandAll: true, indentGuides: true }).toText({ maxWidth: 80, asciiOnly: true });
      expect(text.plain).toBe("{\n    a: 1\n}");
      expect(guideRuns(text)).toEqual([]);
    });

    // A key that wraps moves its value onto the key's own hang, which is the
    // key's continuation and not a level of the data.
    it("gives a value after a wrapped key its slot's guides and no more", () => {
      expect(guided({ kkkkkkkkkkkkkkkkkkkk: "aa bb cc dd ee ff" }, 16).plain.split("\n")).toEqual([
        "{", "│   kkkkkkkkkk", "│       kkkkkk", "│       kkkk:",
        '│           "aa', "│           bb", "│           cc", "│           dd", "│           ee", '│           ff"', "}",
      ]);
    });

    // A row that looks empty can still be continued — here by the `,` that
    // separates it from the next element — so its margin is spaces like any other.
    it("keeps what follows a value that ends its own line", () => {
      expect(guided([{ toString: () => "x\n" }, 2], 80, { expandAll: true }).plain)
        .toBe(["[", "│   x", "│   ,", "│   2", "]"].join("\n"));
      expect(guided(new Map([[{ toString: () => "a\n" }, 1]]), 80, { expandAll: true }).plain)
        .toBe(["Map {", "│   a", "│    => 1", "}"].join("\n"));
    });

    it("leaves a blank row empty when guides are off", () => {
      const text = new Pretty([{ toString: () => "top\n\nbottom" }], { expandAll: true }).toText({ maxWidth: 80 });
      expect(text.plain.split("\n")).toEqual(["[", "    top", "", "        bottom", "]"]);
    });

    // What continues a blank row sits inside the structure. At column 0 it was
    // left of the slot, and a row hung from there came before the margin.
    it("lays out a value continuing a blank row inside its slot", () => {
      expect(new Pretty(new Map([[{ toString: () => "a\n" }, "bb cc dd ee"]])).toText({ maxWidth: 11 }).plain)
        .toBe(["Map {", "    a", '     => "bb', "        cc", "        dd", '        ee"', "}"].join("\n"));
    });

    it("draws none with no indent to stand in", () => {
      expect(guided({ a: { toString: () => "x\n  y" } }, 80, { expandAll: true, indent: 0 }).plain)
        .toBe(["{", "a: x", "  y", "}"].join("\n"));
    });

    it("draws none by default, as the reference does", () => {
      const text = new Pretty({ a: 1 }, { expandAll: true }).toText({ maxWidth: 80 });
      expect(text.plain).toBe("{\n    a: 1\n}");
      expect(guideRuns(text)).toEqual([]);
    });
  });

  // An object either carries its own string form or it does not, and the two
  // populations want opposite treatment: reflecting on a Date throws its answer
  // away (`Object.keys(new Date())` is empty, so it renders `{}`), while a plain
  // object's own `toString` is the non-answer `[object Object]`, leaving the
  // keys as the only information present. These pin both sides and the two
  // edges — a plain object that defines `toString`, and one with no prototype
  // and so no `toString` at all.
  describe("self-describing values keep their own string form", () => {
    it("renders a Date as its date, not as an empty object", () => {
      // Compared against the Date's own string form rather than a literal:
      // that form is the contract, and a literal would only pin the machine's
      // time zone.
      const date = new Date(0);
      expect(collectText(new Pretty(date), { maxWidth: 120 }))
        .toContain(date.toString());
    });

    it("renders an Error and a RegExp as themselves", () => {
      expect(collectText(new Pretty(new Error("boom")), { maxWidth: 80 }))
        .toContain("Error: boom");
      expect(collectText(new Pretty(/ab+c/g), { maxWidth: 80 }))
        .toContain("/ab+c/g");
    });

    it("uses an own toString on an otherwise plain object", () => {
      const value = { hidden: 1, toString: () => "CUSTOM" };
      expect(collectText(new Pretty(value), { maxWidth: 80 })).toContain("CUSTOM");
    });

    it("reflects on a class instance, which inherits the non-answer", () => {
      class Point {
        x = 1;
        y = 2;
      }
      const text = collectText(new Pretty(new Point()), { maxWidth: 80 });
      expect(text).toContain("x");
      expect(text).not.toContain("[object");
    });

    it("reflects on a null-prototype object rather than calling a missing toString", () => {
      const bare = Object.create(null) as Record<string, unknown>;
      bare["k"] = 1;
      expect(collectText(new Pretty(bare), { maxWidth: 80 })).toContain("k");
    });

    it("keeps the structural form for arrays, which also override toString", () => {
      // Array.prototype.toString would answer "1,2,3" — self-description is
      // only consulted after the arms that know a richer form.
      expect(collectText(new Pretty([1, 2, 3]), { maxWidth: 80 })).toContain("[1, 2, 3]");
    });
  });

  // Reflection finds no keys on these, and `{}` would read as an empty object.
  describe("an object the platform names but reflection cannot read prints its name", () => {
    const text = (value: unknown) => collectText(new Pretty(value), { maxWidth: 80 });

    it("names each by its toStringTag, with no list of built-ins", () => {
      expect(text(Promise.resolve(1))).toBe("Promise {}\n");
      expect(text(new WeakMap([[{}, 1]]))).toBe("WeakMap {}\n");
      expect(text(new WeakSet())).toBe("WeakSet {}\n");
      expect(text(new WeakRef({}))).toBe("WeakRef {}\n");
      expect(text(new ArrayBuffer(4))).toBe("ArrayBuffer {}\n");
      expect(text((function* () {})())).toBe("Generator {}\n");
    });

    it("names a subclass beside the kind it extends, and lets one that spells itself keep it", () => {
      class Task extends Promise<number> {}
      expect(text(new Task(() => {}))).toBe("Task [Promise] {}\n");
      class Spelled extends Promise<number> {
        override toString() { return "Task#7"; }
      }
      expect(text(new Spelled(() => {}))).toBe("Task#7\n");
    });

    it("shows the keys instead when there are keys to show", () => {
      expect(text(Object.assign(Promise.resolve(1), { id: 7 }))).toBe("{ id: 7 }\n");
    });

    it("is not a container, so it does not expand", () => {
      expect(isExpandable(new Promise(() => {}))).toBe(false);
      expect(isExpandable(new WeakMap())).toBe(false);
      expect(isExpandable(new WeakRef({}))).toBe(false);
    });

    it("keeps its form inside a container", () => {
      expect(text({ p: new WeakSet() })).toBe("{ p: WeakSet {} }\n");
    });
  });

  // A `vm` context is another realm: its `Object.prototype`, `Map` and
  // `DataView` are not this realm's, so identity and `instanceof` say no.
  describe("a value from another realm prints as the same value made here", () => {
    const text = (value: unknown) => collectText(new Pretty(value), { maxWidth: 80 });
    const foreign = (source: string): unknown => runInNewContext(source);

    it.each([
      ["({ a: 1 })", { a: 1 }],
      ["Promise.resolve(1)", Promise.resolve(1)],
      ["new Map([[1, 2]])", new Map([[1, 2]])],
      ["new Set([1])", new Set([1])],
      ["new DataView(new ArrayBuffer(2))", new DataView(new ArrayBuffer(2))],
      ["new Uint8Array([1, 2])", new Uint8Array([1, 2])],
      ["new Error('x')", new Error("x")],
      ["new (class Foo { constructor() { this.b = 2; } })()", { b: 2 }],
      ["({ get x() { throw new Error('boom'); } })", { get x(): never { throw new Error("boom"); } }],
      [
        "new (class M extends Map { get [Symbol.toStringTag]() { return 'M'; } })([[1, 2]])",
        new (class M extends Map<number, number> { override get [Symbol.toStringTag](): string { return "M"; } })([[1, 2]]),
      ],
    ])("%s", (source, local) => {
      expect(text(foreign(source))).toBe(text(local));
    });

    // A reactive store's collection: the prototype, a get trap that binds, no slot.
    it("still lays out a Proxy around a collection made here", () => {
      const reactive = <T extends object>(target: T): T => new Proxy(target, {
        get: (t, key) => {
          const got = Reflect.get(t, key, t) as unknown;
          return typeof got === "function" ? (got as (...args: unknown[]) => unknown).bind(t) : got;
        },
      });
      expect(text(reactive(new Map([[1, 2]])))).toBe(text(new Map([[1, 2]])));
      expect(text(reactive(new Set([1])))).toBe(text(new Set([1])));
    });

    // No prototype of ours and no slot: only the tag says what it is, and a
    // collection it will not open is a failure to read it, not an empty one.
    it("never prints a foreign proxied collection as empty", () => {
      expect(text(foreign("new Proxy(new Map([[1, 2]]), {})"))).toMatch(/^\[Threw: /);
    });

    it("rejects Object.prototype.toString however the chain reaches it", () => {
      const borrowed = Object.create(
        Object.create(null, { toString: { value: Object.prototype.toString } }) as object,
      ) as { a?: number };
      borrowed.a = 1;
      expect(text(borrowed)).toBe(text({ a: 1 }));
    });

    it("terminates on a prototype chain that never ends", () => {
      const endless: object = new Proxy({}, { getPrototypeOf: () => endless });
      expect(() => isExpandable(endless)).not.toThrow();
      expect(() => text({ endless })).not.toThrow();
    });

    it("still spells a foreign object whose own toString answers", () => {
      expect(text(foreign("({ toString() { return 'mine'; } })"))).toBe("mine\n");
      expect(text(foreign("Object.assign(Object.create(null), { toString: () => 'bare' })"))).toBe("bare\n");
    });

    it("lays a foreign collection out as a container", () => {
      expect(isExpandable(foreign("new Map()"))).toBe(true);
      expect(isExpandable(foreign("({})"))).toBe(true);
      expect(isExpandable(foreign("Promise.resolve()"))).toBe(false);
    });
  });

  // A cycle and a DAG look identical to a set that only ever grows: both revisit
  // an object already seen. Only the pair pins that `open` empties on the way
  // back up, so both cases are here and neither is meaningful alone.
  describe("self-referential data", () => {
    it("renders a cycle instead of exhausting the stack", () => {
      const a: Record<string, unknown> = {};
      a["self"] = a;
      expect(collectText(new Pretty(a), { maxWidth: 80 })).toContain("[Circular]");
    });

    it("renders a shared child twice, since sharing is not a cycle", () => {
      const shared = { v: 1 };
      const text = collectText(new Pretty({ a: shared, b: shared }), { maxWidth: 80 });
      expect(text).not.toContain("[Circular]");
      expect(text).toBe("{ a: { v: 1 }, b: { v: 1 } }\n");
    });
  });

  describe("keys", () => {
    const shown = (value: unknown): string => collectText(new Pretty(value), { maxWidth: 80 });

    it("leaves a name or an index bare", () => {
      expect(shown({ a: 1, $b_2: 2, café: 3, 0: 4, 10: 5 })).toBe("{ 0: 4, 10: 5, a: 1, $b_2: 2, café: 3 }\n");
    });

    it("quotes any other key as a string, escaping what does not print", () => {
      // Raw, `"k\rx"` showed as `kx` — RichText drops the CR — and `"a b"` read
      // as two words.
      expect(shown({ "k\rx": 1, "a\nb": 8, "a b": 2, "": 3, "01": 4, "-1": 5, 'q"': 7 }))
        .toBe('{ "k\\rx": 1, "a\\nb": 8, "a b": 2, "": 3, "01": 4, "-1": 5, "q\\"": 7 }\n');
    });

    it("escapes in keys and values alike what Python's isprintable refuses", () => {
      // Raw, DEL vanished in RichText, 0x9B reached the terminal as an 8-bit
      // CSI, and U+202E reversed the rest of the line.
      expect(shown({ "k\x7fx": "v\x9b2J", "a\u200Db": "\u202e", c: "a\u00a0b\u{e0001}" }))
        .toBe('{ "k\\u007fx": "v\\u009b2J", "a\\u200db": "\\u202e", c: "a\\u00a0b\\u{e0001}" }\n');
    });

    it("quotes a name that holds a character printing as nothing", () => {
      expect(shown({ "a\uFE0F": 1, a: 2 })).toBe('{ "a\uFE0F": 1, a: 2 }\n');
    });

    it("quotes an index too long to name itself as a literal", () => {
      expect(shown({ "999999999999999": 1, "99999999999999999999": 2 }))
        .toBe('{ 999999999999999: 1, "99999999999999999999": 2 }\n');
    });

    it("cuts a quoted key to maxString, as it cuts a string value", () => {
      expect(collectText(new Pretty({ "x yx yx y": 1, abcdefgh: 2 }, { maxString: 3 }), { maxWidth: 80 }))
        .toBe('{ "x y"+6: 1, abcdefgh: 2 }\n');
    });

    it("highlights a quoted key as a string", () => {
      const text = new Pretty({ "a b": 1 }).toText({ maxWidth: 80 });
      const span = text.spans.find((s) => text.plain.slice(s.start, s.end) === '"a b"');
      expect(span?.style).toBe("repr.str");
    });
  });

  it("formats a typed array as the sequence it is", () => {
    // Its own `toString` would answer a bare "1,2,3" — no brackets, and nothing
    // for the highlighter to color per element.
    expect(collectText(new Pretty(new Int8Array([1, 2, 3])), { maxWidth: 80 }))
      .toBe("[1, 2, 3]\n");
  });

  it("takes its highlighter from the caller", () => {
    // `Console.print` depends on this to carry its `highlight` flag and any
    // custom highlighter through to a formatted value.
    const seen: string[] = [];
    class Recorder extends Highlighter {
      applyTo(text: RichTextBuilder): void {
        seen.push(text.plain);
      }
    }
    collectText(new Pretty({ a: 1 }, { highlighter: new Recorder() }), { maxWidth: 80 });
    expect(seen).toEqual(["{ a: 1 }"]);
  });

  describe("bounds", () => {
    it("elides past maxDepth, naming the container it stopped in", () => {
      expect(collectText(new Pretty({ a: { b: { c: 1 } } }, { maxDepth: 2 }), { maxWidth: 80 }))
        .toBe("{ a: { b: {...} } }\n");
      expect(collectText(new Pretty([[[1]]], { maxDepth: 2 }), { maxWidth: 80 }))
        .toBe("[[[...]]]\n");
    });

    it("says how many entries maxLength dropped from a Map or Set", () => {
      // Arrays and objects already marked their remainder; Map and Set dropped
      // theirs with no sign at all, which is only tolerable while nothing
      // truncates by default. `print` now does.
      expect(collectText(new Pretty(new Map([["a", 1], ["b", 2], ["c", 3]]), { maxLength: 1 }), { maxWidth: 80 }))
        .toContain("... +2");
      expect(collectText(new Pretty(new Set([1, 2, 3]), { maxLength: 1 }), { maxWidth: 80 }))
        .toContain("... +2");
    });

    it("is unbounded by default", () => {
      let deep: unknown = 1;
      for (let i = 0; i < 30; i++) deep = { n: deep };
      expect(collectText(new Pretty(deep), { maxWidth: 200 })).not.toContain("{...}");
    });

    it("does not allocate in proportion to a typed array it will not show", () => {
      // The output was always bounded; the conversion behind it was not, so a
      // 20MB Buffer copied all 20 million elements (+195MB of heap) to display
      // ten. Asserted as allocation rather than time because allocation is what
      // the bound is for, and the margin is four orders of magnitude.
      const big = new Uint8Array(20_000_000);
      const before = process.memoryUsage().heapUsed;
      collectText(new Pretty(big, { maxLength: 10 }), { maxWidth: 40 });
      const grew = process.memoryUsage().heapUsed - before;
      expect(grew).toBeLessThan(50_000_000);
    });

    it("shows only the remainder when the bound admits nothing", () => {
      // The marker is one more item in the sequence, not a suffix glued on
      // after a separator — otherwise a bound of zero leads with the comma it
      // was supposed to follow.
      expect(collectText(new Pretty([1, 2, 3], { maxLength: 0 }), { maxWidth: 80 }))
        .toBe("[... +3]\n");
      expect(collectText(new Pretty({ a: 1, b: 2 }, { maxLength: 0 }), { maxWidth: 80 }))
        .toBe("{ ... +2 }\n");
    });

    it("stops pulling a Map or Set at the bound instead of draining it", () => {
      // `.size` answers the total without iterating, so spreading first only
      // ever served to throw the tail away.
      let pulled = 0;
      class Counted extends Set<number> {
        override get size(): number { return 5_000; }
        override *[Symbol.iterator](): SetIterator<number> {
          for (let i = 0; i < 5_000; i++) { pulled++; yield i; }
        }
      }
      const counted = new Counted();
      collectText(new Pretty(counted, { maxLength: 5 }), { maxWidth: 40 });
      expect(pulled).toBe(5);
    });

    it("pulls nothing at all from a Map or Set it is only going to elide", () => {
      // `.size` answers both the empty case and the depth cap, and neither needs
      // a position. Reaching one costs an iterator step, so enumerating a
      // container in order to print `Set {...}` drains it to say nothing.
      let pulled = 0;
      class Counted extends Set<number> {
        override get size(): number { return 5_000; }
        override *[Symbol.iterator](): SetIterator<number> {
          for (let i = 0; i < 5_000; i++) { pulled++; yield i; }
        }
      }
      const counted = new Counted();
      const text = collectText(
        new Pretty({ s: counted }, { maxDepth: 1 }),
        { maxWidth: 40 },
      );
      expect(text).toContain("Set {...}");
      expect(pulled).toBe(0);
    });

    it("keeps a probe's pull off the size of the collection it is probing", () => {
      // Laying out a Map too wide for one line drains it, because it prints
      // every entry. It used to be drained again by each ancestor's probe on the
      // way down, every one of them materialising the whole collection to learn
      // what the width of its own brackets already said. Only the layout's drain
      // may scale, so a collection N larger must cost N more pulls, not 2N or 4N.
      // Two sizes rather than one number: whatever the probes still cost is the
      // same in both runs and cancels, so there is no constant to keep true.
      const pullsFor = (size: number): number => {
        let pulled = 0;
        class Counted extends Map<number, number> {
          override get size(): number { return size; }
          override *entries(): MapIterator<[number, number]> {
            for (let i = 0; i < size; i++) { pulled++; yield [i, i]; }
          }
        }
        const deep = { a: { b: { c: new Counted() } } };
        // Highlighting is per-character work on an expansion this wide, and
        // is not what is being counted.
        collectText(new Pretty(deep, { highlighter: new NullHighlighter() }), { maxWidth: 80 });
        return pulled;
      };

      // Any size past the probe's own cap separates the two answers; these are
      // small because the entries are printed, and printing them is the cost.
      expect(pullsFor(400) - pullsFor(200)).toBe(200);
    });
  });

  // A value's single-line form is the same string wherever the value sits, so it
  // is asked for once and spent against what is left of the line. It used to be
  // a full render repeated at every ancestor — each child formatted once to
  // probe the parent's compact try and again to place it — which visited a node
  // at depth d 2^d times: 26 levels cost 600ms and 30 did not arrive.
  describe("cost tracks the size of the data, not two to its depth", () => {
    // Counting the getter counts the traversal, which is why the scaling is
    // pinned against the data rather than against a stopwatch.
    function countingChain(depth: number): { value: unknown; reads: () => number } {
      let reads = 0;
      let value: unknown = 0;
      for (let i = 0; i < depth; i++) {
        const child = value;
        value = { get n(): unknown { reads++; return child; } };
      }
      return { value, reads: () => reads };
    }

    it("charges a level one read, not one for every ancestor above it", () => {
      // Both depths sit below an inset of `maxWidth / indent`, where the line
      // has no width left to spend and so no probe descends at all. Past that
      // point a level costs exactly the one read that places it, which is what
      // makes the marginal cost the thing to assert: it needs no constant, and
      // the fixed probing near the top cancels out of the subtraction.
      const shallow = countingChain(20);
      const deep = countingChain(26);
      collectText(new Pretty(shallow.value), { maxWidth: 80 });
      collectText(new Pretty(deep.value), { maxWidth: 80 });

      // Six more levels, six more reads. The doubling this replaced spent
      // 12,247 reads on the 20 and 783,934 on the 26.
      expect(deep.reads() - shallow.reads()).toBeLessThan((26 - 20) * 2);
    });

    it("renders a thousand levels, the depth being unbounded by default", () => {
      let deep: unknown = 1;
      for (let i = 0; i < 1000; i++) deep = { n: deep };
      // At default options, so without guides: a guide every four cells makes
      // each of these lines, indented far past the width, a thousand words for
      // the render to wrap, and that cost is the wrap's, not this traversal's.
      expect(collectText(new Pretty(deep), { maxWidth: 80 })).toContain("n: 1");
      // A thousand levels is a thousand lines of up to four thousand cells,
      // wrapped by the render, so this is the one test here that costs real time:
      // ~2s alone and ~15s against a saturated suite. The budget is set to
      // separate complexity *classes* rather than constants, which is the only
      // thing a wall clock can honestly assert: the quadratic this outran
      // would not have finished it in an afternoon, so nothing between 3s and
      // 60s is a number anyone has to keep true.
    }, 60_000);
  });

  // --- Data that refuses to be read ---

  describe("reads that throw", () => {
    // `Pretty` reflects on data it did not create, and every reflection can
    // throw. The contract is that the failure is named where it happened and
    // does not escape, so one lazy field cannot take down a diagnostic call.
    it("renders a throwing property in place, leaving its siblings readable", () => {
      const text = collectText(
        new Pretty({ a: 1, get b(): number { throw new Error("not ready"); }, c: 3 }),
        { maxWidth: 80 },
      );
      expect(text).toContain("[Threw: not ready]");
      expect(text).toContain("a: 1");
      expect(text).toContain("c: 3");
    });

    it("degrades the whole container when its shape cannot be read", () => {
      const unenumerable = new Proxy({}, {
        ownKeys(): string[] { throw new Error("no keys"); },
      });
      expect(collectText(new Pretty(unenumerable), { maxWidth: 80 }))
        .toBe("[Threw: no keys]\n");
    });

    it("names a throwing toString rather than propagating it", () => {
      const hostile = { toString(): string { throw new Error("bad repr"); } };
      expect(collectText(new Pretty(hostile), { maxWidth: 80 }))
        .toBe("[Threw: bad repr]\n");
    });

    it("renders a throwing element in place, leaving its neighbours readable", () => {
      // The array arm reads per index for the same reason the object arm reads
      // per key: one bad slot should not cost the whole sequence.
      const arr = [1, 2, 3];
      Object.defineProperty(arr, 1, {
        get(): number { throw new Error("boom"); },
        enumerable: true,
        configurable: true,
      });
      expect(collectText(new Pretty(arr), { maxWidth: 80 }))
        .toBe("[1, [Threw: boom], 3]\n");
    });

    it("keeps a throwing value from hiding the structure around it", () => {
      const text = collectText(
        new Pretty({ outer: { get inner(): number { throw new Error("deep"); } } }),
        { maxWidth: 80 },
      );
      expect(text).toContain("outer");
      expect(text).toContain("[Threw: deep]");
    });
  });

  // --- Measurement ---

  it("measurement returns valid values", () => {
    const p = new Pretty({ a: 1, b: [1, 2] });
    const m = p.measure({ maxWidth: 80 });
    expect(m.minimum).toBeGreaterThan(0);
    expect(m.maximum).toBeLessThanOrEqual(80);
  });
});
