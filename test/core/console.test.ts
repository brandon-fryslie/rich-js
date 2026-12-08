import { describe, it, expect } from "vitest";
import {
  Console,
  type ConsoleOptions,
  type ConsoleEnvironment,
  type ConsoleStream,
} from "../../src/core/console.js";
import { RichText, RichTextBuilder } from "../../src/core/text.js";
import { RenderWriteError } from "../../src/core/state.js";
import { Style, StyleSyntaxError, Theme } from "../../src/core/style.js";
import { ColorDepth } from "../../src/core/color.js";
import type { Env } from "../../src/core/env.js";
import { Live } from "../../src/renderables/live.js";
import { Highlighter, RegexHighlighter } from "../../src/core/highlighter.js";
import { Pretty } from "../../src/core/pretty.js";
import { Segment } from "../../src/core/segment.js";
import { cellLen } from "../../src/core/cells.js";
import { osc8Sequences, type Osc8Sequence } from "../../src/core/osc8.js";
import type { Renderable, RenderOptions } from "../../src/core/protocol.js";
import { STILL } from "../renderables/in-frame.js";
import { getStyle } from "../../src/index.js";
import { Panel } from "../../src/renderables/panel.js";
import { Table, type TableOptions } from "../../src/renderables/table.js";
import { Rule } from "../../src/renderables/rule.js";
import { Tree } from "../../src/renderables/tree.js";
import { Padding } from "../../src/renderables/padding.js";
import { Spinner } from "../../src/renderables/spinner.js";
import { Status } from "../../src/renderables/status.js";
import { ProgressBar } from "../../src/renderables/progressBar.js";
import {
  Progress,
  TaskProgressColumn,
  TimeElapsedColumn,
  TimeRemainingColumn,
  type ProgressColumn,
} from "../../src/renderables/progress.js";
import { Markdown } from "../../src/renderables/markdown.js";
import { Traceback } from "../../src/renderables/traceback.js";
import { Syntax } from "../../src/renderables/syntax.js";
import { SVG_EXPORT_THEME } from "../../src/themes/terminalThemes.js";

// [LAW:behavior-not-structure] Tests assert behavioral contracts from the spec, not implementation details

// --- Helpers ---

function makeStream(): { chunks: string[]; stream: NodeJS.WritableStream } {
  const chunks: string[] = [];
  const stream = {
    write(data: string) {
      chunks.push(data);
      return true;
    },
  } as NodeJS.WritableStream;
  return { chunks, stream };
}

function captured(chunks: string[]): string {
  return chunks.join("");
}

function makeConsole(overrides: ConsoleOptions = {}): {
  console: Console;
  chunks: string[];
} {
  const { chunks, stream } = makeStream();
  const c = new Console({ file: stream, width: 80, colorSystem: null, ...overrides });
  return { console: c, chunks };
}

describe("Console output during a render", () => {
  it.each<[string, ConsoleOptions, boolean, (c: Console) => void]>([
    ["a print", {}, false, (c) => c.print("x")],
    ["a recorded print", { record: true }, false, (c) => c.print("x")],
    ["a captured print", {}, true, (c) => c.print("x")],
    ["a log", {}, false, (c) => c.log("x")],
    ["an empty print", {}, false, (c) => c.print("", { end: "" })],
  ])("is refused alike for %s, and writes nothing", (_, overrides, capturing, write) => {
    const { console: c, chunks } = makeConsole(overrides);
    if (capturing) c.beginCapture();
    const writes: Renderable = {
      render() {
        write(c);
        return [];
      },
    };
    expect(() => new Console({ file: makeStream().stream }).print(writes)).toThrow(RenderWriteError);
    expect(captured(chunks)).toBe("");
    expect(c.exportText()).toBe("");
    if (capturing) expect(c.endCapture()).toBe("");
  });

  it("is an onStyleError handler's to make, as an event handler's is", () => {
    const { console: report } = makeConsole({ record: true });
    const { console: c } = makeConsole({
      onStyleError: (_, style) => report.log(`style "${style}"`),
    });
    c.print("[bold rd]typo[/]");
    expect(report.exportText()).toContain('style "bold rd"');
  });
});

// --- Construction ---

describe("Console construction", () => {
  it("constructs with defaults", () => {
    const c = new Console({ width: 80 });
    expect(c.width).toBe(80);
  });

  it("respects width override", () => {
    const c = new Console({ width: 40 });
    expect(c.width).toBe(40);
  });

  it("respects height override", () => {
    const c = new Console({ height: 10 });
    expect(c.height).toBe(10);
  });

  it("colorSystem can be null to disable color", () => {
    const c = new Console({ colorSystem: null });
    expect(c.colorSystem).toBe(null);
  });

  it("colorSystem can be set to ansi", () => {
    const c = new Console({ colorSystem: "ansi" });
    expect(c.colorSystem).toBe(ColorDepth.STANDARD);
  });

  it("colorSystem can be set to 256", () => {
    const c = new Console({ colorSystem: "256" });
    expect(c.colorSystem).toBe(ColorDepth.EIGHT_BIT);
  });

  it("colorSystem can be set to truecolor", () => {
    const c = new Console({ colorSystem: "truecolor" });
    expect(c.colorSystem).toBe(ColorDepth.TRUECOLOR);
  });

  it("colorSystem accepts ColorDepth enum directly (e.g. WINDOWS)", () => {
    const c = new Console({ colorSystem: ColorDepth.WINDOWS });
    expect(c.colorSystem).toBe(ColorDepth.WINDOWS);
  });

  it("markup defaults to true", () => {
    const { console: c, chunks } = makeConsole();
    c.print("[bold]Hello[/bold]");
    const output = captured(chunks);
    // Markup tags should be processed, not appear literally
    expect(output).toContain("Hello");
    expect(output).not.toContain("[bold]");
  });

  it("highlight defaults to true", () => {
    // Hard to directly test highlight default without color, but we verify
    // construction succeeds and print works
    const { console: c, chunks } = makeConsole();
    c.print("Hello");
    expect(captured(chunks)).toContain("Hello");
  });

  it("accepts stderr option", () => {
    // Constructing with stderr: true should not throw
    const c = new Console({ stderr: true, width: 80 });
    expect(c).toBeDefined();
  });

  it("accepts forceTerminal option", () => {
    const c = new Console({ forceTerminal: true, width: 80 });
    expect(c.isTerminal).toBe(true);
  });

  it("is interactive on a terminal unless TERM says it is dumb, and as forceInteractive says", () => {
    const on = (env: Env, forceInteractive?: boolean): boolean =>
      new Console({ forceTerminal: true, forceInteractive, environment: { env } }).isInteractive;
    expect(on({ TERM: "xterm" })).toBe(true);
    expect(on({ TERM: "dumb" })).toBe(false);
    expect(on({ TERM: "unknown" })).toBe(false);
    expect(on({ TERM: "dumb" }, true)).toBe(true);
    expect(on({ TERM: "xterm" }, false)).toBe(false);
    expect(new Console({ environment: { env: { TERM: "xterm" } } }).isInteractive).toBe(false);
  });

  it("accepts record option", () => {
    const c = new Console({ record: true, width: 80 });
    expect(c).toBeDefined();
  });

  it("accepts a custom theme", () => {
    const theme = new Theme({ "custom.style": "bold red" });
    const c = new Console({ theme, width: 80 });
    expect(c.theme).toBe(theme);
  });

  it("accepts a base style option", () => {
    const { console: c, chunks } = makeConsole({ style: "bold" });
    c.print("Hello");
    // Should not throw and should produce output
    expect(captured(chunks)).toContain("Hello");
  });

  it("accepts a file option for custom output stream", () => {
    const { chunks, stream } = makeStream();
    const c = new Console({ file: stream, width: 80, colorSystem: null });
    c.print("Hello");
    expect(captured(chunks)).toContain("Hello");
  });
});

// --- Auto-detected Attributes ---

describe("Console auto-detected attributes", () => {
  it(".size returns width and height", () => {
    const c = new Console({ width: 120, height: 50 });
    expect(c.size).toEqual({ width: 120, height: 50 });
  });

  it(".isTerminal returns false when writing to a file/stream", () => {
    const { stream } = makeStream();
    const c = new Console({ file: stream, width: 80 });
    expect(c.isTerminal).toBe(false);
  });

  it(".isTerminal returns true when forceTerminal is set", () => {
    const { stream } = makeStream();
    const c = new Console({ file: stream, width: 80, forceTerminal: true });
    expect(c.isTerminal).toBe(true);
  });

  it(".colorSystem reflects configured value", () => {
    const c = new Console({ colorSystem: "truecolor" });
    expect(c.colorSystem).toBe(ColorDepth.TRUECOLOR);
  });

  it(".colorSystem is null when set to null", () => {
    const c = new Console({ colorSystem: null });
    expect(c.colorSystem).toBe(null);
  });
});

// --- Color Systems ---

describe("Console color systems", () => {
  it("null disables all color (0 colors)", () => {
    const { console: c, chunks } = makeConsole({ colorSystem: null });
    c.print("Hello");
    const output = captured(chunks);
    // With null color system, output should have no ANSI escape codes
    expect(output).not.toMatch(/\x1b\[/);
  });

  it("ansi maps to STANDARD color system", () => {
    const c = new Console({ colorSystem: "ansi" });
    expect(c.colorSystem).toBe(ColorDepth.STANDARD);
  });

  it("256 maps to EIGHT_BIT color system", () => {
    const c = new Console({ colorSystem: "256" });
    expect(c.colorSystem).toBe(ColorDepth.EIGHT_BIT);
  });

  it("truecolor maps to TRUECOLOR color system", () => {
    const c = new Console({ colorSystem: "truecolor" });
    expect(c.colorSystem).toBe(ColorDepth.TRUECOLOR);
  });

  it("ColorDepth.WINDOWS enum maps through directly", () => {
    const c = new Console({ colorSystem: ColorDepth.WINDOWS });
    expect(c.colorSystem).toBe(ColorDepth.WINDOWS);
  });
});

// --- Printing ---

describe("Console.print()", () => {
  it("prints a simple string", () => {
    const { console: c, chunks } = makeConsole();
    c.print("Hello World");
    expect(captured(chunks)).toContain("Hello World");
  });

  it("appends newline by default (end='\\n')", () => {
    const { console: c, chunks } = makeConsole();
    c.print("Hello");
    const output = captured(chunks);
    // Output should end with a newline (spec: end defaults to "\n")
    expect(output).toContain("Hello");
    expect(output.endsWith("\n")).toBe(true);
  });

  it("respects custom end option", () => {
    const { console: c, chunks } = makeConsole();
    c.print("Hello", { end: "!" });
    const output = captured(chunks);
    expect(output).toContain("Hello");
    // Custom end character should appear at the end of output
    expect(output.endsWith("!")).toBe(true);
  });

  it("processes markup when enabled", () => {
    const { console: c, chunks } = makeConsole({ markup: true });
    c.print("[bold]Hello[/bold]");
    const output = captured(chunks);
    expect(output).toContain("Hello");
    expect(output).not.toContain("[bold]");
  });

  it("does not process markup when disabled at construction", () => {
    const { console: c, chunks } = makeConsole({ markup: false });
    c.print("[bold]Hello[/bold]");
    const output = captured(chunks);
    expect(output).toContain("[bold]");
  });

  it("per-call markup option overrides constructor setting", () => {
    // Console has markup enabled, but per-call disables it
    const { console: c, chunks } = makeConsole({ markup: true });
    c.print("[bold]Hello[/bold]", { markup: false });
    const output = captured(chunks);
    expect(output).toContain("[bold]");
  });

  it("prints renderable objects by calling their render()", () => {
    const { console: c, chunks } = makeConsole();
    const text = new RichText("Rich Text", { end: "" });
    c.print(text);
    expect(captured(chunks)).toContain("Rich Text");
  });

  it("prints a number", () => {
    const { console: c, chunks } = makeConsole({ markup: false });
    c.print(42);
    expect(captured(chunks)).toContain("42");
  });

  // `print` sorts every argument into exactly three arms: a renderable draws
  // itself, a string is the only thing that can carry markup, and everything
  // else is data formatted by `Pretty`. These pin the arms and the boundaries
  // between them — the bug they descend from is an object reaching the string
  // arm, stringifying to `[object Object]`, and being consumed whole by the
  // markup parser, so `print({ a: 1 })` emitted a blank line.
  describe("print routes arguments by type", () => {
    it("formats a plain object rather than emitting nothing", () => {
      const { console: c, chunks } = makeConsole();
      c.print({ a: 1 });
      const output = captured(chunks);
      expect(output).toContain("a");
      expect(output).toContain("1");
    });

    it("formats an array structurally, not as comma-joined text", () => {
      const { console: c, chunks } = makeConsole();
      c.print([1, 2, 3]);
      expect(captured(chunks)).toContain("[1, 2, 3]");
    });

    it("formats Maps and Sets, which stringify to a non-answer", () => {
      const { console: c, chunks } = makeConsole();
      c.print(new Map([["k", 1]]));
      c.print(new Set([7]));
      const output = captured(chunks);
      expect(output).toContain("Map {");
      expect(output).toContain("Set {");
      expect(output).not.toContain("[object");
    });

    it("keeps the self-description of a value that has one", () => {
      const { console: c, chunks } = makeConsole();
      c.print(new Error("boom"));
      c.print(/ab+c/g);
      const output = captured(chunks);
      expect(output).toContain("Error: boom");
      expect(output).toContain("/ab+c/g");
    });

    it("prints a null-prototype object instead of throwing on coercion", () => {
      // `String(Object.create(null))` is a TypeError, so the old string arm
      // did not merely print this one badly — it crashed the caller.
      const { console: c, chunks } = makeConsole();
      const bare = Object.create(null) as Record<string, unknown>;
      bare["k"] = 1;
      expect(() => c.print(bare)).not.toThrow();
      expect(captured(chunks)).toContain("k");
    });

    it("still applies markup to strings", () => {
      const { console: c, chunks } = makeConsole({ markup: true });
      c.print("[bold]hi[/bold]");
      const output = captured(chunks);
      expect(output).toContain("hi");
      expect(output).not.toContain("[bold]");
    });

    it("does not read a lone object as print options", () => {
      // Every key here is an option name. Read as options the call prints
      // nothing at all, which is the blank line this whole arm exists to
      // prevent; read as data it is an object like any other.
      const { console: c, chunks } = makeConsole();
      c.print({ style: "bold", end: "!" });
      const output = captured(chunks);
      expect(output).toContain("style");
      expect(output).toContain("bold");
    });

    // `highlight` and a custom `highlighter` are console-wide settings, so they
    // have to reach a formatted object exactly as they reach a printed string.
    // Routing data through `Pretty` is where that link is easiest to drop:
    // `Pretty` owns a default highlighter of its own, and left to itself it
    // outranks whatever the console was configured with.
    it("honours highlight: false for data arguments", () => {
      const { console: c, chunks } = makeConsole({ colorSystem: "truecolor" });
      c.print({ a: 1 }, "x", { highlight: false });
      expect(captured(chunks)).not.toContain("\x1b[");
    });

    it("honours a custom console highlighter for data arguments", () => {
      // Asserting "some ANSI appeared" would pass even with the forwarding
      // reverted, because Pretty's own default `ReprHighlighter` also styles the
      // number in `{ a: 1 }`. The recorder asks the only question that
      // distinguishes them: was the console's highlighter the one consulted?
      const seen: string[] = [];
      class Recorder extends Highlighter {
        applyTo(text: RichTextBuilder): void {
          seen.push(text.plain);
        }
      }
      const { console: c } = makeConsole({ highlighter: new Recorder() });
      c.print({ a: 1 });
      expect(seen).toEqual(["{ a: 1 }"]);
    });

    // `print` formats whatever it is handed, so it is the one caller that can
    // assume nothing about size. Unbounded, an ordinary debug line costs
    // megabytes or never returns.
    it("bounds a large container, and says how much it dropped", () => {
      const { console: c, chunks } = makeConsole();
      c.print(new Array(5000).fill(1));
      const output = captured(chunks);
      expect(output.split("\n").length).toBeLessThan(200);
      expect(output).toContain("... +4900");
    });

    it("bounds deep nesting instead of descending until the stack gives out", () => {
      const { console: c, chunks } = makeConsole();
      let deep: unknown = { end: true };
      for (let i = 0; i < 400; i++) deep = { n: deep };
      expect(() => c.print(deep)).not.toThrow();
      expect(captured(chunks)).toContain("{...}");
    });

    it("bounds a long string buried in data", () => {
      // The third way a value is large. An object routed through Pretty carries
      // its string fields verbatim, so one response body reaches the terminal
      // whole — the same hazard as a long array, by a different road.
      const { console: c, chunks } = makeConsole();
      c.print({ body: "x".repeat(50_000) });
      expect(captured(chunks).length).toBeLessThan(2_000);
    });

    it("prints a string argument in full, because that caller named it", () => {
      const { console: c, chunks } = makeConsole();
      c.print("y".repeat(5_000));
      // Wrapped across lines at the console width, so count rather than match.
      expect(captured(chunks).replace(/[^y]/g, "")).toHaveLength(5_000);
    });

    it("emits no styling for data when highlighting is off", () => {
      // `highlight: false` has to reach every line of a wrapped object, or it
      // still emits ANSI the caller declined.
      const wide: Record<string, number> = {};
      for (let i = 0; i < 12; i++) wide[`key_${i}`] = i;
      const { console: c, chunks } = makeConsole({ colorSystem: "truecolor" });
      c.print(wide, { highlight: false });
      expect(captured(chunks)).not.toContain("\x1b[");
    });

    it("does not let a throwing field take down the print", () => {
      const { console: c, chunks } = makeConsole();
      expect(() => c.print({ ok: 1, get lazy(): number { throw new Error("not loaded"); } }))
        .not.toThrow();
      expect(captured(chunks)).toContain("[Threw: not loaded]");
      expect(captured(chunks)).toContain("ok: 1");
    });

    it("leaves an explicitly constructed Pretty unbounded", () => {
      // The bounds are the convenience path's, not the formatter's: a caller
      // who built the Pretty has seen their data and said what they wanted.
      const { console: c, chunks } = makeConsole();
      c.print(new Pretty(new Array(200).fill(1)));
      expect(captured(chunks)).not.toContain("... +");
    });

    it("still reads a trailing object as options when content precedes it", () => {
      const { console: c, chunks } = makeConsole();
      c.print("Hello", { end: "!" });
      const output = captured(chunks);
      expect(output.endsWith("!")).toBe(true);
      expect(output).not.toContain("end");
    });
  });

  it("separates multiple items with space by default", () => {
    const { console: c, chunks } = makeConsole({ markup: false });
    c.print("A", "B", "C");
    const output = captured(chunks);
    expect(output).toContain("A");
    expect(output).toContain("B");
    expect(output).toContain("C");
  });

  it("applies per-call style option", () => {
    // With colorSystem: truecolor, a styled print should include ANSI codes
    const { console: c, chunks } = makeConsole({ colorSystem: "truecolor" });
    c.print("Hello", { style: "bold" });
    const output = captured(chunks);
    // Bold ANSI code is \x1b[1m
    expect(output).toMatch(/\x1b\[/);
    expect(output).toContain("Hello");
  });
});

// --- Justify modes ---

describe("Console.print() justify modes", () => {
  it("default justify: left-aligned, no trailing padding", () => {
    const { console: c, chunks } = makeConsole({ width: 40, markup: false });
    c.print("Hi", { justify: "default" });
    const output = captured(chunks);
    expect(output).toContain("Hi");
    // No trailing padding means line should be short
    expect(output.trimEnd().length).toBeLessThan(40);
  });

  it("left justify: left-aligned, padded to full width", () => {
    const { console: c, chunks } = makeConsole({ width: 20, markup: false });
    c.print("Hi", { justify: "left" });
    const output = captured(chunks);
    expect(output).toContain("Hi");
  });

  it("center justify: centered within terminal width", () => {
    const { console: c, chunks } = makeConsole({ width: 40, markup: false });
    c.print("Hi", { justify: "center" });
    const output = captured(chunks);
    expect(output).toContain("Hi");
    // Centered text should have leading spaces
    const line = output.split("\n")[0]!;   // split always yields at least one element
    expect(line.length).toBeGreaterThan(2);
  });

  it("right justify: right-aligned within terminal width", () => {
    const { console: c, chunks } = makeConsole({ width: 40, markup: false });
    c.print("Hi", { justify: "right" });
    const output = captured(chunks);
    expect(output).toContain("Hi");
    const line = output.split("\n")[0]!;   // split always yields at least one element
    // Right-aligned text should have leading spaces
    expect(line.startsWith(" ")).toBe(true);
  });
});

// Every expected string here is what Python Rich 9d8f9a3 prints for the same
// call at the same width, so a failure is a divergence from the reference.
describe("Console.print() justify places the block", () => {
  const print = (width: number, ...args: unknown[]): string => {
    const { console: c, chunks } = makeConsole({ width });
    c.print(...args);
    return captured(chunks);
  };

  // Rich joins a print's text items into one Text before it places it, so the
  // run is measured and drawn as the one text. Bytes are the reference's.
  it("places a run of several text items as one text", () => {
    expect(print(12, "hi", "there", { justify: "center" })).toBe("  hi there  \n");
    expect(print(12, "hi", 3, "yo", { justify: "center" })).toBe("  hi 3 yo   \n");
    expect(print(10, "a", "b", { sep: "\n", justify: "right" })).toBe("         a\n         b\n");
    expect(print(10, "hello", "world", { justify: "center" })).toBe("  hello   \n  world   \n");
  });

  it("sets a printed RichText by the print's options, not its own", () => {
    expect(print(12, new RichText("hi", { justify: "right" }))).toBe("hi\n");
  });

  it("places a renderable that is not text", () => {
    const table = () => new Table().addColumn("h");
    expect(print(16, table(), { justify: "center" }))
      .toBe("     ┏━━━┓      \n     ┃ h ┃      \n     ┡━━━┩      \n     └───┘      \n");
    expect(print(16, table(), { justify: "right" }))
      .toBe("           ┏━━━┓\n           ┃ h ┃\n           ┡━━━┩\n           └───┘\n");
    expect(print(16, table(), { justify: "left" }))
      .toBe("┏━━━┓           \n┃ h ┃           \n┡━━━┩           \n└───┘           \n");
    expect(print(16, Panel.fit("hi"), { justify: "center" }))
      .toBe("     ╭────╮     \n     │ hi │     \n     ╰────╯     \n");
  });

  it("places a multi-line string by its widest line, each line justified inside it", () => {
    expect(print(12, "hi\nhello", { justify: "center" })).toBe("    hi      \n   hello    \n");
    expect(print(12, "hi\nhello", { justify: "right" })).toBe("          hi\n       hello\n");
    expect(print(12, "hi\nhello", { justify: "left" })).toBe("hi          \nhello       \n");
  });

  it("does not justify an unbounded line, and still places its block", () => {
    expect(print(12, "hi\nhello", { overflow: "ignore", justify: "right" }))
      .toBe("       hi   \n       hello\n");
    expect(print(12, "hi\nhello", { overflow: "ignore", justify: "center" }))
      .toBe("   hi       \n   hello    \n");
    expect(print(12, "hi", { softWrap: true, justify: "right" })).toBe("          hi\n");
  });

  it("pads a short line to the width of a longer one the edge does not cut", () => {
    expect(print(12, "short\naaaa bbbb cccc dddd", { overflow: "ignore", crop: false, justify: "left" }))
      .toBe("short              \naaaa bbbb cccc dddd\n");
    expect(print(12, "short\naaaa bbbb cccc dddd", { overflow: "ignore", justify: "center" }))
      .toBe("short       \naaaa bbbb cc\n");
  });

  it("places each block of a mixed print on its own", () => {
    expect(print(12, "hi", new Table().addColumn("h"), "yo", { justify: "center" }))
      .toBe("     hi     \n   ┏━━━┓    \n   ┃ h ┃    \n   ┡━━━┩    \n   └───┘    \n     yo     \n");
  });

  it("places the line end with the text it ends, and closes the line", () => {
    expect(print(12, "hi", { justify: "center", end: "!" })).toBe("    hi!     \n");
    expect(print(12, "hi", { justify: "center", end: "" })).toBe("     hi     \n");
  });

  it("places a wrapped paragraph that fills the width", () => {
    expect(print(12, "aaaa bbbb cccc dddd", { justify: "center" })).toBe(" aaaa bbbb  \n cccc dddd  \n");
  });

  // Rich's cells and styles; the bytes differ only where rich-js writes the
  // three same-styled runs of a line as one.
  it("styles the padding with the line and never the break", () => {
    const { console: c, chunks } = makeConsole({ width: 12, colorSystem: "truecolor" });
    c.print("hi\nyo", { justify: "center", style: "on blue" });
    // Python Rich 9d8f9a3's bytes for the same call.
    expect(captured(chunks)).toBe(
      "\x1b[44m     \x1b[0m\x1b[44mhi\x1b[0m\x1b[44m     \x1b[0m\n\x1b[44m     \x1b[0m\x1b[44myo\x1b[0m\x1b[44m     \x1b[0m\n",
    );
  });
});

// --- Overflow modes ---

describe("Console.print() overflow modes", () => {
  it("fold: excess characters wrap to next line", () => {
    const { console: c, chunks } = makeConsole({ width: 10, markup: false });
    c.print("ABCDEFGHIJKLMNOP", { overflow: "fold" });
    const output = captured(chunks);
    expect(output).toContain("ABCDEFGHIJ");
  });

  it("crop: truncate at line end", () => {
    const { console: c, chunks } = makeConsole({ width: 10, markup: false });
    c.print("ABCDEFGHIJKLMNOP", { overflow: "crop" });
    const output = captured(chunks);
    // Cropped output should not contain the full string
    expect(output).not.toContain("ABCDEFGHIJKLMNOP");
  });

  it("ellipsis: truncate with ellipsis character at line end", () => {
    const { console: c, chunks } = makeConsole({ width: 10, markup: false });
    c.print("ABCDEFGHIJKLMNOP", { overflow: "ellipsis" });
    const output = captured(chunks);
    // Implementation uses Unicode ellipsis character
    expect(output).toContain("\u2026");
  });
});

// --- Soft Wrapping ---

describe("Console.print() soft wrapping", () => {
  it("softWrap disables word wrapping", () => {
    const { console: c, chunks } = makeConsole({ width: 10, markup: false });
    const longText = "This is a very long line that should not be wrapped";
    c.print(longText, { softWrap: true });
    const output = captured(chunks);
    expect(output).toContain(longText);
  });

  it("wraps text holding glyphs of several code points, each line within the width", () => {
    const { console: c, chunks } = makeConsole({ width: 6, markup: false });
    c.print("warn ⚠️ ok ⚠️ done ⚠️ x");
    const lines = captured(chunks).split("\n").slice(0, -1);
    expect(lines.map((l) => cellLen(l)).every((w) => w <= 6), JSON.stringify(lines)).toBe(true);
    expect(lines.join("").split("⚠️")).toHaveLength(4);
  });

  it("breaks at a soft hyphen, with no hyphen where none fits", () => {
    const { console: c, chunks } = makeConsole({ width: 5, markup: false });
    c.print("hello\u00ADworld", { overflow: "fold" });
    expect(captured(chunks)).toBe("hello\nworld\n");
  });

  it("folds glyphs of several code points without losing the glyphs after them", () => {
    const { console: c, chunks } = makeConsole({ width: 2, markup: false });
    c.print("👍🏽a漢👨‍👩‍👧字", { overflow: "fold" });
    expect(captured(chunks).split("\n").map((l) => l.trimEnd())).toEqual(["👍🏽", "a", "漢", "👨‍👩‍👧", "字", ""]);
  });
});

// --- Cropping and overflow "ignore" ---

// Every expected string here is what Python Rich 9d8f9a3 prints for the same
// call at the same width, so a failure is a divergence from the reference.
describe("Console.print() crop and overflow ignore", () => {
  const print = (width: number, ...args: unknown[]): string => {
    const { console: c, chunks } = makeConsole({ width });
    c.print(...args);
    return captured(chunks);
  };
  const tooWide: Renderable = {
    *render() {
      yield new Segment("x".repeat(20));
      yield Segment.line();
      yield new Segment("yy");
    },
  };
  const firstLine = (output: string): string => output.split("\n")[0]!;

  it("ignore does not wrap the line, and the crop cuts it at the edge", () => {
    expect(print(12, "aaaa bbbb cccc dddd", { overflow: "ignore" })).toBe("aaaa bbbb cc\n");
  });

  it("ignore with crop off leaves the line at its full width", () => {
    expect(print(12, "aaaa bbbb cccc dddd", { overflow: "ignore", crop: false }))
      .toBe("aaaa bbbb cccc dddd\n");
  });

  it("crops each line of a multi-line string on its own", () => {
    expect(print(12, "aaaa bbbb cccc dddd\nshort", { overflow: "ignore" }))
      .toBe("aaaa bbbb cc\nshort\n");
  });

  it("still justifies a line that fits", () => {
    expect(print(12, "hi", { overflow: "ignore", justify: "right" })).toBe("          hi\n");
  });

  it("crops whatever a renderable draws past the console width", () => {
    expect(firstLine(print(12, tooWide, { crop: true }))).toBe("x".repeat(12));
    expect(firstLine(print(12, tooWide, { crop: false }))).toBe("x".repeat(20));
  });

  it("leaves a space where the edge cuts through a wide glyph", () => {
    expect(print(11, "日本語日本語日本語", { overflow: "ignore" })).toBe("日本語日本 \n");
  });

  it("crops the line-end along with the line it ends", () => {
    expect(print(12, "aaaa bbbb cccc dddd", { overflow: "ignore", end: " ZZZ " }))
      .toBe("aaaa bbbb cc");
  });

  it("soft wrap with a named overflow still cuts the unwrapped line at the width", () => {
    expect(print(12, "aaaa bbbb cccc dddd", { softWrap: true, overflow: "fold" })).toBe("aaaa bbbb cc\n");
    expect(print(12, "aaaa bbbb cccc dddd", { softWrap: true, overflow: "ellipsis" })).toBe("aaaa bbbb c…\n");
  });

  it("soft wrap with a named overflow justifies the line", () => {
    expect(print(12, "hi", { softWrap: true, overflow: "fold", justify: "right" })).toBe("          hi\n");
  });

  it("soft wrap leaves the line whole even when crop is asked for", () => {
    expect(print(12, "aaaa bbbb cccc dddd", { softWrap: true, crop: true }))
      .toBe("aaaa bbbb cccc dddd\n");
  });

  it("keeps each span's style up to the edge", () => {
    const { console: c, chunks } = makeConsole({ width: 12, colorSystem: "truecolor" });
    c.print("[red]aaaa bbbb[/] [blue]cccc dddd[/]", { overflow: "ignore" });
    expect(captured(chunks)).toBe("\x1b[31maaaa bbbb\x1b[0m \x1b[34mcc\x1b[0m\n");
  });

  it("lets a container's content run to the container's own edge", () => {
    const lines = print(16, new Panel("aaaa bbbb cccc dddd eeee"), { overflow: "ignore" }).split("\n");
    expect(lines.slice(0, 3)).toEqual([
      "╭──────────────╮",
      "│ aaaa bbbb cc │",
      "╰──────────────╯",
    ]);
  });
});

// --- Line ends ---

// `end` belongs to text, and a renderable ends its own lines. Every expected
// string here is what Python Rich 15.0.0 prints for the same call, except where
// a test says otherwise; recording is checked beside stdout because a line end
// that reached the terminal and not the recording joins prints in an export.
describe("Console.print() line ends", () => {
  const panel = (): Panel => new Panel("x", { width: 5 });
  const PANEL = "╭───╮\n│ x │\n╰───╯\n";
  const printed = (...calls: unknown[][]): { out: string; text: string; html: string } => {
    const { console: c, chunks } = makeConsole({ width: 20, record: true });
    for (const args of calls) c.print(...args);
    const out = captured(chunks);
    return { out, text: c.exportText({ clear: false }), html: c.exportHtml() };
  };

  it("stacks two printed panels with no blank line between them", () => {
    const { out, text, html } = printed([panel()], [panel()]);
    expect(out).toBe(PANEL + PANEL);
    expect(text).toBe(PANEL + PANEL);
    expect(html).toMatch(/╯<\/span>\n<span[^>]*>╭/);
  });

  it("ends a printed table or rule with exactly one line break", () => {
    const table = new Table().addColumn("h").addRow("v");
    expect(printed([table]).out).toBe("┏━━━┓\n┃ h ┃\n┡━━━┩\n│ v │\n└───┘\n");
    expect(printed([new Rule()]).out).toBe("─".repeat(20) + "\n");
  });

  it("keeps a string's trailing line break as a line of its own", () => {
    expect(printed(["a\n"]).out).toBe("a\n\n");
  });

  it("ends the text before a renderable and starts the text after it on a new line", () => {
    const { out, text } = printed(["a", panel(), "b"]);
    expect(out).toBe(`a\n${PANEL}b\n`);
    expect(text).toBe(`a\n${PANEL}b\n`);
  });

  it("does not put end after a renderable", () => {
    expect(printed([panel(), { end: "!!" }]).out).toBe(PANEL);
  });

  it("does not put sep between renderables", () => {
    expect(printed([panel(), panel(), { sep: "|" }]).out).toBe(PANEL + PANEL);
  });

  it("joins RichText, strings and scalars as one line", () => {
    expect(printed([new RichText("a"), "b", 1]).out).toBe("a b 1\n");
  });

  // The line structure is Python Rich fc41075a's for the same call; each value
  // is spelled as this port's `Pretty` spells it, `{ x: 1 }` for `{'x': 1}`.
  it("gives a container lines of its own between two strings", () => {
    expect(printed(["a", { x: 1 }, "b"]).out).toBe("a\n{ x: 1 }\nb\n");
    expect(printed(["x =", [1, 2], "y =", 99]).out).toBe("x =\n[1, 2]\ny = 99\n");
    expect(printed(["a", new Map([[1, 2]]), new Set([3]), "b"]).out).toBe("a\nMap { 1 => 2 }\nSet { 3 }\nb\n");
  });

  it("gives an empty container lines of its own", () => {
    expect(printed(["a", [], "b"]).out).toBe("a\n[]\nb\n");
  });

  it("starts an expanded container at the start of a line", () => {
    const { out } = printed(["a", { k: "vvvv", j: [0, 1, 2] }, "b"]);
    expect(out).toBe('a\n{\n    k: "vvvv",\n    j: [0, 1, 2]\n}\nb\n');
  });

  it("does not put sep beside a container", () => {
    expect(printed([{ x: 1 }, "b", { sep: "-" }]).out).toBe("{ x: 1 }\nb\n");
  });

  it("keeps an object that describes itself in the line", () => {
    expect(printed(["a", { toString: () => "T" }, "b"]).out).toBe("a T b\n");
  });

  // The reference prints an object it cannot look inside as its repr, inline.
  it("keeps an object whose contents are out of reach in the line, named by its kind", () => {
    const { console: c, chunks } = makeConsole({ width: 80 });
    c.print("waiting on", new Promise(() => {}), "done");
    c.print("a", new WeakMap(), new WeakSet(), "b");
    expect(captured(chunks)).toBe(
      "waiting on Promise {} done\n" +
      "a WeakMap {} WeakSet {} b\n",
    );
  });

  it("uses the print's end, not a RichText argument's own", () => {
    expect(printed(["a", new RichText(""), "b"]).out).toBe("a  b\n");
    expect(printed([new RichText("")]).out).toBe("\n");
    expect(printed([new RichText("a", { end: "!" }), "b"]).out).toBe("a b\n");
  });

  it("leaves a printed RichText's own end as the caller set it", () => {
    const text = new RichText("a", { end: "!" });
    printed([text]);
    expect(text.end).toBe("!");
  });

  it("prints a bare line break when given nothing", () => {
    expect(printed([]).out).toBe("\n");
  });

  it("carries on at the start of a line after text ended with end: \"\"", () => {
    expect(printed(["a", { end: "" }], [panel()]).out).toBe(`a${PANEL}`);
  });

  // Both against the reference's bytes: placed, the break before the empty
  // end still leaves an empty line in the block.
  it("adds no line break to text that ends in its own under end: \"\"", () => {
    expect(printed(["a\n", { end: "" }], ["b"]).out).toBe("a\nb\n");
    expect(printed(["a\n", { end: "", justify: "center" }], ["b"]).out).toBe(
      `${" ".repeat(9)}a${" ".repeat(10)}\n${" ".repeat(20)}\nb\n`,
    );
  });

  // Not the reference: Python Rich leaves a renderable's unclosed last line
  // open, and the next print runs on after it. Here a renderable occupies whole
  // lines whatever it yields, so the next print — and the export — starts clean.
  it("closes the last line of a renderable that left it open", () => {
    const open: Renderable = {
      *render() {
        yield new Segment("xy");
      },
    };
    const { out, text } = printed([open], ["z"]);
    expect(out).toBe("xy\nz\n");
    expect(text).toBe("xy\nz\n");
  });

  it("does not style a renderable's line breaks", () => {
    const { console: c, chunks } = makeConsole({ width: 20, colorSystem: "truecolor" });
    c.print(panel(), { style: "red" });
    const lines = captured(chunks).split("\n");
    expect(lines.pop()).toBe("");
    expect(lines).toHaveLength(3);
    for (const line of lines) expect(line).toMatch(/^\x1b\[31m.*\x1b\[0m$/);
  });
});

// --- Console.log() ---

describe("Console.log()", () => {
  // Every test here but the first reads this clock, so each can state the
  // whole row rather than matching around a stamp it cannot know.
  const clock = { getDatetime: () => new Date(2026, 8, 30, 9, 5, 7) };
  const TIME = "[09:05:07] ";

  // Local 24-hour time whatever the machine's locale, as the reference's `%X`
  // prints it, read from the console's clock once per call.
  it("stamps each row with the time its clock reads", () => {
    let now = new Date(2026, 8, 30, 9, 5, 7);
    const { console: c, chunks } = makeConsole({ width: 40, markup: false, getDatetime: () => now });
    c.log("Hello");
    now = new Date(2026, 8, 30, 21, 45, 0);
    c.log("again");
    expect(captured(chunks)).toBe("[09:05:07] Hello\n[21:45:00] again\n");
  });

  // The reference's `omit_repeated_times`: a stamp that reads as the previous
  // row's is left blank at its width, and a stamp that differs prints again.
  it("leaves the time blank on a row whose time reads as the previous row's", () => {
    let now = new Date(2026, 8, 30, 9, 5, 7, 100);
    const { console: c, chunks } = makeConsole({ width: 40, markup: false, getDatetime: () => now });
    c.log("one");
    now = new Date(2026, 8, 30, 9, 5, 7, 900);
    c.log("two");
    now = new Date(2026, 8, 30, 9, 5, 8);
    c.log("three");
    c.log("four");
    const pad = " ".repeat(TIME.length);
    expect(captured(chunks)).toBe(`${TIME}one\n${pad}two\n[09:05:08] three\n${pad}four\n`);
  });

  it("stamps the row after a log that threw, since that log printed no time", () => {
    const { console: c, chunks } = makeConsole({ width: 40, ...clock });
    expect(() => c.log("[/bold] bad")).toThrow();
    c.log("next");
    expect(captured(chunks)).toBe(`${TIME}next\n`);
  });

  it("throws on a clock that reads an invalid date", () => {
    const { console: c, chunks } = makeConsole({ width: 40, getDatetime: () => new Date(Number.NaN) });
    expect(() => c.log("Hello")).toThrow(RangeError);
    expect(chunks).toEqual([]);
  });

  // The time is a column, as in the reference's `LogRender`: a container is a
  // block in `print`, and here it sits beside the time rather than below it.
  it("draws what print would beside the time, in the width that is left", () => {
    const { console: c, chunks } = makeConsole({ width: 40, markup: false, highlight: false, ...clock });
    c.log("user", { userId: 42, action: "login" }, "done");
    const pad = " ".repeat(TIME.length);
    expect(captured(chunks)).toBe(
      `${TIME}user\n` +
      `${pad}{\n` +
      `${pad}    userId: 42,\n` +
      `${pad}    action: "login"\n` +
      `${pad}}\n` +
      `${pad}done\n`,
    );
  });

  it("gives up the time's cells before the content's in a console narrower than the time", () => {
    const { console: c, chunks } = makeConsole({ width: 8, markup: false, highlight: false, ...clock });
    c.log("hello");
    // The content column is one cell wide, and all of the content reaches it.
    const pad = " ".repeat(7);
    expect(captured(chunks)).toBe(`[09:05:h\n${pad}e\n${pad}l\n${pad}l\n${pad}o\n`);
  });

  it("closes its row whatever end leaves open, and never splits a row with the column", () => {
    const { console: c, chunks } = makeConsole({ width: 40, markup: false, highlight: false, ...clock });
    c.log("a", [1], { end: "" });
    c.log("b");
    const pad = " ".repeat(TIME.length);
    expect(captured(chunks)).toBe(`${TIME}a[1]\n${pad}b\n`);
  });

  it("draws the time on a row of its own when the content draws no lines", () => {
    const { console: c, chunks } = makeConsole({ width: 40, ...clock });
    const nothing: Renderable = { *render() {} };
    c.log(nothing);
    expect(captured(chunks)).toBe(`${TIME}\n`);
  });

  it("gives the time and its column the console's base style", () => {
    const { console: c, chunks } = makeConsole({ width: 40, colorSystem: "ansi", style: "on blue", ...clock });
    c.log("a", [1]);
    // Two rows — the time beside `a`, then the column's blank beside `[1]` —
    // and each opens on the blue background before any of its cells.
    const rows = captured(chunks).split("\n").slice(0, -1);
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row).toMatch(/^\x1b\[(?:[0-9;]*;)?44[;m]/);
  });
});

// --- Console.rule() ---

describe("Console.rule()", () => {
  it("draws a horizontal rule", () => {
    const { console: c, chunks } = makeConsole({ width: 40 });
    c.rule();
    const output = captured(chunks);
    // Rule should produce output spanning near the terminal width
    expect(output.length).toBeGreaterThan(10);
  });

  it("draws a rule with a title", () => {
    const { console: c, chunks } = makeConsole({ width: 40 });
    c.rule("Title");
    const output = captured(chunks);
    expect(output).toContain("Title");
    expect(output.length).toBeGreaterThan(10);
  });

  it("accepts a style option", () => {
    // Should not throw
    const { console: c, chunks } = makeConsole({ width: 40 });
    c.rule("Test", { style: "bold" });
    const output = captured(chunks);
    expect(output).toContain("Test");
  });

  it("accepts an align option", () => {
    const { console: c, chunks } = makeConsole({ width: 40 });
    c.rule("Left", { align: "left" });
    const output = captured(chunks);
    expect(output).toContain("Left");
  });
});

// --- Console.printJson() ---

// Every expected literal here is what Python Rich 9d8f9a3's `print_json` prints
// for the same call at the same width.
describe("Console.printJson()", () => {
  const printJson = (
    overrides: ConsoleOptions,
    ...args: Parameters<Console["printJson"]>
  ): string => {
    const { console: c, chunks } = makeConsole(overrides);
    c.printJson(...args);
    return captured(chunks);
  };

  it("parses a JSON string and re-indents it", () => {
    expect(printJson({}, '{"a": [1, 2]}', { indent: 4 }))
      .toBe('{\n    "a": [\n        1,\n        2\n    ]\n}\n');
  });

  it("sorts keys at every depth, including objects inside arrays", () => {
    const data = { z: { b: 1, a: [{ d: 1, c: 2 }] }, a: true };
    expect(printJson({}, data, { sortKeys: true })).toBe(
      '{\n  "a": true,\n  "z": {\n    "a": [\n      {\n        "c": 2,\n        "d": 1\n      }\n    ],\n    "b": 1\n  }\n}\n',
    );
  });

  // Pinned against Rich 9d8f9a3's bytes for the same call: `Console(file=buf,
  // force_terminal=True, color_system="truecolor").print_json(...)`, run from
  // a checkout the way markup-grammar.test.ts's header runs its golden.
  it("highlights braces, keys and strings with the theme's json styles", () => {
    expect(printJson({ colorSystem: "truecolor" }, '{"key": "value"}')).toBe(
      '\x1b[1m{\x1b[0m\n  \x1b[1;34m"key"\x1b[0m: \x1b[32m"value"\x1b[0m\n\x1b[1m}\x1b[0m\n',
    );
  });

  it("highlights numbers, booleans, null and strings inside arrays with the theme's json styles", () => {
    expect(printJson({ colorSystem: "truecolor" }, { n: 1.5, t: true, f: false, z: null, a: ["s"] })).toBe(
      '\x1b[1m{\x1b[0m\n' +
        '  \x1b[1;34m"n"\x1b[0m: \x1b[1;36m1.5\x1b[0m,\n' +
        '  \x1b[1;34m"t"\x1b[0m: \x1b[3;92mtrue\x1b[0m,\n' +
        '  \x1b[1;34m"f"\x1b[0m: \x1b[3;91mfalse\x1b[0m,\n' +
        '  \x1b[1;34m"z"\x1b[0m: \x1b[3;35mnull\x1b[0m,\n' +
        '  \x1b[1;34m"a"\x1b[0m: \x1b[1m[\x1b[0m\n' +
        '    \x1b[32m"s"\x1b[0m\n' +
        '  \x1b[1m]\x1b[0m\n' +
        '\x1b[1m}\x1b[0m\n',
    );
  });

  it("prints plain text when highlight is off", () => {
    expect(printJson({ colorSystem: "truecolor" }, '{"key": "value"}', { highlight: false }))
      .toBe('{\n  "key": "value"\n}\n');
  });

  it("keeps a line wider than the console whole, neither wrapped nor cropped", () => {
    expect(printJson({ width: 20 }, { key: "a value that is much longer than twenty cells" }))
      .toBe('{\n  "key": "a value that is much longer than twenty cells"\n}\n');
  });
});

// --- Console.options ---

describe("Console.options", () => {
  it("returns RenderOptions with maxWidth matching console width", () => {
    const c = new Console({ width: 60 });
    const opts = c.options;
    expect(opts.maxWidth).toBe(60);
  });

  it("includes isTerminal in render options", () => {
    const { stream } = makeStream();
    const c = new Console({ file: stream, width: 80 });
    expect(c.options.isTerminal).toBe(false);
  });

  // What each renderable draws under the switch is
  // test/renderables/ascii-only.test.ts; this is only that print carries it.
  function printFramed(overrides: ConsoleOptions): string {
    const { console: c, chunks } = makeConsole(overrides);
    c.print(new Panel("boxed"));
    return captured(chunks);
  }

  it("writes only ASCII when asciiOnly is set", () => {
    expect(printFramed({ asciiOnly: true })).toMatch(/^[\x00-\x7f]*$/);
  });

  it("draws line-drawing glyphs by default", () => {
    expect(printFramed({})).toMatch(/[^\x00-\x7f]/);
  });
});

// --- Console style (base style applied to all output) ---

describe("Console base style", () => {
  it("applies base style to all printed output", () => {
    const { console: c, chunks } = makeConsole({
      style: "bold",
      colorSystem: "truecolor",
    });
    c.print("Hello");
    const output = captured(chunks);
    // With truecolor and bold base style, output should contain ANSI bold code
    expect(output).toMatch(/\x1b\[/);
    expect(output).toContain("Hello");
  });

  it("base style can be a Style object", () => {
    const style = Style.parse("italic");
    const { console: c, chunks } = makeConsole({
      style,
      colorSystem: "truecolor",
    });
    c.print("Hello");
    const output = captured(chunks);
    expect(output).toContain("Hello");
  });
});

// --- Record and Export ---

describe("Console record and export", () => {
  it("records output when record:true and exports as text", () => {
    const { console: c } = makeConsole({ record: true });
    c.print("Hello World");
    const exported = c.exportText();
    expect(exported).toContain("Hello World");
  });

  it("does not record when record:false", () => {
    const { console: c } = makeConsole({ record: false });
    c.print("Hello World");
    const exported = c.exportText();
    expect(exported).toBe("");
  });

  it("exportText() flushes buffer by default", () => {
    // Spec: buffer is flushed on export unless clear: false
    const { console: c } = makeConsole({ record: true });
    c.print("First");
    const exported1 = c.exportText();
    expect(exported1).toContain("First");
    // Buffer cleared — second export returns empty
    const exported2 = c.exportText();
    expect(exported2).toBe("");
  });

  it("exportText({ clear: false }) retains buffer", () => {
    // Spec: buffer is flushed on export unless clear: false
    const { console: c } = makeConsole({ record: true });
    c.print("First");
    c.exportText({ clear: false });
    // Buffer retained — second export still has content
    const exported2 = c.exportText();
    expect(exported2).toContain("First");
  });

  it("exportHtml() returns HTML containing the recorded text", () => {
    const { console: c } = makeConsole({ record: true });
    c.print("Hello World");
    const html = c.exportHtml();
    expect(html).toContain("Hello World");
    expect(html.toLowerCase()).toContain("<!doctype html>");
  });

  it("exportHtml() flushes buffer by default", () => {
    const { console: c } = makeConsole({ record: true });
    c.print("First");
    c.exportHtml();
    const html2 = c.exportHtml();
    expect(html2).not.toContain("First");
  });

  it("exportHtml({ clear: false }) retains buffer", () => {
    const { console: c } = makeConsole({ record: true });
    c.print("First");
    c.exportHtml({ clear: false });
    const html2 = c.exportHtml();
    expect(html2).toContain("First");
  });

  it("exportText preserves line breaks between prints", () => {
    // The print() end ("\n" by default) must survive recording so
    // consecutive prints don't run together in the export. [LAW:single-enforcer]
    const { console: c } = makeConsole({ record: true });
    c.print("first row");
    c.print("second row");
    expect(c.exportText()).toBe("first row\nsecond row\n");
  });

  it("exportHtml preserves line breaks between prints", () => {
    const { console: c } = makeConsole({ record: true });
    c.print("first row");
    c.print("second row");
    const html = c.exportHtml();
    // The newlines land inside the <pre> block which preserves whitespace.
    expect(html).toMatch(/first row<\/span>\n<span[^>]*>second row</);
  });

  it("saveText() writes plain text to a file", async () => {
    const { mkdtempSync, rmSync } = await import("fs");
    const { tmpdir } = await import("os");
    const { join } = await import("path");
    const { readFileSync } = await import("fs");
    const { saveText } = await import("../../src/node/save.js");
    const dir = mkdtempSync(join(tmpdir(), "rich-test-"));
    const path = join(dir, "out.txt");
    try {
      const { console: c } = makeConsole({ record: true });
      c.print("Saved text");
      saveText(c, path);
      const content = readFileSync(path, "utf-8");
      expect(content).toContain("Saved text");
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("saveHtml() writes HTML to a file", async () => {
    const { mkdtempSync, rmSync } = await import("fs");
    const { tmpdir } = await import("os");
    const { join } = await import("path");
    const { readFileSync } = await import("fs");
    const { saveHtml } = await import("../../src/node/save.js");
    const dir = mkdtempSync(join(tmpdir(), "rich-test-"));
    const path = join(dir, "out.html");
    try {
      const { console: c } = makeConsole({ record: true });
      c.print("Saved HTML");
      saveHtml(c, path);
      const content = readFileSync(path, "utf-8");
      expect(content).toContain("Saved HTML");
      expect(content.toLowerCase()).toContain("<!doctype html>");
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("saveSvg() writes exactly what exportSvg() returns", async () => {
    const { mkdtempSync, readFileSync, rmSync } = await import("fs");
    const { tmpdir } = await import("os");
    const { join } = await import("path");
    const { saveSvg } = await import("../../src/node/save.js");
    const dir = mkdtempSync(join(tmpdir(), "rich-test-"));
    const path = join(dir, "out.svg");
    try {
      const { console: c } = makeConsole({ record: true });
      c.print("[bold red]Saved[/] SVG");
      const options = { theme: SVG_EXPORT_THEME, title: "saved" };
      const expected = c.exportSvg({ ...options, clear: false });
      saveSvg(c, path, options);
      expect(readFileSync(path, "utf-8")).toBe(expected);
      // saveSvg forwards `clear`, whose default empties the recording.
      expect(c.exportSvg({ ...options, clear: false })).not.toBe(expected);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

// --- Terminal Detection ---

describe("Console terminal detection", () => {
  it("isTerminal is false for non-TTY output", () => {
    const { stream } = makeStream();
    const c = new Console({ file: stream, width: 80 });
    expect(c.isTerminal).toBe(false);
  });

  it("forceTerminal overrides TTY detection", () => {
    const { stream } = makeStream();
    const c = new Console({ file: stream, width: 80, forceTerminal: true });
    expect(c.isTerminal).toBe(true);
  });

  it("a WINDOWS console writes truecolor styles in the slot its own sixteen draw nearest", () => {
    // xterm's defaults would put both in bright slots: 93 and 104.
    const { console: c, chunks } = makeConsole({ colorSystem: ColorDepth.WINDOWS, forceTerminal: true });
    c.print("[#ff8700 on #0037da]x[/]");
    const codes = [...captured(chunks).matchAll(/\x1b\[([\d;]*)m/g)].flatMap((m) => m[1]!.split(";"));
    expect(codes).toEqual(expect.arrayContaining(["33", "44"]));
    expect(codes.filter((code) => !/^(0|3[0-7]|4[0-7]|9[0-7]|10[0-7])$/.test(code))).toEqual([]);
  });

  it("null colorSystem strips ANSI codes from output", () => {
    const { console: c, chunks } = makeConsole({ colorSystem: null });
    c.print("[bold red]Hello[/bold red]");
    const output = captured(chunks);
    // No ANSI escape sequences should appear
    expect(output).not.toMatch(/\x1b\[/);
    expect(output).toContain("Hello");
  });
});

// --- Capture ---

describe("Console capture", () => {
  it("endCapture returns text printed between begin/end", () => {
    // [LAW:behavior-not-structure] Asserts the contract: capture round-trip
    // returns what was printed. Replaces the dead-code state where the buffer
    // was never appended to (rich-demo-site-pek.6).
    const { console: c } = makeConsole();
    c.beginCapture();
    c.print("captured");
    const captured = c.endCapture();
    expect(captured).toContain("captured");
  });

  it("redirects: target sink does not receive output during capture", () => {
    // [LAW:one-source-of-truth] Matches Python Rich's redirect semantics.
    // "Capture" means redirect, not tee — the file/terminal does not also
    // receive the output during the capture window.
    const { console: c, chunks } = makeConsole();
    c.beginCapture();
    c.print("hidden");
    c.endCapture();
    expect(captured(chunks)).not.toContain("hidden");
  });

  it("after endCapture, subsequent prints reach the target", () => {
    // [LAW:types-are-the-program] The string|null discriminator returns the
    // sink to the terminal target once capture ends; no leak across boundary.
    const { console: c, chunks } = makeConsole();
    c.beginCapture();
    c.print("inside");
    c.endCapture();
    c.print("after");
    expect(captured(chunks)).toContain("after");
    expect(captured(chunks)).not.toContain("inside");
  });

  it("endCapture without beginCapture returns empty string", () => {
    const { console: c } = makeConsole();
    expect(c.endCapture()).toBe("");
  });

  it("nested-style sequential capture sessions are independent", () => {
    const { console: c } = makeConsole();
    c.beginCapture();
    c.print("first");
    const a = c.endCapture();
    c.beginCapture();
    c.print("second");
    const b = c.endCapture();
    expect(a).toContain("first");
    expect(a).not.toContain("second");
    expect(b).toContain("second");
    expect(b).not.toContain("first");
  });
});

// --- File/Error Output ---

describe("Console file/error output", () => {
  it("writes to custom file stream", () => {
    const { chunks, stream } = makeStream();
    const c = new Console({ file: stream, width: 80, colorSystem: null });
    c.print("File output");
    expect(captured(chunks)).toContain("File output");
  });

  it("stderr option selects stderr output target", () => {
    const host = makeEnvironment();
    const c = new Console({
      stderr: true,
      environment: host.environment,
      width: 80,
      colorSystem: null,
    });
    c.print("Diagnostic");
    expect(captured(host.stderr.chunks)).toContain("Diagnostic");
    expect(captured(host.stdout.chunks)).toBe("");
  });
});

// --- Environment Injection ---

// A `ConsoleEnvironment` standing in for the ambient `process`: two writable
// streams whose TTY-ness and dimensions the test chooses, plus an env map.
function makeStreamOf(props: {
  isTTY?: boolean;
  columns?: number;
  rows?: number;
}): ConsoleStream & { chunks: string[] } {
  const chunks: string[] = [];
  return {
    ...props,
    chunks,
    write(data: string | Uint8Array) {
      chunks.push(String(data));
      return true;
    },
  };
}

function makeEnvironment(
  overrides: {
    env?: Env;
    stdout?: { isTTY?: boolean; columns?: number; rows?: number };
    stderr?: { isTTY?: boolean; columns?: number; rows?: number };
  } = {},
): {
  environment: ConsoleEnvironment;
  stdout: ConsoleStream & { chunks: string[] };
  stderr: ConsoleStream & { chunks: string[] };
} {
  const stdout = makeStreamOf(overrides.stdout ?? {});
  const stderr = makeStreamOf(overrides.stderr ?? {});
  return {
    environment: { env: overrides.env ?? {}, stdout, stderr },
    stdout,
    stderr,
  };
}

describe("Console environment injection", () => {
  it("drives size, TTY status, and output from the injected environment", () => {
    const host = makeEnvironment({
      stdout: { isTTY: true, columns: 120, rows: 40 },
    });
    const c = new Console({ environment: host.environment, colorSystem: null });

    expect(c.size).toEqual({ width: 120, height: 40 });
    expect(c.isTerminal).toBe(true);
    c.print("Hello");
    expect(captured(host.stdout.chunks)).toContain("Hello");
  });

  it("takes size from the stream the console is bound to", () => {
    const host = makeEnvironment({
      stdout: { columns: 80, rows: 24 },
      stderr: { columns: 200, rows: 50 },
    });
    const options = { environment: host.environment, colorSystem: null };

    expect(new Console(options).size).toEqual({ width: 80, height: 24 });
    expect(new Console({ ...options, stderr: true }).size).toEqual({
      width: 200,
      height: 50,
    });
  });

  it("takes TTY status from the stream the console is bound to", () => {
    const host = makeEnvironment({
      stdout: { isTTY: false },
      stderr: { isTTY: true },
    });
    const options = { environment: host.environment, colorSystem: null };

    expect(new Console(options).isTerminal).toBe(false);
    expect(new Console({ ...options, stderr: true }).isTerminal).toBe(true);
  });

  it("lets COLUMNS and LINES from the injected env override stream size", () => {
    const host = makeEnvironment({
      env: { COLUMNS: "100", LINES: "30" },
      stdout: { columns: 120, rows: 40 },
    });
    const c = new Console({ environment: host.environment, colorSystem: null });
    expect(c.size).toEqual({ width: 100, height: 30 });
  });

  it("resolves auto color detection against the injected env", () => {
    const host = makeEnvironment({
      env: { FORCE_COLOR: "3" },
      stdout: { isTTY: false },
    });
    const c = new Console({ environment: host.environment });
    expect(c.colorSystem).toBe(ColorDepth.TRUECOLOR);
  });

  it("falls back to 80x24 when the bound stream reports no dimensions", () => {
    const host = makeEnvironment();
    const c = new Console({ environment: host.environment, colorSystem: null });
    expect(c.size).toEqual({ width: 80, height: 24 });
  });

  it("reports a usable error when the environment has no streams", () => {
    // The browser shape: an env map and nowhere to write.
    const c = new Console({ environment: { env: {} }, colorSystem: null });
    expect(c.isTerminal).toBe(false);
    expect(() => c.print("nowhere")).toThrow(/no `file` provided/);
  });
});

describe("Console and Live hyperlinks", () => {
  // A hyperlink is not a color: NO_COLOR keeps links, a destination that takes
  // no escapes (no TTY, TERM=dumb) drops them, an explicit depth keeps them.
  const linked = "[link=https://example.com]go[/link]";
  const OSC8 = "\x1b]8;";
  const SGR = /\x1b\[[0-9;]*m/;
  const printed = (options: ConsoleOptions, env: Env, isTTY: boolean): string => {
    const host = makeEnvironment({ env, stdout: { isTTY } });
    new Console({ environment: host.environment, ...options }).print(linked);
    return host.stdout.chunks.join("");
  };
  const refreshed = (env: Env, isTTY: boolean, options: ConsoleOptions = {}): string => {
    const host = makeEnvironment({ env, stdout: { isTTY } });
    const live = new Live(new RichText("go", { style: new Style({ link: "https://example.com" }) }), {
      console: new Console({ environment: host.environment, ...options }),
      autoRefresh: false,
    });
    live.start();
    live.refresh();
    return host.stdout.chunks.join("");
  };

  it("NO_COLOR on a terminal keeps links and draws no SGR", () => {
    const out = printed({}, { NO_COLOR: "1", TERM: "xterm-256color" }, true);
    expect(out).toContain(OSC8);
    expect(out).not.toMatch(SGR);
  });

  it("a pipe and a TERM=dumb terminal get no links", () => {
    expect(printed({}, { TERM: "xterm-256color" }, false)).not.toContain(OSC8);
    expect(printed({}, { TERM: "dumb" }, true)).not.toContain(OSC8);
  });

  it("an explicit color depth keeps links on a file sink; hyperlinks: false drops them", () => {
    const keep = makeConsole({ colorSystem: "truecolor" });
    keep.console.print(linked);
    expect(keep.chunks.join("")).toContain(OSC8);
    const plain = makeConsole({ colorSystem: null, hyperlinks: false });
    plain.console.print(linked);
    expect(plain.chunks.join("")).toBe("go\n");
  });

  it("Live frames follow the console: links under NO_COLOR, none on a pipe", () => {
    expect(refreshed({ NO_COLOR: "1", TERM: "xterm-256color" }, true)).toContain(OSC8);
    expect(refreshed({ TERM: "xterm-256color" }, false)).not.toContain(OSC8);
  });

  it("Live frames follow the console's explicit hyperlinks: false on a terminal", () => {
    const out = refreshed({ TERM: "xterm-256color" }, true, { hyperlinks: false });
    expect(out).toContain("go");
    expect(out).not.toContain(OSC8);
  });

  // A terminal treats cells as one link when they share the URI AND the id, so
  // a link printed as several OSC 8 runs must repeat one id in every run.
  // The opens on each printed line, so a test pins which line each run is on.
  const opensByLine = (markup: string, width = 80): Osc8Sequence[][] => {
    const { console: c, chunks } = makeConsole({ colorSystem: "truecolor", width });
    c.print(markup);
    return captured(chunks)
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => osc8Sequences(line).filter((s) => s.uri !== ""));
  };

  it("an outer link keeps one id on both sides of a nested link, as Rich's does", () => {
    // Rich 15.0.0 emits x, y, x with the first and last ids equal; its ids are
    // counters, so only that equality carries over. Reproduce: print the markup
    // below through `Console(force_terminal=True).capture()` and repr the bytes.
    const lines = opensByLine("[link=x]a[link=y]b[/link]c[/link]");
    expect(lines.map((runs) => runs.map((s) => s.uri))).toEqual([["x", "y", "x"]]);
    const [before, , after] = lines[0]!;
    expect(before!.params).toMatch(/^id=./);
    expect(after!.params).toBe(before!.params);
  });

  it("a link a wrap splits across lines opens every line with the same id", () => {
    const lines = opensByLine("[link=https://wrap.example]alpha beta gamma[/link]", 6);
    expect(lines.map((runs) => runs.length)).toEqual([1, 1, 1]);
    const [first, ...rest] = lines.flat();
    expect(first!.params).toMatch(/^id=./);
    for (const run of rest) expect([run.uri, run.params]).toEqual([first!.uri, first!.params]);
  });
});

describe("Console style error reporting", () => {
  // Printed in a still host's frame: drawn at 0, as a frame-less print is, and a `Progress` made for that host in a frame of its own.
  function printed(item: unknown, options: ConsoleOptions = {}): string {
    const { console: c, chunks } = makeConsole({ colorSystem: "truecolor", ...options });
    c.print(item, { frame: STILL.frameNow() });
    return captured(chunks);
  }

  it("renders a misspelled style unstyled when no handler is given", () => {
    expect(printed("[bold rd]typo color[/]")).toBe(printed("typo color"));
  });

  it("renders the same bytes with a handler as without one", () => {
    const heard: string[] = [];
    const onStyleError = (_error: StyleSyntaxError, style: string) => void heard.push(style);
    expect(printed("[bold rd]typo color[/]", { onStyleError })).toBe(printed("typo color"));
    expect(heard).toEqual(["bold rd"]);
  });

  it("hands the handler the parse error and the whole offending style string", () => {
    const heard: Array<[StyleSyntaxError, string]> = [];
    printed("[notastyle]unknown[/]", { onStyleError: (error, style) => void heard.push([error, style]) });
    expect(heard).toHaveLength(1);
    const [[error, style]] = heard as [[StyleSyntaxError, string]];
    expect(error).toBeInstanceOf(StyleSyntaxError);
    expect(style).toBe("notastyle");
  });

  it("reports a name the console's theme does not define", () => {
    const heard: string[] = [];
    const text = new RichText("x", { style: "my.missing" });
    printed(text, { onStyleError: (_error, style) => void heard.push(style) });
    expect(heard).toEqual(["my.missing"]);
  });

  it("does not call the handler for styles that parse", () => {
    const heard: string[] = [];
    printed("[bold red]fine[/] [my.ok]named[/]", {
      theme: new Theme({ "my.ok": "italic" }),
      onStyleError: (_error, style) => void heard.push(style),
    });
    expect(heard).toEqual([]);
  });

  it("reports a style once per resolution, so each print reports it again", () => {
    const heard: string[] = [];
    const { console: c } = makeConsole({ onStyleError: (_error, style) => void heard.push(style) });
    const text = new RichText("x", { style: "notastyle" });
    c.print(text);
    c.print(text);
    expect(heard).toEqual(["notastyle", "notastyle"]);
  });

  it("fails the print when the handler throws", () => {
    const strict = (error: StyleSyntaxError) => {
      throw error;
    };
    expect(() => printed("[bold rd]typo color[/]", { onStyleError: strict })).toThrow(StyleSyntaxError);
  });

  it("reaches a style swallowed inside a nested renderable", () => {
    const heard: string[] = [];
    printed(new Panel(new RichText("inside", { style: "bold rd" })), { onStyleError: (_error, style) => void heard.push(style) });
    expect(heard).toEqual(["bold rd"]);
  });
});

// --- Theme resolution ---

// Each case prints a style name through a console whose theme defines it, and
// compares the bytes against a default console printing the definition itself.
// Byte equality says the name drew as the theme's style; the reference Rich
// 9d8f9a3 resolves every one of these through `console.get_style`.
describe("Console theme resolution", () => {
  /** The bytes one print writes, with color on. */
  // Printed in a still host's frame: drawn at 0, as a frame-less print is, and a `Progress` made for that host in a frame of its own.
  function printed(item: unknown, options: ConsoleOptions = {}): string {
    const { console: c, chunks } = makeConsole({ colorSystem: "truecolor", ...options });
    c.print(item, { frame: STILL.frameNow() });
    return captured(chunks);
  }

  it("styles a markup tag with a name the theme adds", () => {
    const theme = new Theme({ "my.header": "bold magenta" });
    const themed = printed("[my.header]Section One[/my.header]", { theme });
    expect(themed).toBe(printed("[bold magenta]Section One[/bold magenta]"));
    expect(themed).not.toBe(printed("Section One"));
  });

  it("styles a highlighted number with the theme's repr.number", () => {
    const theme = new Theme({ "repr.number": "bold red" });
    const themed = printed("42", { theme });
    expect(themed).toBe(printed("[bold red]42[/bold red]", { highlight: false }));
    expect(themed).not.toBe(printed("42"));
  });

  it("resolves a RegexHighlighter group name through the theme", () => {
    class RequestHighlighter extends RegexHighlighter {
      static override highlights = [/\b(?<method>GET|POST)\b/];
      static override baseStyle = "http.";
    }
    const theme = new Theme({ "http.method": "bold magenta" });
    expect(printed("GET /users", { theme, highlighter: new RequestHighlighter() })).toBe(
      printed("[bold magenta]GET[/bold magenta] /users", { highlight: false }),
    );
  });

  it("styles a table header with the theme's table.header", () => {
    const table = (options?: TableOptions) => new Table(options).addColumn("Name").addRow("Alice");
    const theme = new Theme({ "table.header": "bold magenta" });
    const themed = printed(table(), { theme });
    expect(themed).toBe(printed(table({ headerStyle: "bold magenta" })));
    expect(themed).not.toBe(printed(table()));
  });

  it("resolves a theme name inside a table cell", () => {
    const table = (cell: string) => new Table({ showHeader: false }).addRow(cell);
    const theme = new Theme({ "my.cell": "italic green" });
    expect(printed(table("[my.cell]x[/my.cell]"), { theme })).toBe(
      printed(table("[italic green]x[/italic green]")),
    );
  });

  it("resolves one renderable against each console's own theme", () => {
    const text = new RichText("42", { style: "repr.number" });
    const red = printed(text, { highlight: false, theme: new Theme({ "repr.number": "red" }) });
    const green = printed(text, { highlight: false, theme: new Theme({ "repr.number": "green" }) });
    expect(red).toBe(printed(new RichText("42", { style: "red" }), { highlight: false }));
    expect(green).toBe(printed(new RichText("42", { style: "green" }), { highlight: false }));
  });

  // Imported from the package barrel: this is the resolver a consumer's own
  // renderable reaches for, as Rich hands one `console.get_style`.
  it("resolves a name for a renderable that yields its own segments", () => {
    const dot = (style: (options: RenderOptions) => Style): Renderable => ({
      *render(options) {
        yield new Segment("●", style(options));
      },
    });
    const theme = new Theme({ "my.dot": "bold magenta" });
    expect(printed(dot((options) => getStyle(options, "my.dot")), { theme })).toBe(
      printed(dot(() => Style.parse("bold magenta"))),
    );
    expect(() => getStyle({ maxWidth: 1 }, "my.dot")).toThrow(StyleSyntaxError);
  });

  it("leaves repr.number unstyled under a theme that inherits nothing", () => {
    const theme = new Theme({}, { inherit: false });
    expect(printed("42", { theme })).toBe(printed("42", { highlight: false }));
  });

  it("throws when a table's header name is missing from a theme that inherits nothing", () => {
    const table = new Table().addColumn("Name").addRow("Alice");
    expect(() => printed(table, { theme: new Theme({}, { inherit: false }) })).toThrow(StyleSyntaxError);
  });

  /** A progress display with one task, drawn by `column`. */
  function progressOf(column: ProgressColumn): Progress {
    const progress = new Progress(column, { drawnBy: STILL });
    progress.addTask("task", { total: 100 });
    return progress;
  }

  // [LAW:dataflow-not-control-flow] Each row names a style name a renderable
  // draws with — a built-in default, or a name handed to its style option — and
  // every row takes the same assertion.
  const drawsWith: Array<{ label: string; name: string; make: (name: string) => Renderable }> = [
    { label: "Panel border", name: "my.border", make: (name) => new Panel("x", { borderStyle: name }) },
    { label: "Panel title", name: "my.title", make: (name) => new Panel("x", { title: "t", titleStyle: name }) },
    { label: "Rule", name: "my.rule", make: (name) => new Rule("t", { style: name }) },
    {
      label: "Tree guide",
      name: "my.guide",
      make: (name) => {
        const tree = new Tree("root", { guideStyle: name });
        tree.add("leaf");
        return tree;
      },
    },
    { label: "Padding", name: "my.pad", make: (name) => new Padding(new RichText("x"), 1, { style: name }) },
    { label: "Spinner", name: "my.spinner", make: (name) => new Spinner("dots", "load", { style: name }).at(0) },
    { label: "ProgressBar", name: "bar.complete", make: () => new ProgressBar({ total: 100, completed: 50 }) },
    { label: "TaskProgressColumn", name: "progress.percentage", make: () => progressOf(new TaskProgressColumn()) },
    { label: "TimeRemainingColumn", name: "progress.remaining", make: () => progressOf(new TimeRemainingColumn()) },
    { label: "TimeElapsedColumn", name: "progress.elapsed", make: () => progressOf(new TimeElapsedColumn()) },
    { label: "Markdown heading", name: "markdown.h1", make: () => new Markdown("# Title") },
    { label: "Markdown rule", name: "markdown.hr", make: () => new Markdown("---") },
    { label: "Markdown inline code", name: "markdown.code", make: () => new Markdown("run `ls`") },
    { label: "Markdown inlineCodeStyle", name: "my.code", make: (name) => new Markdown("run `ls`", { inlineCodeStyle: name }) },
    { label: "Markdown link", name: "markdown.link_url", make: () => new Markdown("[a](https://example.com)") },
    {
      label: "Markdown link text without hyperlinks",
      name: "markdown.link",
      make: () => new Markdown("[a](https://example.com)", { hyperlinks: false }),
    },
    { label: "Markdown kbd", name: "markdown.kbd", make: () => new Markdown("<kbd>k</kbd>") },
    { label: "Markdown bullet", name: "markdown.item.bullet", make: () => new Markdown("- a") },
    { label: "Markdown number", name: "markdown.item.number", make: () => new Markdown("1. a") },
    { label: "Markdown list item", name: "markdown.item", make: () => new Markdown("- a") },
    { label: "Markdown block quote", name: "markdown.block_quote", make: () => new Markdown("> a") },
    { label: "Markdown table border", name: "markdown.table.border", make: () => new Markdown("| a |\n|---|\n| 1 |") },
    { label: "Markdown table header", name: "markdown.table.header", make: () => new Markdown("| a |\n|---|\n| 1 |") },
    { label: "Traceback", name: "traceback.exc_type", make: () => new Traceback(new Error("boom")) },
    { label: "Syntax keyword", name: "syntax.keyword", make: () => new Syntax("return", "javascript") },
    { label: "Syntax line number", name: "syntax.line_number", make: () => new Syntax("x", "text", { lineNumbers: true }) },
    {
      label: "Syntax highlighted line number",
      name: "syntax.line_number.highlight",
      make: () => new Syntax("x", "text", { lineNumbers: true, highlightLines: new Set([1]) }),
    },
  ];

  /** Two truecolor foregrounds and the SGR parameters each is written as. */
  const COLORS = [
    ["#123456", "38;2;18;52;86"],
    ["#654321", "38;2;101;67;33"],
  ] as const;

  it.each(drawsWith)("$label takes $name from the console's theme", ({ name, make }) => {
    for (const [hex, sgr] of COLORS) {
      expect(printed(make(name), { theme: new Theme({ [name]: hex }) })).toContain(sgr);
    }
  });

  it("Status takes its style name from its console's theme", () => {
    for (const [hex, sgr] of COLORS) {
      const { console: c, chunks } = makeConsole({ colorSystem: "truecolor", forceTerminal: true, theme: new Theme({ "my.status": hex }) });
      const status = new Status("working", { console: c, spinnerStyle: "my.status" });
      status.start();
      status.update("working-message");
      status.stop();
      expect(captured(chunks)).toContain(sgr);
    }
  });

  it("styles what a console prints with a console style only its theme defines", () => {
    for (const [hex, sgr] of COLORS) {
      expect(printed("x", { style: "my.base", theme: new Theme({ "my.base": hex }) })).toContain(sgr);
    }
  });

  it("styles one print with a print style only its console's theme defines", () => {
    for (const [hex, sgr] of COLORS) {
      const { console: c, chunks } = makeConsole({ colorSystem: "truecolor", theme: new Theme({ "my.base": hex }) });
      c.print("x", { style: "my.base" });
      expect(captured(chunks)).toContain(sgr);
    }
  });

  it("counts and draws words highlighted with a name only its console's theme defines", () => {
    for (const [hex, sgr] of COLORS) {
      const text = new RichTextBuilder("the cat");
      expect(text.highlightWords(["cat"], "my.word")).toBe(1);
      expect(printed(text.finish(), { theme: new Theme({ "my.word": hex }) })).toContain(sgr);
    }
  });
});

// rich-embed-1r2m review: `print` runs a caller's `RichText` without copying
// it, so nothing on the way to the wire may change it.
describe("print leaves a printed RichText as the caller made it", () => {
  it("prints the same text the same way twice and leaves it unchanged", () => {
    const { console: c } = makeConsole({ record: true, width: 20 });
    let text = new RichText("42 apples", { style: "bold", end: "!!" });
    text = text.stylize("red", 0, 2);
    const before = { plain: text.plain, end: text.end, spans: text.spans.length, justify: text.justify };
    c.print(text, "x", { justify: "center", style: "italic" });
    const first = c.exportText();
    c.print(text, "x", { justify: "center", style: "italic" });
    expect(c.exportText()).toBe(first);
    expect({ plain: text.plain, end: text.end, spans: text.spans.length, justify: text.justify }).toEqual(before);
  });
});
