import { describe, it, expect, vi, afterEach } from "vitest";
import { ALL_UNDERLINES } from "../../src/core/color.js";
import { PassThrough, Writable } from "stream";
import { Animation } from "../../src/core/animation.js";
import { cellLen, graphemes } from "../../src/core/cells.js";
import { ColorDepth, ColorRgba, ColorSpec } from "../../src/core/color.js";
import type { Renderable, RenderOptions } from "../../src/core/protocol.js";
import { renderToString, segmentToString } from "../../src/core/render.js";
import { Measurement } from "../../src/core/measure.js";
import { Segment } from "../../src/core/segment.js";
import { SEPARATOR_STYLES, Strip } from "../../src/core/strip.js";
import { Style } from "../../src/core/style.js";
import { RichText } from "../../src/core/text.js";
import { Effected, cellAttributes, cellSeed, confined, drawnOf, type CellLook, type Effect, type EffectCell, type EffectFrame, type Pair } from "../../src/renderables/effect.js";
import { blink } from "../../src/renderables/effects.js";
import { FlexStrip } from "../../src/renderables/flexStrip.js";
import { Group } from "../../src/renderables/group.js";
import { Panel } from "../../src/renderables/panel.js";
import { ProgressBar } from "../../src/renderables/progressBar.js";
import { NodeTerminalHost } from "../../src/node/terminal-host.js";
import { Button } from "../../src/widgets/button.js";
import { WidgetApp } from "../../src/widgets/widget-app.js";
import { CATPPUCCIN_MOCHA, DEFAULT_TERMINAL_THEME } from "../../src/themes/terminalThemes.js";
import { Oklch } from "../../src/core/oklch.js";
import { inFrame } from "./in-frame.js";

const THEME = DEFAULT_TERMINAL_THEME;
/** The attributes of a cell whose style sets none. */
const PLAIN = cellAttributes(Style.null());
const DEFAULTS: CellLook = { fg: THEME.foregroundColor, bg: THEME.backgroundColor, attributes: PLAIN };
const RED = new ColorRgba(255, 0, 0);
const BLUE = new ColorRgba(0, 0, 255);

const identity: Effect = () => Animation.constant<EffectFrame>((colors) => colors);
/** A different foreground on every column: the effect that splits most. */
const perColumn: Effect = () => Animation.continuous(() => (colors, cell) => ({ ...colors, fg: new ColorRgba((cell.col * 37) % 256, 0, 0) }));

function effected(child: Renderable, effect: Effect, t = 0, key = "k"): ReturnType<typeof inFrame> {
  return inFrame(new Effected(child, effect, { key }), t);
}

/** A renderable yielding fixed segments, so nothing but the effect parses or builds a style. */
function fixed(...segments: Segment[]): Renderable {
  return { *render() { yield* segments; } };
}

const styled = new RichText("plain [bold red]hot[/] [on blue]cool[/] tail\nsecond line");

describe("Effected — the identity effect", () => {
  it("prepares identical child drawings once and prepares again when the child changes", () => {
    let current = new Segment("first", Style.parse("bold"));
    const child = { render: () => [current] };
    const askedAt: number[] = [];
    const effect = vi.fn((drawing: Parameters<Effect>[0]) => {
      void drawing;
      return Animation.continuous((t) => {
        askedAt.push(t);
        return (colors: CellLook) => colors;
      });
    });
    const layer = new Effected(child, effect, { key: "fixture" });
    const draw = (t: number) => [...layer.at(t).render({ maxWidth: 20 })][0];
    expect(draw(0)).toBe(current);
    current = new Segment(current.text, current.style);
    expect(draw(1)).toBe(current);
    // The effect is made once for the drawing both frames drew: a second
    // frame at a new time asks the one animation for its frame there.
    expect(effect.mock.calls).toHaveLength(1);
    expect(askedAt).toEqual([0, 1]);
    current = new Segment("next", current.style);
    expect(draw(2)).toBe(current);
    current = new Segment(current.text, Style.parse("reverse"));
    expect(draw(3)).toBe(current);
    expect(effect.mock.calls).toHaveLength(3);
    expect(effect.mock.calls[1]![0]).not.toBe(effect.mock.calls[0]![0]);
    expect(effect.mock.calls[2]![0]).not.toBe(effect.mock.calls[1]![0]);
  });

  it("asks a throwing effect again with the drawing it already prepared", () => {
    const current = new Segment("first", Style.parse("bold"));
    const child = { render: () => [current] };
    let asks = 0;
    const effect = vi.fn((drawing: Parameters<Effect>[0]) => {
      asks += 1;
      if (asks === 1) throw new Error("not settled");
      return identity(drawing);
    });
    const layer = new Effected(child, effect, { key: "fixture" });
    const draw = (t: number) => [...layer.at(t).render({ maxWidth: 20 })][0];
    expect(() => draw(0)).toThrow("not settled");
    expect(draw(1)).toBe(current);
    expect(effect.mock.calls).toHaveLength(2);
    expect(effect.mock.calls[1]![0]).toBe(effect.mock.calls[0]![0]);
  });

  it("draws byte-identical output", () => {
    for (const colorSystem of ["truecolor", "256", "ansi", null] as const) {
      expect(renderToString(effected(styled, identity), { width: 30, colorSystem })).toBe(
        renderToString(styled, { width: 30, colorSystem }),
      );
    }
  });

  it("writes changed cells under this frame's box frame, though the preparation served the last one", () => {
    let frame: object = {};
    const child = {
      render: () => {
        frame = {};
        const style = Style.parse("red").withBoxFrame(frame);
        return [new Segment("ab", style), new Segment("cd", style)];
      },
    };
    const asked = vi.fn(perColumn);
    const layer = new Effected(child, asked, { key: "fixture" });
    const draw = (t: number) => [...layer.at(t).render({ maxWidth: 20, colorSystem: ColorDepth.TRUECOLOR })];
    draw(0);
    const drawn = draw(1);
    // The second frame was served by the first frame's preparation: the
    // effect was asked once, yet every written segment names this frame's box.
    expect(asked).toHaveBeenCalledTimes(1);
    expect(drawn.length).toBeGreaterThan(1);
    expect(new Set(drawn.map((segment) => segment.style?.boxFrame))).toEqual(new Set([frame]));
  });

  it("leaves an unstyled cell unstyled though it saw the default colors", () => {
    const seen: CellLook[] = [];
    const segments = [...effected(fixed(new Segment("ab")), () => Animation.continuous(() => (c) => (seen.push(c), c))).render({ maxWidth: 10, terminal: THEME })];
    expect(seen).toEqual([DEFAULTS, DEFAULTS]);
    expect(segments).toHaveLength(1);
    // Written as it was: no byte but the glyphs. What the segment gains is
    // when the frame next changes — now, for an effect that promises no validity interval.
    expect(renderToString(fixed(...segments), { colorSystem: ColorDepth.TRUECOLOR })).toBe("ab");
    expect(segments[0]!.style?.validity.validUntil).toBe(0);
  });

  it("hands a cell the colors on screen: an ANSI color from the terminal, swapped under reverse", () => {
    const seen: CellLook[] = [];
    const record: Effect = () => Animation.continuous(() => (c) => (seen.push(c), c));
    const red = THEME.ansiColors.get(1);
    [...effected(fixed(new Segment("a", Style.parse("red")), new Segment("b", Style.parse("reverse red"))), record).render({ maxWidth: 10, terminal: THEME })];
    expect(seen).toEqual([
      { fg: red, bg: THEME.backgroundColor, attributes: PLAIN },
      { fg: THEME.backgroundColor, bg: red, attributes: PLAIN },
    ]);
  });

  it("writes a reversed cell's new glyph color into the slot the screen draws the glyph from", () => {
    const glyphBlue: Effect = () => Animation.continuous(() => (c) => ({ ...c, fg: BLUE }));
    const [segment] = [...effected(fixed(new Segment("a", Style.parse("reverse red"))), glyphBlue).render({ maxWidth: 10 })];
    expect(segment!.style?.bgcolor?.getTruecolor()).toEqual(BLUE);
    expect(segment!.style?.color?.name).toBe("red");
  });

  it("keeps a translucent glyph the color it showed when only the ground moves", () => {
    const seen: CellLook[] = [];
    const groundGreen: Effect = () => Animation.continuous(() => (c) => (seen.push(c), { ...c, bg: new ColorRgba(0, 255, 0) }));
    const [segment] = [
      ...effected(fixed(new Segment("a", Style.parse("#ff000080 on blue"))), groundGreen).render({ maxWidth: 10 }),
    ];
    expect(segment!.style?.drawnColors().color?.getTruecolor()).toEqual(seen[0]!.fg);
  });

  it("tells a cell which colors on screen are the terminal's: unset or `default`, swapped under reverse", () => {
    const seen: Pair["terminal"][] = [];
    const record: Effect = () => Animation.continuous(() => (c, cell) => (seen.push(cell.pair.terminal), c));
    const black = "#000000";
    const segments = [
      new Segment("a"),
      new Segment("b", Style.parse(`${black} on default`)),
      new Segment("c", Style.parse(`reverse ${black}`)),
    ];
    [...effected(fixed(...segments), record).render({ maxWidth: 10 })];
    expect(seen).toEqual([
      { fg: true, bg: true },
      { fg: false, bg: true },
      { fg: true, bg: false },
    ]);
  });

  it("hands a cell the color its depth writes, not the one it names", () => {
    const seen: CellLook[] = [];
    const record: Effect = () => Animation.continuous(() => (c) => (seen.push(c), c));
    const style = Style.parse("#ff8800");
    [...effected(fixed(new Segment("a", style)), record).render({ maxWidth: 10, colorSystem: ColorDepth.STANDARD, terminal: THEME })];
    expect(seen[0]!.fg).toEqual(style.drawnColors(ColorDepth.STANDARD).color!.getTruecolor(THEME, true));
    expect(seen[0]!.fg).not.toEqual(new ColorRgba(255, 136, 0));
  });
});

describe("Effected — segments are cut only where colors change", () => {
  it("keeps a segment whole when every cell gets the same new colors", () => {
    const flat: Effect = () => Animation.continuous(() => (c) => ({ ...c, fg: RED, bg: BLUE }));
    const segments = [...effected(fixed(new Segment("abcdef", Style.parse("bold"))), flat).render({ maxWidth: 10 })];
    expect(segments.map((s) => s.text)).toEqual(["abcdef"]);
    expect(segments[0]!.style?.bold).toBe(true);
    expect(segments[0]!.style?.color?.value).toEqual(RED);
    expect(segments[0]!.style?.bgcolor?.value).toEqual(BLUE);
  });

  it("cuts per cell only for an effect that colors every cell differently", () => {
    const segments = [...effected(fixed(new Segment("abc")), perColumn).render({ maxWidth: 10 })];
    expect(segments.map((s) => s.text)).toEqual(["a", "b", "c"]);
  });

  it("keeps cells whole that the output depth writes alike, though the effect gave each its own color", () => {
    const nearBlack: Effect = () => Animation.continuous(() => (colors, cell) => ({ ...colors, fg: new ColorRgba(cell.col + 1, 0, 0) }));
    for (const colorSystem of [ColorDepth.EIGHT_BIT, ColorDepth.STANDARD]) {
      const segments = [...effected(fixed(new Segment("abcdef")), nearBlack).render({ maxWidth: 10, colorSystem })];
      expect(segments.map((s) => s.text)).toEqual(["abcdef"]);
    }
  });

  it("yields a segment as it was when every moved cell is written as its color was", () => {
    // Odd columns nudged a unit off whatever they are written in: the default
    // color, a theme slot, a cube or grey-ramp entry, white. No depth below
    // truecolor can show the move, so none is written.
    const near = (c: ColorRgba) => new ColorRgba(c.red > 127 ? c.red - 1 : c.red + 1, c.green, c.blue);
    const nudge: Effect = () => Animation.continuous(() => (colors, cell) => (cell.col % 2 === 0 ? colors : { ...colors, fg: near(colors.fg), bg: near(colors.bg) }));
    for (const style of [undefined, "red", "#ff0000", "#ffffff", "#808080", "#ff00ff on #ff0000"]) {
      for (const colorSystem of [ColorDepth.EIGHT_BIT, ColorDepth.STANDARD]) {
        const segment = new Segment("abcdef", style === undefined ? undefined : Style.parse(style));
        const segments = [...effected(fixed(segment), nudge).render({ maxWidth: 10, colorSystem })];
        // One run, written as the segment was.
        expect(segments.map((s) => s.text), `${style} at ${colorSystem}`).toEqual(["abcdef"]);
        expect(renderToString(fixed(...segments), { colorSystem })).toBe(renderToString(fixed(segment), { colorSystem }));
      }
    }
  });

  it("leaves a cell with no color of its own showing a style laid beneath, however little it was moved", () => {
    // Every ground moves visibly; one glyph is nudged and rounds back to the default color it was handed.
    const greenWithNudge: Effect = () => Animation.continuous(() => (colors, cell) => ({
      ...colors,
      fg: cell.col === 0 ? new ColorRgba(colors.fg.red - 3, colors.fg.green, colors.fg.blue) : colors.fg,
      bg: new ColorRgba(0, 215, 0),
    }));
    const drawn = [...Segment.applyStyle(
      [...effected(fixed(new Segment("abc")), greenWithNudge).render({ maxWidth: 10, colorSystem: ColorDepth.EIGHT_BIT })],
      Style.parse("red"),
    )];
    expect(drawn.map((s) => s.style?.color?.name)).toEqual(drawn.map(() => "red"));
  });

  it("never writes one SGR twice in a row for a pulsing ProgressBar", () => {
    // A run, its reset, then the same SGR again: two segments the wire draws as one.
    const repeated = /\x1b\[([\d;]+)m[^\x1b]*\x1b\[0m\x1b\[\1m/;
    for (const colorSystem of ["256", "ansi"] as const) {
      for (const t of [0, 1.5, 3, 7.25]) {
        const drawn = renderToString(inFrame(new ProgressBar({ width: 40, pulse: true }), t), { width: 80, colorSystem });
        expect(drawn).not.toMatch(repeated);
      }
    }
  });

  it("never cuts a wide glyph, and counts it as the two cells it covers", () => {
    const cells: EffectCell[] = [];
    const effect: Effect = (drawn) =>
      Animation.map(perColumn(drawn), (frame): EffectFrame => (colors, cell) => (cells.push(cell), frame(colors, cell)));
    const segments = [...effected(fixed(new Segment("a漢b")), effect).render({ maxWidth: 10 })];
    expect(cells.map((c) => c.col)).toEqual([0, 1, 3]);
    expect(segments.map((s) => s.text)).toEqual(["a", "漢", "b"]);
    expect(segments.map((s) => cellLen(s.text))).toEqual([1, 2, 1]);
  });
});

describe("Effected — positions and seeds", () => {
  it("counts rows and columns from the wrapped renderable's own top-left", () => {
    const cells: EffectCell[] = [];
    const record: Effect = () => Animation.continuous(() => (c, cell) => (cells.push(cell), c));
    [...effected(new RichText("ab\ncd"), record).render({ maxWidth: 10 })];
    expect(cells.map(({ row, col }) => [row, col])).toEqual([[0, 0], [0, 1], [1, 0], [1, 1]]);
  });

  it("gives a cell the same seed on every frame, in [0, 1), and another key other seeds", () => {
    const seeds = (key: string, t: number): number[] => {
      const out: number[] = [];
      [...effected(fixed(new Segment("abcd")), () => Animation.continuous(() => (c, cell) => (out.push(cell.seed), c)), t, key).render({ maxWidth: 10 })];
      return out;
    };
    expect(seeds("strip", 0)).toEqual(seeds("strip", 12.5));
    for (const seed of seeds("strip", 0)) expect(seed >= 0 && seed < 1).toBe(true);
    expect(new Set(seeds("strip", 0)).size).toBe(4);
    expect(seeds("label", 0)).not.toEqual(seeds("strip", 0));
  });

  it("seeds a name an effect gives apart from every cell's and every other element's", () => {
    const seed = (key: string): ((name: string) => number) => drawnOf([], ColorDepth.TRUECOLOR, { key }).seed;
    expect(seed("k")("3:4")).toBe(seed("k")("3:4"));
    expect(seed("k")("3:4")).not.toBe(cellSeed("k", 3, 4));
    expect(seed("a:1")("2")).not.toBe(seed("a")("1:2"));
    expect(cellSeed("a:1", 2, 3)).not.toBe(seed("a")("1:2:3"));
  });

  it("hands the effect its frame once, at t, before any cell of it", () => {
    const calls: string[] = [];
    const effect: Effect = () => Animation.continuous((t) => (calls.push(`frame ${t}`), (c) => (calls.push("cell"), c)));
    [...effected(new RichText("ab\ncd"), effect, 3.25).render({ maxWidth: 10 })];
    expect(calls).toEqual(["frame 3.25", "cell", "cell", "cell", "cell"]);
  });

  it("refuses a non-finite t", () => {
    expect(() => new Effected(fixed(), identity, { key: "k" }).at(Number.NaN)).toThrow(/finite t/);
  });
});

describe("Effected — composition", () => {
  it("nesting two effects draws what calling one after the other draws", () => {
    const warm: Effect = () => Animation.continuous(() => (c, cell) => ({ ...c, fg: new ColorRgba(255, (cell.col * 40) % 256, 0) }));
    const ground: Effect = () => Animation.continuous((t) => (c, cell) => ({ ...c, bg: new ColorRgba(0, 0, (cell.row * 90 + t) % 256) }));
    const both: Effect = (drawn) =>
      Animation.map(Animation.all([warm(drawn), ground(drawn)]), (frames): EffectFrame => (c, cell) => frames.reduce((moved, frame) => frame(moved, cell), c));
    expect(renderToString(effected(effected(styled, warm, 7), ground, 7), { width: 30 })).toBe(
      renderToString(effected(styled, both, 7), { width: 30 }),
    );
  });
});

describe("Effected — what it may not change", () => {
  it("keeps every cell's anchor, link and meta", () => {
    const owner = {};
    const base = Style.null().withLink("https://example.com").add(Style.fromMeta({ id: 7 }));
    const lines = Segment.anchorLines([[new Segment("ab", base), new Segment("cd")]], owner);
    const child = fixed(...lines[0]!);
    const out = Segment.splitLines(effected(child, perColumn).render({ maxWidth: 10 }));
    for (let x = 0; x < 4; x++) expect(Segment.anchorAt(out, x, 0)).toEqual(Segment.anchorAt(lines, x, 0));
    expect(out[0]!.slice(0, 2).map((s) => [s.style?.link, s.style?.meta])).toEqual([
      ["https://example.com", { id: 7 }],
      ["https://example.com", { id: 7 }],
    ]);
  });

  it("passes the child through untouched when the output carries no color", () => {
    const segments = [...styled.render({ maxWidth: 30, colorSystem: null })];
    expect([...effected(styled, perColumn).render({ maxWidth: 30, colorSystem: null })]).toEqual(segments);
  });

  it("measures as its child does", () => {
    const options: RenderOptions = { maxWidth: 40 };
    const panel = new Panel("measured");
    expect(Measurement.get(options, effected(panel, perColumn))).toEqual(Measurement.get(options, panel));
  });
});

describe("Effected — attributes", () => {
  const AT = { colorSystem: ColorDepth.TRUECOLOR } as const;
  /** `attributes` set on every cell at or right of `from`. */
  const setFrom = (from: number, attributes: Partial<CellLook["attributes"]>): Effect => () =>
    Animation.constant<EffectFrame>((look, cell) => (cell.col >= from ? { ...look, attributes: { ...look.attributes, ...attributes } } : look));

  it("hands a cell the attributes its style sets, all but reverse", () => {
    const seen: CellLook[] = [];
    const record: Effect = () => Animation.continuous(() => (c) => (seen.push(c), c));
    [...effected(fixed(new Segment("a", Style.parse("bold reverse not italic"))), record).render({ maxWidth: 10 })];
    expect(seen[0]!.attributes).toEqual({ ...PLAIN, bold: true, italic: false });
    expect("reverse" in seen[0]!.attributes).toBe(false);
  });

  it("cuts a segment only where the attributes change, keeping its link, meta and every anchor", () => {
    const owner = {};
    const base = Style.parse("red").withLink("https://example.com").add(Style.fromMeta({ id: 7 }));
    const lines = Segment.anchorLines([[new Segment("abcd", base)]], owner);
    const out = [...effected(fixed(...lines[0]!), setFrom(2, { bold: true, underline: "single" })).render({ maxWidth: 10 })];
    expect(out.map((s) => [s.text, s.style?.bold, s.style?.underline, s.style?.color?.name, s.style?.link, s.style?.meta])).toEqual([
      ["ab", undefined, undefined, "red", "https://example.com", { id: 7 }],
      ["cd", true, "single", "red", "https://example.com", { id: 7 }],
    ]);
    for (let x = 0; x < 4; x++) expect(Segment.anchorAt([out], x, 0)).toEqual(Segment.anchorAt(lines, x, 0));
  });

  it("turns an attribute off, and unsets one so a style laid beneath shows through", () => {
    const off = [...effected(fixed(new Segment("ab", Style.parse("bold"))), setFrom(0, { bold: false })).render({ maxWidth: 10 })];
    expect(renderToString(fixed(...off), AT)).not.toContain("\x1b[1m");
    const unset = [...effected(fixed(new Segment("ab", Style.parse("bold"))), setFrom(0, { bold: undefined })).render({ maxWidth: 10 })];
    expect([...Segment.applyStyle(unset, Style.parse("not bold"))].map((s) => s.style?.bold)).toEqual([false]);
  });

  it("moves attributes and colors of one cell together, as one run", () => {
    const both: Effect = () => Animation.constant<EffectFrame>((look) => ({ ...look, fg: RED, attributes: { ...look.attributes, italic: true } }));
    const out = [...effected(fixed(new Segment("ab")), both).render({ maxWidth: 10 })];
    expect(out.map((s) => [s.text, s.style?.italic, s.style?.color?.getTruecolor().hex])).toEqual([["ab", true, RED.hex]]);
  });

  it("writes a cell whose attributes come back as its style set them as it was", () => {
    const same = setFrom(0, { bold: true });
    const child = fixed(new Segment("ab", Style.parse("bold red")));
    expect(renderToString(effected(child, same), AT)).toBe(renderToString(child, AT));
  });

  it("moves only the attributes a look names, whatever else the frame's attributes carry", () => {
    const anchored = Style.parse("red").withAnchor({ owner: {}, row: 0, col: 0, inner: undefined });
    const wide: Effect = () => Animation.constant<EffectFrame>((look) => ({ ...look, attributes: Style.parse("italic reverse on blue").withLink("https://x.test") }));
    const out = [...effected(fixed(new Segment("ab", anchored)), wide).render({ maxWidth: 10 })];
    expect(out.map((s) => [s.text, s.style?.italic, s.style?.reverse, s.style?.link, s.style?.bgcolor, s.style?.anchor])).toEqual([["ab", true, undefined, undefined, undefined, anchored.anchor]]);
  });

  it("refuses a frame that returns no attributes, naming the look it should return", () => {
    const colorsOnly: Effect = () => Animation.constant<EffectFrame>((look) => ({ fg: look.fg, bg: RED }) as CellLook);
    expect(() => [...effected(fixed(new Segment("ab")), colorsOnly).render({ maxWidth: 10 })]).toThrow(/\{ \.\.\.look, fg, bg \}.*no attributes/);
  });

  it("draws a colored underline in the ink the effect moved the glyph to, so a hidden cell leaves no line", () => {
    const toRed: Effect = () => Animation.constant<EffectFrame>((look) => ({ ...look, fg: RED }));
    const line = new Segment("ab", Style.parse("blue curlyUnderline underlineColor green"));
    const [out] = [...effected(fixed(line), toRed).render({ maxWidth: 10 })];
    expect(out!.style?.underline).toBe("curly");
    expect(out!.style?.underlineColor?.isDefault).toBe(true);
    const keepsInk: Effect = () => Animation.constant<EffectFrame>((look) => ({ ...look, bg: RED }));
    const [kept] = [...effected(fixed(line), keepsInk).render({ maxWidth: 10 })];
    expect(kept!.style?.underlineColor?.name).toBe("green");
    // A line already in the glyph's ink follows it with no underline color written.
    const [plain] = [...effected(fixed(new Segment("ab", Style.parse("blue underline"))), toRed).render({ maxWidth: 10 })];
    expect(plain!.style?.underlineColor).toBeUndefined();
  });

  it("reads a reversed cell's ink from its background slot when it decides the underline's color", () => {
    const reversed = new Segment("ab", Style.parse("reverse blue on white curlyUnderline underlineColor green"));
    const [inkMoved] = [...effected(fixed(reversed), () => Animation.constant<EffectFrame>((look) => ({ ...look, fg: RED }))).render({ maxWidth: 10 })];
    expect(inkMoved!.style?.underlineColor?.isDefault).toBe(true);
    const [groundMoved] = [...effected(fixed(reversed), () => Animation.constant<EffectFrame>((look) => ({ ...look, bg: RED }))).render({ maxWidth: 10 })];
    expect(groundMoved!.style?.underlineColor?.name).toBe("green");
  });

  it("blinks an underline on as the kind the cell draws, or a single one", () => {
    const shown = (style: string) => [...effected(fixed(new Segment("ab", Style.parse(style))), blink({ attribute: "underline", off: 1, on: 1 }), 1.5).render({ maxWidth: 10 })][0]!.style?.underline;
    expect(shown("curlyUnderline")).toBe("curly");
    expect(shown("bold")).toBe("single");
  });

  it("has no reverse to move: the colors are where a swap is made", () => {
    // @ts-expect-error reverse is not an attribute a look carries
    const swapped: CellLook["attributes"] = { ...PLAIN, reverse: true };
    expect(swapped).toBeDefined();
  });

  it("draws the same bytes for the same t, sampled once a second or sixty times, and at a millionth second as at the first", () => {
    const pulse = blink({ attribute: "bold", off: 0.7, on: 0.3 });
    const draw = (t: number): string => renderToString(effected(styled, pulse, t), { width: 30, ...AT });
    const sixty = new Map(Array.from({ length: 121 }, (_, i) => [i / 60, draw(i / 60)] as const));
    for (const t of [0, 1, 2]) expect(draw(t)).toBe(sixty.get(t));
    expect(draw(1e6)).toBe(draw(0));
    expect(draw(1e6 + 0.8)).toBe(draw(0.8));
    expect(draw(0.8)).not.toBe(draw(0));
  });

  it("passes the child through untouched when the output carries no color, since no attribute is written there", () => {
    const segments = [...styled.render({ maxWidth: 30, colorSystem: null })];
    expect([...effected(styled, setFrom(0, { bold: true })).render({ maxWidth: 30, colorSystem: null })]).toEqual(segments);
  });
});

describe("Effected — below truecolor", () => {
  /** OKLCH lightness up by `dl`: the smallest move a pulse makes as it leaves 0. */
  const lighter = (c: ColorRgba, dl: number): ColorRgba => {
    const o = Oklch.fromRgba(c);
    return new Oklch(o.l + dl, o.c, o.h, o.alpha).toRgba();
  };
  const nudge: Effect = () => Animation.continuous(() => (c) => ({ ...c, fg: lighter(c.fg, 0.01), bg: lighter(c.bg, 0.01) }));
  const nudgeGround: Effect = () => Animation.continuous(() => (c) => ({ ...c, bg: lighter(c.bg, 0.01) }));
  const onMocha = (child: Renderable, effect: Effect): ReturnType<typeof inFrame> =>
    inFrame(new Effected(child, effect, { key: "k" }), 0);
  const ansi = { width: 10, colorSystem: "ansi", terminal: CATPPUCCIN_MOCHA } as const;

  it("draws a slightly moved ANSI color in the slot it came from", () => {
    const text = new RichText("x", { style: "on blue" });
    const drawn = renderToString(onMocha(text, nudgeGround), ansi);
    expect(drawn).toContain("\x1b[44m");
    expect(drawn).toBe(renderToString(text, ansi));
  });

  it("keeps every one of the theme's sixteen in its own slot under a small move", () => {
    for (let n = 0; n < 16; n++) {
      const child = fixed(new Segment("x", new Style({ color: ColorSpec.fromAnsi(n), bgcolor: ColorSpec.fromAnsi(n) })));
      expect(renderToString(onMocha(child, nudge), ansi)).toBe(renderToString(child, ansi));
    }
  });

  it("keeps a slightly moved theme slot in its slot at 256 colors, not the nearest cube color to it", () => {
    const text = new RichText("x", { style: "on blue" });
    const at256 = { width: 10, colorSystem: "256" } as const;
    expect(renderToString(onMocha(text, nudgeGround), at256)).toBe(renderToString(text, at256));
  });

  it("keeps a cell with no colors of its own in the terminal's defaults under a small move", () => {
    const plain = fixed(new Segment("x"));
    for (const colorSystem of ["ansi", "256"] as const) {
      const drawn = renderToString(onMocha(plain, nudge), { width: 10, colorSystem });
      expect(drawn).toBe(renderToString(plain, { width: 10, colorSystem }));
    }
  });

  it("lays a translucent color on its ground before rounding it", () => {
    // White at a tenth over Mocha's near-black ground is still near-black: the default ground, not a bright slot.
    const veil: Effect = () => Animation.continuous(() => (c) => ({ ...c, fg: new ColorRgba(255, 255, 255, 0.1) }));
    expect(renderToString(onMocha(fixed(new Segment("x")), veil), ansi)).toMatch(/\x1b\[(30|90|39)m/);
  });

  it("lays a translucent ground where the writer lays one, so one color draws one way", () => {
    const half = new ColorRgba(255, 0, 0, 0.5);
    const truecolor = { width: 10, colorSystem: "truecolor" } as const;
    const tinted = renderToString(onMocha(fixed(new Segment("x")), () => Animation.continuous(() => (c) => ({ ...c, bg: half }))), truecolor);
    expect(tinted).toBe(renderToString(fixed(new Segment("x", new Style({ bgcolor: ColorSpec.fromRgba(half) }))), truecolor));
  });

  it("draws a moved color in the slot whose color under the theme is nearest", () => {
    const toMochaRed: Effect = () => Animation.continuous(() => (c) => ({ ...c, fg: CATPPUCCIN_MOCHA.ansiColors.get(1) }));
    expect(renderToString(onMocha(fixed(new Segment("x")), toMochaRed), ansi)).toContain("\x1b[31m");
  });
});

describe("Effected — a thousand frames parse nothing", () => {
  afterEach(() => vi.restoreAllMocks());

  it("builds every new color from its value, never from a string", () => {
    const colorParse = vi.spyOn(ColorSpec, "parse");
    const styleParse = vi.spyOn(Style, "parse");
    const child = fixed(new Segment("frame", new Style({ color: ColorSpec.fromRgba(RED) })));
    const moving: Effect = () => Animation.continuous((t) => (c, cell) => ({ ...c, fg: new ColorRgba(t % 256, cell.col, Math.floor(t / 256)) }));
    for (let t = 0; t < 1000; t++) [...effected(child, moving, t).render({ maxWidth: 10 })];
    expect(colorParse).not.toHaveBeenCalled();
    expect(styleParse).not.toHaveBeenCalled();
  });
});

class CapturingStream extends Writable {
  isTTY = true;
  columns = 80;
  rows = 24;
  override _write(_chunk: unknown, _encoding: BufferEncoding, cb: (err?: Error | null) => void): void {
    cb();
  }
}

describe("Effected — widgets under an effect", () => {
  it("still take a click where they are drawn, and Tab still moves between them", async () => {
    const save = new Button({ label: "Save", id: "save" });
    const quit = new Button({ label: "Quit", id: "quit" });
    const stdin = new PassThrough();
    const host = new NodeTerminalHost({
      stdin: stdin as unknown as NodeJS.ReadStream,
      stdout: new CapturingStream() as unknown as NodeJS.WriteStream,
      // A truecolor terminal, so the effect has colors to move.
      env: { COLORTERM: "truecolor", TERM: "xterm-256color" },
    });
    const view = effected(new Group(save, quit), perColumn);
    const app = new WidgetApp({ host, surface: "alternate", view: () => view });
    const submits: unknown[] = [];
    quit.onSubmit((w) => submits.push(w));
    void app.run();
    try {
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(app.focusManager.current).toBe(save);
      stdin.write(Buffer.from([0x09]));
      expect(app.focusManager.current).toBe(quit);

      const rows = app.frame.map((line) => line.map((s) => s.text).join(""));
      // Cut per cell by the effect, the frame still reads as it was drawn.
      expect(app.frame.some((line) => line.length > 3)).toBe(true);
      const y = rows.findIndex((row) => row.includes("Quit"));
      const x = rows[y]!.indexOf("Quit");
      stdin.write(`\x1b[<0;${x + 1};${y + 1}M\x1b[<0;${x + 1};${y + 1}m`);
      expect(submits).toEqual([quit]);
    } finally {
      app.stop();
    }
  });
});

describe("Drawn.cells — the cells an effect is handed, listed before it is handed any", () => {
  it("lists every cell its frame is handed, a wide glyph once at its first column and a newline as none", () => {
    const listed: string[] = [];
    const handed: string[] = [];
    const recording: Effect = (drawn) => {
      listed.push(...drawn.cells().map(({ row, col }) => `${row}:${col}`));
      return Animation.continuous(() => (colors, cell) => {
        handed.push(`${cell.row}:${cell.col}`);
        return colors;
      });
    };
    renderToString(effected(new RichText("a界b\ncd"), recording), { width: 10, colorSystem: "truecolor" });
    expect(handed).toEqual(["0:0", "0:1", "0:3", "1:0", "1:1"]);
    expect(listed).toEqual(handed);
  });
  it("leaves out a blank cell on the terminal's ground, which it hands but which shows nothing", () => {
    const listed: string[] = [];
    const handed: string[] = [];
    const recording: Effect = (drawn) => {
      listed.push(...drawn.cells().map(({ row, col }) => `${row}:${col}`));
      return Animation.continuous(() => (colors, cell) => {
        handed.push(`${cell.row}:${cell.col}`);
        return colors;
      });
    };
    renderToString(effected(new RichText("a b"), recording), { width: 10, colorSystem: "truecolor" });
    expect(handed).toEqual(["0:0", "0:1", "0:2"]);
    expect(listed).toEqual(["0:0", "0:2"]);
  });
  it("Drawn.all lists that blank cell too, with its ink and width, so a styled sentence is one run across its spaces", () => {
    const all: string[] = [];
    const listed: string[] = [];
    const recording: Effect = (drawn) => {
      all.push(...drawn.all().map(({ row, col, width, pair, seam }) => `${row}:${col} ${width} ${pair.fg.hex} ${pair.terminal.fg} ${seam}`));
      listed.push(...drawn.cells().map(({ row, col }) => `${row}:${col}`));
      return Animation.continuous(() => (colors) => colors);
    };
    renderToString(effected(fixed(new Segment("a 界", Style.parse("#ff0000"))), recording), { width: 10, colorSystem: "truecolor" });
    expect(all).toEqual(["0:0 1 #ff0000 false false", "0:1 1 #ff0000 false false", "0:2 2 #ff0000 false false"]);
    expect(listed).toEqual(["0:0", "0:2"]);
  });
  it("lists a blank cell whose style draws a line in its ink", () => {
    const listed: string[] = [];
    const recording: Effect = (drawn) => {
      listed.push(...drawn.cells().map(({ row, col }) => `${row}:${col}`));
      return Animation.continuous(() => (colors) => colors);
    };
    const lines = ["underline", "doubleUnderline", "strike", "overline", "frame", "encircle"].map((line) => new Segment(" ", Style.parse(line)));
    renderToString(effected(fixed(new Segment("a"), new Segment(" "), ...lines), recording), { width: 10, colorSystem: "truecolor" });
    expect(listed).toEqual(["0:0", "0:2", "0:3", "0:4", "0:5", "0:6", "0:7"]);
  });
});

describe("confined — an effect on its owners' cells", () => {
  const FILL = Style.parse("white on #3050a0");
  const AT = { colorSystem: ColorDepth.TRUECOLOR, hyperlinks: false, underlines: ALL_UNDERLINES, isTerminal: false, reducedMotion: false, textOrder: "plain" as const };
  const repaint: Effect = () => Animation.continuous(() => (c) => ({ ...c, fg: RED, bg: BLUE }));
  /** Two items with one fill, so no color tells them apart. */
  const twins = (): RichText[] => ["one", "two"].map((label) => new RichText(` ${label} `, { style: FILL, end: "", noWrap: true }));
  /** Every cell of a frame, row by row, as the bytes that draw it. */
  const cells = (segments: Iterable<Segment>): string[][] =>
    Segment.splitLines(segments).map((line) => line.flatMap((s) => [...graphemes(s.text)].map((glyph) => segmentToString(new Segment(glyph, s.style), AT))));
  const drawn = (frame: Renderable, maxWidth: number): string[][] => cells(frame.render({ maxWidth, colorSystem: ColorDepth.TRUECOLOR }));
  /** Which cells of `frame` the effect confined to `owner` moved, row by row. */
  const moved = (frame: Renderable, owner: object, maxWidth: number): boolean[][] => {
    const before = drawn(frame, maxWidth);
    const after = drawn(effected(frame, confined(repaint, owner)), maxWidth);
    expect(after.map((row) => row.length)).toEqual(before.map((row) => row.length));
    return after.map((row, y) => row.map((cell, x) => cell !== before[y]![x]));
  };
  const run = (on: boolean, n: number): boolean[] => Array.from({ length: n }, () => on);

  it("moves one item of a strip and its side of each seam beside it, and no other cell", () => {
    const items = twins();
    const strip = new Strip(items, SEPARATOR_STYLES.powerline);
    // lead, " one ", the arrow between the one fill — one's ink, lifted off
    // two's ground — " two ", tail
    expect(drawn(strip, 80)[0]![6]).toContain("\ue0b0");
    expect(moved(strip, items[0]!, 80)).toEqual([[...run(true, 7), ...run(false, 6)]]);
    expect(moved(strip, items[1]!, 80)).toEqual([[...run(false, 6), ...run(true, 7)]]);
  });

  it("still moves only that item and its seams when a FlexStrip wraps it onto a line of its own", () => {
    const items = twins();
    const flex = new FlexStrip(items, { separator: SEPARATOR_STYLES.powerline });
    // each line: lead, item, tail
    expect(moved(flex, items[0]!, 8)).toEqual([run(true, 7), run(false, 7)]);
    expect(moved(flex, items[1]!, 8)).toEqual([run(false, 7), run(true, 7)]);
  });

  /** Three items of three fills, so every seam shows two of them. */
  const trio = (): RichText[] => ["#1e66f5", "#40a02b", "#d20f39"].map((fill) => new RichText(" x ", { style: `white on ${fill}`, end: "", noWrap: true }));
  /** Each cell's foreground and background as its style writes them. */
  const sides = (frame: Renderable): string[][] =>
    [...frame.render({ maxWidth: 80, colorSystem: ColorDepth.TRUECOLOR })].flatMap((s) =>
      [...graphemes(s.text)].filter((glyph) => glyph !== "\n").map(() => [s.style?.color?.getTruecolor(THEME, true).hex ?? "", s.style?.bgcolor?.getTruecolor(THEME, false).hex ?? ""]),
    );
  /** Which sides of each cell of `strip` the effect confined to `owners` moved. */
  const movedSides = (strip: Renderable, ...owners: object[]): string[] => {
    const before = sides(strip);
    return sides(effected(strip, confined(repaint, ...owners))).map(([fg, bg], x) => `${fg !== before[x]![0] ? "fg" : ""}${bg !== before[x]![1] ? "bg" : ""}`);
  };

  it("moves only the item's side of a seam it shares with an item of another fill", () => {
    const items = trio();
    // lead, " x ", the arrow into the item, " x ", the arrow out of it, " x ", tail
    expect(movedSides(new Strip(items, SEPARATOR_STYLES.powerline), items[1]!)).toEqual(["", "", "", "", "bg", "fgbg", "fgbg", "fgbg", "fg", "", "", "", ""]);
  });

  it("moves the attributes of its owner's cells, and leaves a seam's as the separator drew them", () => {
    const items = trio();
    const bolden: Effect = () => Animation.constant<EffectFrame>((look) => ({ ...look, attributes: { ...look.attributes, bold: true } }));
    const bold = [...effected(new Strip(items, SEPARATOR_STYLES.powerline), confined(bolden, items[1]!)).render({ maxWidth: 80, colorSystem: ColorDepth.TRUECOLOR })].flatMap((s) =>
      [...graphemes(s.text)].filter((glyph) => glyph !== "\n").map(() => s.style?.bold === true),
    );
    // A join cell is no item's, so no effect is handed it: its colors are
    // resolved again from the item cells beside it, and its attributes, which
    // a separator never takes from a neighbour, stay as it drew them. Both arrows
    // beside the item keep theirs.
    expect(bold).toEqual([false, false, false, false, false, true, true, true, false, false, false, false, false]);
  });

  it("moves two owners' colors, the whole seam between them, and only their side of the seam beside a third", () => {
    const items = trio();
    // the lead (reverse video, so the first item's fill is its ink slot), " x ", the arrow from the first
    // into the second, " x ", the arrow into the third, " x ", tail
    expect(movedSides(new Strip(items, SEPARATOR_STYLES.powerline), items[0]!, items[1]!)).toEqual(["fg", "fgbg", "fgbg", "fgbg", "fgbg", "fgbg", "fgbg", "fgbg", "fg", "", "", "", ""]);
  });

  it("hands the effect only the cells one of its owners drew, calling the effect once a frame", () => {
    const items = trio();
    const frames: number[] = [];
    const listed: number[] = [];
    const handed: number[] = [];
    const counting: Effect = (drawn) => {
      listed.push(...drawn.cells().map((cell) => cell.col));
      return Animation.continuous((t) => {
        frames.push(t);
        return (colors, cell) => {
          handed.push(cell.col);
          return colors;
        };
      });
    };
    sides(effected(new Strip(items, SEPARATOR_STYLES.powerline), confined(counting, items[1]!, items[2]!)));
    expect(frames).toEqual([0]);
    // " x " and " x ": a seam or a cap is no item's, so it is neither handed
    // nor listed, and follows the items beside it.
    expect(handed).toEqual([5, 6, 7, 9, 10, 11]);
    // and lists them to the effect, before its frame is handed any
    expect(listed).toEqual(handed);
  });

  it("asks for the cells only when its effect does", () => {
    const asked: number[] = [];
    const drawn = { ...drawnOf([], ColorDepth.TRUECOLOR, { terminal: DEFAULT_TERMINAL_THEME, key: "element" }), cells: () => (asked.push(1), []) };
    confined(() => Animation.constant<EffectFrame>((colors) => colors), {})(drawn).at(0);
    expect(asked).toHaveLength(0);
    confined((frame) => (frame.cells(), Animation.constant<EffectFrame>((colors) => colors)), {})(drawn).at(0);
    expect(asked).toHaveLength(1);
  });

  it("leaves every cell as it was for an owner that drew none", () => {
    const strip = new Strip(twins(), SEPARATOR_STYLES.powerline);
    expect(moved(strip, {}, 80).flat().some(Boolean)).toBe(false);
  });
});
