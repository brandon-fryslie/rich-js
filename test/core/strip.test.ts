import { describe, it, expect } from "vitest";
import {
  Strip,
  CellSeparator,
  SEPARATOR_STYLES,
  separatorNamed,
  SEAM_MIN_DELTA_E,
  gradientSeam,
  SEPARATORS,
  END_CAPS,
  joinedCell,
  joinOwners,
  type JoinCell,
  type SeparatorSeam,
  type EndCaps,
  type SeamForm,
  type CapsForm,
  type SeparatorSpec,
} from "../../src/core/strip.js";
import { arrows } from "./arrows.js";
import { standsOffAsDrawn } from "./stands-off.js";
import { Style, Theme } from "../../src/core/style.js";
import { RichText } from "../../src/core/text.js";
import { Segment } from "../../src/core/segment.js";
import type { RenderOptions } from "../../src/core/protocol.js";
import { ColorDepth, ColorRgba, ColorSpec, blendRgb } from "../../src/core/color.js";
import { exportLines } from "../../src/core/export-lines.js";
import { ATOM_ONE_DARK } from "../../src/themes/terminalThemes.js";
import { Oklch } from "../../src/core/oklch.js";
import { renderToString } from "../../src/core/render.js";
import { Measurement } from "../../src/core/measure.js";
import { cellLen } from "../../src/core/cells.js";
import { Table } from "../../src/renderables/table.js";

// [LAW:behavior-not-structure] Tests assert what consumers observe — segment
// text, fg/bg pairs, ordering — not the internal walk.

const OPTIONS: RenderOptions = { maxWidth: 80 };

// Strip now ends its own last line (rich-flexstrip-5kf), matching FlexStrip
// and every other composable renderable. That terminator is pinned by its
// own tests below; stripping it here keeps the separator/color assertions in
// the rest of this file about what they were always about.
function render(strip: Strip, options: RenderOptions = OPTIONS): Segment[] {
  const segs = [...strip.render(options)];
  const last = segs.at(-1);
  if (last && last.text === "\n" && !last.style && !last.control) segs.pop();
  return segs;
}

function cell(text: string, style: string | Style): RichText {
  return new RichText(text, { style, end: "" });
}

const RED = cell(" red ", "white on red");
const BLUE = cell(" blue ", "white on blue");
const GREEN = cell(" green ", "white on green");

describe("Strip render walk", () => {
  it("emits nothing for an empty strip", () => {
    const strip = new Strip([], SEPARATOR_STYLES.powerline);
    expect(render(strip)).toEqual([]);
  });

  it("emits start-cap, item, end-cap for one item", () => {
    const strip = new Strip([RED], arrows());
    const segs = render(strip);
    expect(segs.map((s) => s.text)).toEqual(["<", " red ", ">"]);
  });

  it("emits start-cap, item, mid-join, item, end-cap for two items", () => {
    const strip = new Strip([RED, BLUE], arrows());
    const segs = render(strip);
    expect(segs.map((s) => s.text)).toEqual(["<", " red ", ">", " blue ", ">"]);
  });

  it("scales linearly: 2N+1 segments for N items", () => {
    const strip = new Strip(
      [RED, BLUE, GREEN],
      arrows(),
    );
    const segs = render(strip);
    expect(segs).toHaveLength(7);
    expect(segs.map((s) => s.text)).toEqual([
      "<", " red ", ">", " blue ", ">", " green ", ">",
    ]);
  });

  // rich-flexstrip-5kf: Strip ends its own last line, matching FlexStrip and
  // every other composable renderable (docs/group.md), so a `Group` of a
  // Strip followed by another renderable puts that renderable on its own
  // line instead of running it onto the Strip's.
  it("ends its own render with a plain line terminator", () => {
    const strip = new Strip([RED, BLUE], arrows());
    const segs = [...strip.render(OPTIONS)];
    const last = segs.at(-1)!;
    expect(last.text).toBe("\n");
    expect(last.style).toBeUndefined();
    expect(last.control).toBeUndefined();
  });

  it("emits no terminator for an empty strip", () => {
    const strip = new Strip([], SEPARATOR_STYLES.powerline);
    expect([...strip.render(OPTIONS)]).toEqual([]);
  });
});

describe("what each cell of a strip is drawn from", () => {
  /** Each cell as what drew it: an item's own, or a join cell's neighbours read, as `left/right` by name or `-` for a side it reads nothing of. */
  const drawnFrom = (strip: Strip): string[] => {
    const frame = [render(strip)];
    const width = frame[0]!.reduce((cells, segment) => cells + segment.cellLength, 0);
    const name = (owner: object | null): string => (owner === RED ? "red" : owner === BLUE ? "blue" : "-");
    return Array.from({ length: width }, (_, x) => {
      const joined = joinedCell(Segment.anchorAt(frame, x, 0));
      return joined === undefined ? "item" : `${name(joined.reads.left?.owner ?? null)}/${name(joined.reads.right?.owner ?? null)}`;
    });
  };
  const of = (what: string, cells: number): string[] => Array.from({ length: cells }, () => what);

  it("returns the fitted owners of plain separators, arrows and facing caps", () => {
    const owners = (style: keyof typeof SEPARATOR_STYLES, x: number) =>
      joinOwners(Segment.anchorAt([render(new Strip([RED, BLUE], SEPARATOR_STYLES[style]))], x, 0));
    expect(owners("plain", 6)).toEqual({ left: RED, right: BLUE });
    expect(owners("powerline", 6)).toEqual({ left: RED, right: BLUE });
    expect(owners("capsule", 6)).toEqual({ left: RED, right: null });
    expect(owners("capsule", 8)).toEqual({ left: null, right: BLUE });
    expect(owners("capsule", 1)).toBeUndefined();
    expect(joinOwners(undefined)).toBeUndefined();
  });

  it("reads a seam's arrow off the item it points out of and the item it points into, and a cap off the one item it ends", () => {
    // lead, " red ", the arrow, " blue ", tail
    expect(drawnFrom(new Strip([RED, BLUE], SEPARATOR_STYLES.powerline))).toEqual(["-/red", ...of("item", 5), "red/blue", ...of("item", 6), "blue/-"]);
  });

  it("reads a cell on the terminal's ground off the one neighbour its ink names", () => {
    // lead, " red ", close, a blank in red's ink, open, " blue ", close
    expect(drawnFrom(new Strip([RED, BLUE], SEPARATOR_STYLES.capsule))).toEqual(["-/red", ...of("item", 5), ...of("red/-", 2), "-/blue", ...of("item", 6), "blue/-"]);
  });

  it("reads a color mixed from the two grounds off both", () => {
    expect(drawnFrom(new Strip([RED, BLUE], SEPARATOR_STYLES.prism))).toEqual(["-/red", ...of("item", 5), ...of("red/blue", 3), ...of("item", 6), "blue/-"]);
  });

  it("reads a role off neither neighbour", () => {
    expect(drawnFrom(new Strip([RED, BLUE], SEPARATOR_STYLES.plain))).toEqual([...of("item", 5), ...of("-/-", 3), ...of("item", 6)]);
  });
});

describe("powerline color inheritance", () => {
  it("start cap is the lead, fg = first item's left-edge bg, no bg", () => {
    const strip = new Strip([RED, BLUE], arrows());
    const start = render(strip)[0]!;
    expect(start.text).toBe("<");
    expect(start.style?.color?.name).toBe(RED.edgeStyle("left", OPTIONS).bgcolor?.name);
    expect(start.style?.bgcolor).toBeUndefined();
  });

  it("end cap is the tail, its own glyph, fg = last item's right-edge bg, no bg", () => {
    const strip = new Strip([RED, BLUE], arrows({ lead: "(", tail: ")" }));
    const segs = render(strip);
    expect(segs.map((s) => s.text)).toEqual(["(", " red ", ">", " blue ", ")"]);
    expect(segs[4]!.style?.color?.name).toBe(BLUE.edgeStyle("right", OPTIONS).bgcolor?.name);
    expect(segs[4]!.style?.bgcolor).toBeUndefined();
  });

  it("empty caps begin and end the strip flat — no segment at either end", () => {
    const strip = new Strip([RED], arrows({ lead: "", tail: "" }));
    expect(render(strip).map((s) => s.text)).toEqual([" red "]);
  });

  it("an empty lead begins the strip flat", () => {
    const strip = new Strip([RED], arrows({ lead: "" }));
    expect(renderToString(strip, { colorSystem: null, width: 80 })).toBe(" red >\n");
  });

  it("end cap fg = last item's right-edge bg, no bg", () => {
    const strip = new Strip([RED, BLUE], arrows());
    const segs = render(strip);
    const end = segs[segs.length - 1]!;
    expect(end.style?.color?.name).toBe(BLUE.edgeStyle("right", OPTIONS).bgcolor?.name);
    expect(end.style?.bgcolor).toBeUndefined();
  });

  it("middle join fg = left.right-edge.bg, bg = right.left-edge.bg", () => {
    const strip = new Strip([RED, BLUE], arrows());
    const segs = render(strip);
    const mid = segs[2]!;
    expect(mid.style?.color?.name).toBe(RED.edgeStyle("right", OPTIONS).bgcolor?.name);
    expect(mid.style?.bgcolor?.name).toBe(BLUE.edgeStyle("left", OPTIONS).bgcolor?.name);
  });
});

// [LAW:dataflow-not-control-flow] The powerline seam is a
// pure function of the input edge colors. Background color is paint, never
// structure: when the two edge bgs MATCH the chevron is still emitted, its ink
// lifted off the shared ground so it shows — a same-bg boundary between two
// distinct items survives as a real, visible seam; equal bg does not coalesce
// them. The one thing that elides the separator is the ABSENCE of a left color
// to paint (no bg, or the terminal default) — that is paint logic (nothing to
// paint), not bg deciding structure. See the no-bg suite further below.
describe("powerline same-bg structural join", () => {
  const RED_A = cell(" a ", "white on red");
  const RED_B = cell(" b ", "white on red");
  const BLUE_C = cell(" c ", "white on blue");
  const mid = (a: string | Style, b: string | Style, options: RenderOptions = OPTIONS): Segment =>
    render(new Strip([cell(" a ", a), cell(" b ", b)], arrows()), options)[2]!;

  it("emits the mid-join chevron structurally even when both neighbors share a bg", () => {
    const strip = new Strip([RED_A, RED_B], arrows());
    expect(render(strip).map((s) => s.text)).toEqual(["<", " a ", ">", " b ", ">"]);
  });

  it("draws the equal-bg mid-join as the arrow, its ink another slot than the ground it shares", () => {
    const arrow = render(new Strip([RED_A, RED_B], arrows()))[2]!;
    expect(arrow.text).toBe(">");
    expect(arrow.style?.bgcolor?.name).toBe("red");
    // Red as the default terminal theme draws it, walked along its lightness:
    // the nearest slot that is not red is black.
    expect(arrow.style?.color?.number).toBe(0);
    expect(arrow.style?.color?.isSystemDefined).toBe(true);
    expect(standsOffAsDrawn(arrow.style!)).toBe(true);
  });

  it("lifts ink the eye cannot tell from its ground; a visible difference keeps the arrow as it was", () => {
    const near = mid("white on #402020", "white on #412121");
    expect(near.text).toBe(">");
    expect(near.style?.color?.value?.hex).not.toBe("#402020");
    expect(standsOffAsDrawn(near.style!)).toBe(true);
    const far = mid("white on #402020", "white on #204040");
    expect(far.text).toBe(">");
    expect(far.style?.color?.value?.hex).toBe("#402020");
  });

  it("knows one palette slot by any of its spellings, and two slots apart", () => {
    const ink = (a: string | Style, b: string) => mid(a, b).style!.color!;
    expect(ink("white on red", "white on color(1)").number).not.toBe(1);
    // An EIGHT_BIT spec on 0–15 is the same theme slot.
    const slot = new Style({ color: "white", bgcolor: new ColorSpec("color(1)", ColorDepth.EIGHT_BIT, 1) });
    expect(ink(slot, "white on red").number).not.toBe(1);
    // Two slots apart, the arrow is the left one.
    expect(ink("white on red", "white on green").name).toBe("red");
    expect(ink("white on color(1)", "white on color(9)").name).toBe("color(1)");
  });

  it("tells two theme-drawn mixes apart by what they mix, however their ends are spelled", () => {
    const blend = (to: string, from = "blue") => ColorSpec.blend(ColorSpec.parse(from), ColorSpec.parse(to), 0.5);
    const arrow = (a: ColorSpec, b: ColorSpec) => mid(new Style({ color: "white", bgcolor: a }), new Style({ color: "white", bgcolor: b }));
    // One mix, however spelled: its ink moves to one of the theme's slots,
    // never to an RGB the terminal could draw as the mix itself.
    for (const same of [arrow(blend("red"), blend("red")), arrow(blend("red"), blend("red", "color(4)"))]) {
      expect(same.text).toBe(">");
      expect(same.style?.color?.isSystemDefined).toBe(true);
      expect(standsOffAsDrawn(same.style!)).toBe(true);
    }
    // Two mixes apart, the arrow is the left one.
    expect(arrow(blend("red"), blend("green")).style?.color?.name).toBe(blend("red").name);
  });

  // Two grounds apart in truecolor that a lower depth draws as one color: the
  // arrow would be drawn in the very color it sits on at that depth, so its
  // ink is lifted there, and left as it is above it.
  it.each([
    ["256 colors", ColorDepth.EIGHT_BIT, "#107030", "#003070"],
    ["ansi", ColorDepth.STANDARD, "#f06050", "#e02040"],
  ] as const)("measures the seam on the colors drawn at %s", (_, depth, a, b) => {
    const [ca, cb] = [a, b].map((c) => ColorSpec.parse(c)) as [ColorSpec, ColorSpec];
    expect(Oklch.fromRgba(ca.value!).deltaE(Oklch.fromRgba(cb.value!))).toBeGreaterThanOrEqual(SEAM_MIN_DELTA_E);
    expect(ca.downgrade(depth).number).toBe(cb.downgrade(depth).number);
    const strip = new Strip([cell(" a ", `white on ${a}`), cell(" b ", `white on ${b}`)], arrows());
    const arrow = (colorSystem: ColorDepth) => render(strip, { maxWidth: 80, colorSystem })[2]!;
    expect(arrow(ColorDepth.TRUECOLOR).style?.color?.value?.hex).toBe(a);
    const lifted = arrow(depth);
    expect(standsOffAsDrawn(lifted.style!, depth)).toBe(true);
    // The ink is the entry the depth draws, the color that was measured, so a
    // reader at another depth — an export of the recording — sees it too.
    expect(lifted.style!.color!.name).toBe(lifted.style!.drawnColors(depth).color!.name);
    expect(lifted.style!.color!.name).not.toBe(ca.downgrade(depth).name);
    // renderToString hands its own depth to the renderables it encodes.
    expect(renderToString(strip, { colorSystem: depth, width: 80 })).toContain(`\x1b[${lifted.style!.toSgrCodes(depth)}m>`);
  });

  it("measures a translucent background as the color it is drawn in", () => {
    const drawnGround = (bg: string) => new Style({ bgcolor: bg }).drawnColors().bgcolor?.value?.hex;
    expect(mid("white on #FFFFFF0A", "white on #FFFFFF60").style?.color?.value?.hex).toBe(drawnGround("#FFFFFF0A"));
    const lifted = mid("white on #FFFFFF60", "white on #FFFFFF61");
    expect(lifted.style?.color?.value?.hex).not.toBe(drawnGround("#FFFFFF60"));
    expect(standsOffAsDrawn(lifted.style!)).toBe(true);
    // The arrow continues its cell: drawn in the left ground as the writer
    // draws it, opaque, never composited again over the ground it enters.
    const arrow = mid("white on #FFFFFF60", "white on #FFFFFF0A");
    expect(arrow.style?.color?.value?.hex).toBe(drawnGround("#FFFFFF60"));
    expect(arrow.style?.color?.value?.alpha).toBe(1);
  });

  it("lifts the arrow's ink along the left ground's own lightness, the least step, on the right item's ground", () => {
    // Two grounds the eye cannot tell apart, but not one color.
    const arrow = mid("white on #402020", "white on #412121");
    expect(arrow.style?.bgcolor?.value?.hex).toBe("#412121");
    expect(arrow.style?.color?.value?.hex).toBe("#361718");
    const [from, to] = [ColorSpec.parse("#402020").value!, arrow.style!.color!.value!].map((c) => Oklch.fromRgba(c)) as [Oklch, Oklch];
    // Chroma and hue held, but for the 8-bit rounding of the color drawn.
    expect(Math.abs(to.c - from.c)).toBeLessThan(0.002);
    expect(Math.abs(to.h - from.h)).toBeLessThan(2);
    // A dark ground is nearer the floor going darker.
    expect(to.l).toBeLessThan(from.l);
  });

  it("draws the powerline arrow at every join, one ground or two, and its lead as the arrow in reverse video", () => {
    const segs = render(new Strip([RED_A, RED_B, BLUE_C], SEPARATOR_STYLES.powerline));
    // The literals, so a changed shape cannot pass by comparing it to itself.
    expect(segs.map((s) => s.text).filter((_, i) => i % 2 === 0)).toEqual(["\ue0b0", "\ue0b0", "\ue0b0", "\ue0b0"]);
    expect(segs[0]!.style?.color?.name).toBe(RED_A.edgeStyle("left", OPTIONS).bgcolor?.name);
    expect(segs[0]!.style?.reverse).toBe(true);
    expect(segs[0]!.style?.bgcolor).toBeUndefined();
  });

  it("still emits a visible arrow when neighbor bgs differ", () => {
    const strip = new Strip([RED, BLUE], arrows());
    const mid = render(strip)[2]!;
    expect(mid.text).toBe(">");
    expect(mid.style?.color?.name).toBe(RED.edgeStyle("right", OPTIONS).bgcolor?.name);
    expect(mid.style?.bgcolor?.name).toBe(BLUE.edgeStyle("left", OPTIONS).bgcolor?.name);
  });
});

// A join is painted in whichever neighbour has a bg: the arrow in the LEFT bg
// (the color bleeding right), the lead in the RIGHT bg when only it has one —
// the same data rule that makes the start cap the lead (left === null ⇒ no left
// bg). With neither there is nothing to paint, so nothing is emitted. This is
// paint logic, not bg deciding structure: two items with REAL equal bgs still
// emit (see above).
describe("powerline no-bg edges paint nothing", () => {
  const FG_A = cell("a", "red"); // fg only — no bgcolor
  const FG_B = cell("b", "blue"); // fg only — no bgcolor

  it("assigns a role-colored cap only to the item whose ground survived fitting", () => {
    const mark: JoinCell = { glyph: "|", fg: { role: "strip.separator" }, bg: "ground" };
    const caps = { lead: [mark], tail: [mark] };
    const separator = new CellSeparator(SEPARATORS.powerline, { glyph: caps, ascii: caps });
    const [lead, tail] = render(new Strip([FG_A, BLUE, FG_B], separator)).filter(s => s.text === "|");
    expect(joinOwners(lead?.style?.anchor)).toEqual({ left: null, right: BLUE });
    expect(joinOwners(tail?.style?.anchor)).toEqual({ left: BLUE, right: null });
  });

  it("keeps the separate owners of two embedded caps painted by the theme", () => {
    const mark = (glyph: string): JoinCell => ({ glyph, fg: { role: "strip.separator" }, bg: "ground" });
    const caps = { lead: [mark("[")], tail: [mark("]")] };
    const separator = new CellSeparator(SEPARATORS.wrapper, { glyph: caps, ascii: caps });
    const row = render(new Strip([FG_A, FG_B], separator));
    expect(row.map(s => s.text).join("")).toBe("[a][b]");
    expect(joinOwners(row[2]?.style?.anchor)).toEqual({ left: FG_A, right: null });
    expect(joinOwners(row[3]?.style?.anchor)).toEqual({ left: null, right: FG_B });
  });

  it("emits no separator anywhere when items are fg-only (no bg to bleed)", () => {
    const strip = new Strip([FG_A, FG_B], arrows());
    // start, mid and end each have no bg on either side, so all paint nothing
    // — no glyph appears.
    expect(render(strip).map((s) => s.text)).toEqual(["a", "b"]);
  });

  it("a left item WITH a bg still bleeds into a right item without one", () => {
    const strip = new Strip([RED, FG_B], arrows());
    const mid = render(strip)[2]!;
    expect(mid.text).toBe(">");
    expect(mid.style?.color?.name).toBe(RED.edgeStyle("right", OPTIONS).bgcolor?.name);
    expect(mid.style?.bgcolor).toBeUndefined();
  });

  it("a left item WITH a bg is tailed into a right item without one", () => {
    const strip = new Strip([RED, FG_B], arrows({ lead: "(", tail: ")" }));
    expect(render(strip).map((s) => s.text)).toEqual(["(", " red ", ")", "b"]);
  });

  it("a right item WITH a bg is led in from a left item without one", () => {
    const strip = new Strip([FG_A, RED], arrows());
    const segs = render(strip);
    expect(segs.map((s) => s.text)).toEqual(["a", "<", " red ", ">"]);
    expect(segs[1]!.style?.color?.name).toBe(RED.edgeStyle("left", OPTIONS).bgcolor?.name);
    expect(segs[1]!.style?.bgcolor).toBeUndefined();
  });

  it("an explicit terminal-default bg counts as no bg (transparent — nothing to paint)", () => {
    // `… on default` is a real ColorSpec (not undefined) but renders as the
    // terminal background. It must behave like a fg-only edge: no separator.
    const DEF_A = cell("a", "red on default");
    const DEF_B = cell("b", "blue on default");
    const strip = new Strip([DEF_A, DEF_B], arrows());
    expect(render(strip).map((s) => s.text)).toEqual(["a", "b"]);
  });
});

describe("SEPARATOR_STYLES.capsule", () => {
  const ASCII: RenderOptions = { ...OPTIONS, asciiOnly: true };

  it("opens a run with its open cap and closes it with its close cap, each in the run's ground", () => {
    const segs = render(new Strip([RED], SEPARATOR_STYLES.capsule), ASCII);
    expect(segs.map((s) => s.text)).toEqual(["(", " red ", ")"]);
    for (const cap of [segs[0]!, segs[2]!]) {
      expect(cap.style?.color?.name).toBe("red");
      expect(cap.style?.bgcolor).toBeUndefined();
    }
  });

  it("closes the left pill, spaces, and opens the right one between items", () => {
    const segs = render(new Strip([RED, BLUE], SEPARATOR_STYLES.capsule), ASCII);
    expect(segs.map((s) => s.text)).toEqual(["(", " red ", ")", " ", "(", " blue ", ")"]);
    expect(segs[2]!.style?.color?.name).toBe("red");
    expect(segs[4]!.style?.color?.name).toBe("blue");
  });

  it("draws the rounded glyphs where the output is not ASCII-only", () => {
    expect(render(new Strip([RED], SEPARATOR_STYLES.capsule)).map((s) => s.text)).toEqual(["\ue0b6", " red ", "\ue0b4"]);
  });
});

describe("SEPARATOR_STYLES.plain", () => {
  it("emits empty caps and a separator between items", () => {
    expect(render(new Strip([RED, BLUE], SEPARATOR_STYLES.plain)).map((s) => s.text)).toEqual([" red ", " | ", " blue "]);
  });

  it("emits no separator for a single item", () => {
    expect(render(new Strip([RED], SEPARATOR_STYLES.plain)).map((s) => s.text)).toEqual([" red "]);
  });

  it("joins items with no ground, since its seam paints with neither neighbour's", () => {
    const segs = render(new Strip([cell("docs", "cyan"), cell("guide", "cyan")], SEPARATOR_STYLES.plain));
    expect(segs.map((s) => s.text)).toEqual(["docs", " | ", "guide"]);
  });

  it("draws the separator in the theme's strip.separator color", () => {
    const themed: RenderOptions = { ...OPTIONS, theme: new Theme({ "strip.separator": "magenta" }) };
    expect(render(new Strip([RED, BLUE], SEPARATOR_STYLES.plain), themed)[1]!.style?.color?.name).toBe("magenta");
    expect(render(new Strip([RED, BLUE], SEPARATOR_STYLES.plain))[1]!.style?.color?.name).toBe("bright_black");
  });
});

describe("gradientSeam", () => {
  const ramp = (steps?: number) => new CellSeparator(gradientSeam(steps), END_CAPS.flat);
  const FF0000 = cell(" a ", "on #ff0000");
  const BLUE00FF = cell(" b ", "on #0000ff");
  // The colors ramp cells show on screen, as `depth` draws them, two to a
  // cell, its left half and its right: a space shows its ground across the
  // cell, a left half block its ink and then its ground. Under reverse video
  // the ground is the style's `color`.
  const shown = (segs: readonly Segment[], depth?: ColorDepth): ColorSpec[] =>
    segs.flatMap(({ text, style }) => {
      const drawn = style!.drawnColors(depth);
      const [ink, ground] = style!.reverse ? [drawn.bgcolor, drawn.color] : [drawn.color, drawn.bgcolor];
      const halves = new Map([[" ", [ground, ground]], ["▌", [ink, ground]]]).get(text);
      if (halves === undefined) throw new Error(`no ramp cell is drawn as ${JSON.stringify(text)}`);
      return halves.map((c) => c!);
    });

  it("fills each cell with one color, sampled at its middle of the way from the left ground to the right", () => {
    const strip = new Strip([FF0000, BLUE00FF], ramp(3));
    const segs = render(strip);
    expect(segs.map((s) => s.text)).toEqual([" a ", " ", " ", " ", " b "]);
    expect(shown(segs.slice(1, 4)).map((c) => c.value!.hex)).toEqual(
      [1, 1, 3, 3, 5, 5].map((k) => blendRgb(new ColorRgba(255, 0, 0), new ColorRgba(0, 0, 255), k / 6).hex),
    );
    expect(renderToString(strip, { asciiOnly: true })).toBe(renderToString(strip));
  });

  it("renders empty at endpoints", () => {
    const strip = new Strip([FF0000], ramp(4));
    expect(render(strip).map((s) => s.text)).toEqual([" a "]);
  });

  it("renders empty when an item lacks an edge bgcolor", () => {
    const noBg = cell(" x ", "white");
    const strip = new Strip([FF0000, noBg], ramp(2));
    expect(render(strip).map((s) => s.text)).toEqual([" a ", " x "]);
  });

  it("ramps between the shades a theme draws its named neighbours in, in export", () => {
    const strip = new Strip([cell(" a ", "white on blue"), cell(" b ", "white on red")], ramp(2));
    const [row] = exportLines(render(strip), ATOM_ONE_DARK);
    const grounds = row!.map((run) => run.look.background as ColorRgba);
    const blue = ATOM_ONE_DARK.ansiColors.get(4);
    const red = ATOM_ONE_DARK.ansiColors.get(1);
    expect([grounds[0]!.hex, grounds.at(-1)!.hex]).toEqual(["#61afef", "#e06c75"]);
    expect(grounds.slice(1, -1).map((c) => c.hex)).toEqual([1, 3].map((k) => blendRgb(blue, red, k / 4).hex));
  });

  it("draws nothing beside a default ground, which is no color to ramp from", () => {
    const strip = new Strip([cell(" a ", "white on default"), cell(" b ", "white on red")], ramp(1));
    expect(render(strip).map((s) => s.text)).toEqual([" a ", " b "]);
  });

  it("ramps between translucent grounds as their cells draw them", () => {
    const strip = new Strip([cell(" a ", "white on #ffffff80"), cell(" b ", "white on #ff0000")], ramp(1));
    const [, join] = render(strip);
    const seen = new ColorRgba(255, 255, 255, 128 / 255).compositeOver(new ColorRgba(0, 0, 0));
    expect(shown([join!]).map((c) => c.value!.hex)).toEqual([0.5, 0.5].map((t) => blendRgb(seen, new ColorRgba(255, 0, 0), t).hex));
  });

  it("defaults to steps=4", () => {
    const strip = new Strip([FF0000, BLUE00FF], ramp());
    const segs = render(strip);
    expect(segs.map((s) => s.text)).toEqual([" a ", " ", " ", " ", " ", " b "]);
  });

  it("refuses a step count that is no positive whole number of cells", () => {
    for (const steps of [0, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => gradientSeam(steps), String(steps)).toThrow(`gradientSeam steps must be a positive whole number of cells, got ${steps}`);
    }
  });

  // A ground `gap` lighter than `base` along its own lightness: ΔE_OK `gap`
  // apart but for the 8-bit rounding of the color drawn.
  const lighter = (base: string, gap: number): string => {
    const from = Oklch.fromRgba(ColorSpec.parse(base).value!);
    return new Oklch(from.l + gap, from.c, from.h).toRgba().hex;
  };
  const RAMPS = [
    ["grey grounds ΔE 0.1 apart", "#303030", lighter("#303030", 0.1), 4],
    ["blue grounds ΔE 0.1 apart", "#336699", lighter("#336699", 0.1), 4],
    ["grounds ΔE 0.1 apart, across a 60-cell fill", "#336699", lighter("#336699", 0.1), 60],
    ["far grounds", "#ff0066", "#00ccff", 4],
    ["far grounds, across a 60-cell fill", "#ff0066", "#00ccff", 60],
  ] as const;
  const rampOf = (left: string, right: string, steps: number, colorSystem: ColorDepth): Segment[] =>
    [...ramp(steps).join(cell(" a ", `#e0e0e0 on ${left}`), cell(" b ", `#e0e0e0 on ${right}`), { index: 1 }).render({ maxWidth: 200, colorSystem })];

  // The ramp's order is asserted at truecolor, where it is drawn exactly. At
  // 256 colors and at sixteen each cell is its sample's nearest entry (pinned
  // below), and the table ranks entries by RGB distance, not by how far they
  // look, so one band's entry can sit a hair nearer the left ground, as seen,
  // than the band before it. The order there is the table's, not the ramp's.
  it.each(RAMPS)("draws %s at truecolor as a ramp that never turns back", (_, left, right, steps) => {
    const drawn = [ColorSpec.parse(left), ...shown(rampOf(left, right, steps, ColorDepth.TRUECOLOR), ColorDepth.TRUECOLOR), ColorSpec.parse(right)].map(
      (c) => c.fixedValue!,
    );
    // Each channel moves one way only, from the left ground's to the right's:
    // the path it travels is no longer than the gap between its ends, so a
    // channel the two grounds share does not move at all.
    for (const channel of ["red", "green", "blue"] as const) {
      const path = drawn.slice(1).reduce((sum, c, i) => sum + Math.abs(c[channel] - drawn[i]![channel]), 0);
      expect(path, channel).toBe(Math.abs(drawn.at(-1)![channel] - drawn[0]![channel]));
    }
    // And seen, each half cell is no nearer the left ground than the one before it, nor farther from the right.
    const [from, to] = [Oklch.fromRgba(drawn[0]!), Oklch.fromRgba(drawn.at(-1)!)];
    const seen = drawn.map((c) => Oklch.fromRgba(c));
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]!.deltaE(from), `from the left at ${i}`).toBeGreaterThanOrEqual(seen[i - 1]!.deltaE(from));
      expect(seen[i]!.deltaE(to), `to the right at ${i}`).toBeLessThanOrEqual(seen[i - 1]!.deltaE(to));
    }
  });

  // [LAW:dataflow-not-control-flow] The lift is the rule every seam cell
  // passes, and a cell inked in the terminal's ground gives it nothing to move:
  // each cell is its own sample as the depth rounds it, between grounds alike
  // as much as between any others.
  it.each([
    ["truecolor", ColorDepth.TRUECOLOR],
    ["256", ColorDepth.EIGHT_BIT],
    ["ansi", ColorDepth.STANDARD],
  ] as const)("draws every cell in its own sample at %s, lifted by nothing", (_, depth) => {
    for (const [left, right, steps] of [["#303030", "#303030", 4], ...RAMPS.map(([, l, r, n]) => [l, r, n] as const)] as const) {
      const samples = Array.from({ length: steps }, (_, i) => {
        const sample = new Style({ bgcolor: ColorSpec.blend(ColorSpec.parse(left), ColorSpec.parse(right), (i + 1 / 2) / steps) }).drawnColors(depth).bgcolor!.name;
        return [sample, sample];
      }).flat();
      expect(shown(rampOf(left, right, steps, depth), depth).map((c) => c.name), `${left} to ${right} in ${steps}`).toEqual(samples);
    }
  });
});

// [LAW:locality-or-seam] The bg constraint that the separator needs lives at the
// edge of the item, not as a uniform-bg constraint on the interior. These
// tests pin that contract: a RichText with varying-bg spans reports its
// edge styles accurately, and separators paint transitions using those edges.
describe("edge-aware separator protocol with varying interior styling", () => {
  it("RichText.edgeStyle returns base style for unspanned text", () => {
    const r = cell("hello", "white on red");
    expect(r.edgeStyle("left", OPTIONS).bgcolor?.name).toBe("red");
    expect(r.edgeStyle("right", OPTIONS).bgcolor?.name).toBe("red");
  });

  it("RichText.edgeStyle reports span-overridden bg at the matching edge", () => {
    let r = new RichText("hello", { style: "white on red", end: "" });
    // Spans override bg on the right edge.
    r = r.stylize("on green", 4, 5);
    expect(r.edgeStyle("left", OPTIONS).bgcolor?.name).toBe("red");
    expect(r.edgeStyle("right", OPTIONS).bgcolor?.name).toBe("green");
  });

  it("RichText.edgeStyle leaves out a span that ends one column short of the edge", () => {
    // A span's end is exclusive: [0, 1) covers column 0 alone, so the right
    // edge — column 1 — is the base style. An inclusive end would paint the
    // separator in a color that is not on the boundary column.
    let r = new RichText("ab", { style: "white on red", end: "" });
    r = r.stylize("on green", 0, 1);
    expect(r.edgeStyle("left", OPTIONS).bgcolor?.name).toBe("green");
    expect(r.edgeStyle("right", OPTIONS).bgcolor?.name).toBe("red");
  });

  it("a separator paints the transition using the actual edge bgs", () => {
    let left = new RichText("ab", { style: "white on red", end: "" });
    left = left.stylize("on yellow", 1, 2); // right edge becomes yellow
    let right = new RichText("cd", { style: "white on blue", end: "" });
    right = right.stylize("on green", 0, 1); // left edge is green
    const strip = new Strip([left, right], arrows());
    const segs = render(strip);
    const mid = segs.find((s) => s.text === ">")!;
    expect(mid.style?.color?.name).toBe("yellow");
    expect(mid.style?.bgcolor?.name).toBe("green");
  });

  it("empty RichText falls back to base style at both edges", () => {
    const r = cell("", "white on red");
    expect(r.edgeStyle("left", OPTIONS).bgcolor?.name).toBe("red");
    expect(r.edgeStyle("right", OPTIONS).bgcolor?.name).toBe("red");
  });
});

// A cell's style may be a theme name, which is a color only against the theme
// of the render drawing it. That is why a separator reads edges from inside the
// renderable it returns rather than in `join` — these pin the deferral, which
// a separator reading edges eagerly would pass every test above.
describe("edge styles resolved against the render's theme", () => {
  const THEMED: RenderOptions = {
    maxWidth: 80,
    theme: new Theme({ "strip.lead": "white on red", "strip.tail": "white on blue" }),
  };

  it("RichText.edgeStyle resolves a theme name through the render's theme", () => {
    const r = cell("hello", "strip.lead");
    expect(r.edgeStyle("left", THEMED).bgcolor?.name).toBe("red");
    expect(r.edgeStyle("right", THEMED).bgcolor?.name).toBe("red");
  });

  it("resolves a span's theme name at the edge the span covers", () => {
    let r = cell("ab", "strip.lead");
    r = r.stylize("strip.tail", 1, 2);
    expect(r.edgeStyle("left", THEMED).bgcolor?.name).toBe("red");
    expect(r.edgeStyle("right", THEMED).bgcolor?.name).toBe("blue");
  });

  it("a separator paints the transition in the theme's colors", () => {
    const strip = new Strip(
      [cell(" lead ", "strip.lead"), cell(" tail ", "strip.tail")],
      arrows(),
    );
    const mid = render(strip, THEMED).find((s) => s.text === ">")!;
    expect(mid.style?.color?.name).toBe("red");
    expect(mid.style?.bgcolor?.name).toBe("blue");
  });
});

describe("Strip measure", () => {
  const UNBOUNDED: RenderOptions = { maxWidth: Number.MAX_SAFE_INTEGER };
  const drawnWidth = (strip: Strip, options: RenderOptions): number =>
    cellLen(render(strip, options).map((s) => s.text).join(""));

  it.each([
    ["SEPARATOR_STYLES.powerline", SEPARATOR_STYLES.powerline],
    ["SEPARATOR_STYLES.capsule", SEPARATOR_STYLES.capsule],
    ["SEPARATOR_STYLES.plain", SEPARATOR_STYLES.plain],
    ["gradientSeam(3)", new CellSeparator(gradientSeam(3), END_CAPS.flat)],
  ])("measures at the width it draws, not the width offered, with a %s", (_name, joiner) => {
    const strip = new Strip([RED, BLUE, GREEN], joiner);
    const { maximum } = Measurement.get(UNBOUNDED, strip);
    expect(maximum).toBe(drawnWidth(strip, UNBOUNDED));
    expect(maximum).toBeLessThan(40);
  });

  it("measures the joins it draws at the options it is measured with", () => {
    // An ASCII-only output draws the powerline set flat at the start, so the
    // lead cell is gone from the measurement too.
    const strip = new Strip([RED, BLUE], SEPARATOR_STYLES.powerline);
    const ascii: RenderOptions = { ...UNBOUNDED, asciiOnly: true };
    expect(Measurement.get(ascii, strip).maximum).toBe(drawnWidth(strip, ascii));
    expect(Measurement.get(ascii, strip).maximum).toBe(Measurement.get(UNBOUNDED, strip).maximum - 1);
  });

  it("measures one width as both bounds, since its row never narrows", () => {
    const strip = new Strip([cell("one two", "on red"), cell("three", "on blue")], SEPARATOR_STYLES.plain);
    expect(Measurement.get(UNBOUNDED, strip)).toEqual(new Measurement(7 + 3 + 5, 7 + 3 + 5));
  });

  it("keeps every item when a Table squeezes the column it sits in", () => {
    const strip = new Strip(
      [new RichText(" alpha beta ", { style: "on red", end: "", noWrap: true }),
        new RichText(" gamma delta ", { style: "on blue", end: "", noWrap: true })],
      SEPARATOR_STYLES.powerline,
    );
    const table = new Table({ showHeader: false }).addRow(strip, "a long neighbour that would gladly take every column it is offered");
    expect(renderToString(table, { colorSystem: null, width: 50 })).toContain(" gamma delta ");
  });

  it("measures an empty strip as no cells, as it draws none", () => {
    expect(Measurement.get(UNBOUNDED, new Strip([], SEPARATOR_STYLES.powerline))).toEqual(new Measurement(0, 0));
  });
});

describe("CellSeparator", () => {
  const LEFT_BG = { edge: "left", part: "bg" } as const;
  const RIGHT_BG = { edge: "right", part: "bg" } as const;
  const arrow: JoinCell = { glyph: ">", fg: LEFT_BG, bg: RIGHT_BG };
  const seamForm = (form: Partial<SeamForm> = {}): SeamForm => ({ seam: [arrow], ...form });
  const capsForm = (form: Partial<CapsForm> = {}): CapsForm => ({ lead: [], tail: [], ...form });
  // Every part named in the glyph form; the ascii form plain arrows, flat.
  const joiner = ({ lead = [], tail = [], ...seam }: Partial<SeamForm & CapsForm>) =>
    new CellSeparator({ glyph: seamForm(seam), ascii: seamForm() }, { glyph: capsForm({ lead, tail }), ascii: capsForm() });

  it("draws ground as the fg in reverse video: SGR 7, the fg the cell's bg color, no bg", () => {
    const lead = render(new Strip([RED], SEPARATOR_STYLES.powerline))[0]!;
    expect(lead.style?.reverse).toBe(true);
    expect(lead.style?.color?.name).toBe("red");
    expect(lead.style?.bgcolor).toBeUndefined();
    expect(renderToString(new Strip([RED], SEPARATOR_STYLES.powerline), { colorSystem: ColorDepth.STANDARD, width: 80 })).toMatch(/^\x1b\[7;31m\ue0b0/);
  });

  it("refuses a lead that names the left neighbour", () => {
    expect(() => joiner({ lead: [{ glyph: ">", fg: LEFT_BG, bg: "ground" }] })).toThrow(/glyph lead\[0\] names the left neighbour, which this part is drawn without/);
  });

  it("refuses a tail that names the right neighbour, inside a mix too", () => {
    const fg = { mix: [LEFT_BG, RIGHT_BG, 0.5] } as const;
    expect(() => joiner({ tail: [{ glyph: ">", fg, bg: "ground" }] })).toThrow(/glyph tail\[0\] names the right neighbour/);
  });

  it("refuses ground inside a mix, whose color nobody knows", () => {
    // A shape authored as data reaches the separator without the type's say.
    const fg = { mix: [LEFT_BG, "ground", 0.5] } as unknown as JoinCell["fg"];
    expect(() => joiner({ seam: [{ glyph: ">", fg, bg: RIGHT_BG }] })).toThrow(/seam\[0\] mixes ground/);
  });

  it("refuses a cell with ground on both sides", () => {
    expect(() => joiner({ seam: [{ glyph: ">", fg: "ground", bg: "ground" }] })).toThrow(/seam\[0\] has ground on both sides/);
  });

  it("refuses oneOf members of different widths", () => {
    expect(() => joiner({ seam: [{ glyph: { oneOf: [">", ">>"] }, fg: LEFT_BG, bg: RIGHT_BG }] })).toThrow(/different widths/);
  });

  it("refuses a color that is no Paint, and a mix outside 0..1", () => {
    const bad = (fg: unknown) => () => joiner({ seam: [{ glyph: ">", fg: fg as JoinCell["fg"], bg: RIGHT_BG }] });
    expect(bad({})).toThrow(/seam\[0\] has a color that is not a Paint/);
    expect(bad({ edge: "left", part: "ink" })).toThrow(/not a Paint/);
    expect(bad({ mix: [LEFT_BG, RIGHT_BG, 1.5] })).toThrow(/mixes at 1.5, outside 0..1/);
    expect(bad({ mix: [LEFT_BG, RIGHT_BG, Number.NaN] })).toThrow(/outside 0..1/);
  });

  it("keeps a frozen copy, so the caller's shape cannot change it afterwards", () => {
    const seam: JoinCell[] = [arrow];
    const j = joiner({ seam });
    seam.push(arrow);
    expect(render(new Strip([RED, BLUE], j)).map((s) => s.text)).toEqual([" red ", ">", " blue "]);
    expect(Object.isFrozen(SEPARATOR_STYLES.powerline.seam.glyph.seam[0])).toBe(true);
    expect(Object.isFrozen(SEPARATORS.prism.glyph.seam[0])).toBe(true);
    expect(Object.isFrozen(END_CAPS.bubble.glyph.lead[0])).toBe(true);
  });

  it("reads which neighbours need a ground off the form it draws", () => {
    // The glyph seam names no neighbour; the ascii seam needs both grounds, so
    // in ASCII a groundless neighbour is an endpoint.
    const plain: JoinCell = { glyph: "│", fg: { role: "strip.separator" }, bg: "ground" };
    const j = new CellSeparator(
      { glyph: seamForm({ seam: [plain] }), ascii: seamForm() },
      { glyph: capsForm(), ascii: capsForm({ lead: [{ glyph: "<", fg: RIGHT_BG, bg: "ground" }] }) },
    );
    const text = render(new Strip([cell("a", ""), cell("b", "on blue")], j), { ...OPTIONS, asciiOnly: true }).map((s) => s.text).join("");
    expect(text).toBe("a<b");
  });

  it("refuses a shape that is not cells, naming the part", () => {
    expect(() => new CellSeparator({ glyph: seamForm(), ascii: seamForm() }, { glyph: { tail: [] }, ascii: capsForm() } as unknown as EndCaps)).toThrow(/glyph lead is not a list of cells/);
    expect(() => joiner({ seam: [{ ...arrow, glyph: 5 as unknown as string }] })).toThrow(/seam\[0\] has a glyph that is neither/);
    expect(() => joiner({ seam: [{ ...arrow, glyph: { oneOf: "ab" as unknown as string[] } }] })).toThrow(/seam\[0\] has a glyph that is neither/);
  });

  it("treats a neighbour as missing when any part needs its ground, not only the seam", () => {
    // The seam names no neighbour; the lead paints the right ground. A
    // groundless right item gets no lead, so no colorless reversed block.
    const bar: JoinCell = { glyph: "│", fg: { role: "strip.separator" }, bg: "ground" };
    const j = joiner({ seam: [bar], lead: [{ glyph: "\ue0b0", fg: "ground", bg: RIGHT_BG }] });
    expect(render(new Strip([cell("a", "")], j)).map((s) => s.text)).toEqual(["a"]);
  });

  it("refuses an ascii form that is not ASCII", () => {
    expect(() => new CellSeparator({ glyph: seamForm(), ascii: seamForm({ seam: [{ ...arrow, glyph: "\ue0b0" }] }) }, END_CAPS.flat)).toThrow(
      /ascii seam\[0\] is not ASCII/,
    );
  });
});

describe("oneOf picks per seam", () => {
  const CHOICES = ["a", "b", "c", "d"];
  const pick: JoinCell = { glyph: { oneOf: CHOICES }, fg: { role: "strip.separator" }, bg: "ground" };
  const picks: SeamForm = { seam: [pick] };
  const varied = new CellSeparator({ glyph: picks, ascii: picks }, END_CAPS.flat);
  // Every item the same color, so nothing but the seam's index can tell two seams apart.
  const items = Array.from({ length: 16 }, () => cell("-", "white on red"));
  const seams = (options: RenderOptions = OPTIONS) => render(new Strip(items, varied), options).filter((s) => s.text !== "-").map((s) => s.text);

  it("varies the glyph from seam to seam between the same two colors", () => {
    const drawn = seams();
    expect(drawn).toHaveLength(15);
    expect(drawn.every((g) => CHOICES.includes(g))).toBe(true);
    expect(new Set(drawn).size).toBeGreaterThan(1);
  });

  it("picks a wrap's tail and lead independently though they share an index", () => {
    const none: SeamForm = { seam: [] };
    const ends: CapsForm = { lead: [pick], tail: [pick] };
    const caps = new CellSeparator({ glyph: none, ascii: none }, { glyph: ends, ascii: ends });
    const differ = Array.from({ length: 16 }, (_, index) => {
      const lead = [...caps.join(null, items[0]!, { index }).render(OPTIONS)][0]!.text;
      const tail = [...caps.join(items[0]!, null, { index }).render(OPTIONS)][0]!.text;
      return lead !== tail;
    });
    expect(differ.some(Boolean)).toBe(true);
  });
});

describe("SEPARATOR_STYLES, the bundled definitions", () => {
  const NAMES = ["powerline", "prism", "slant", "backslant", "flame", "pixel", "ice", "bubble", "capsule", "wrapper", "metro", "stitch", "torn", "plain"];
  const ASCII: RenderOptions = { ...OPTIONS, asciiOnly: true };
  const joinText = (segs: Segment[], items: readonly RichText[]): string[] => {
    const itemTexts = new Set(items.map((i) => i.plain));
    return segs.filter((s) => !itemTexts.has(s.text)).map((s) => s.text);
  };

  it("names every definition the ticket ships, and is frozen", () => {
    expect(Object.keys(SEPARATOR_STYLES).sort()).toEqual([...NAMES].sort());
    expect(Object.isFrozen(SEPARATOR_STYLES)).toBe(true);
  });

  it.each(NAMES)("%s draws every seam at one width, in either form", (name) => {
    const joiner = separatorNamed(name);
    const items = [RED, BLUE, GREEN, RED, BLUE, GREEN, RED];
    for (const options of [OPTIONS, ASCII]) {
      const widths = Array.from({ length: items.length - 1 }, (_, i) =>
        [...joiner.join(items[i]!, items[i + 1]!, { index: i + 1 }).render(options)].reduce((w, s) => w + s.cellLength, 0),
      );
      expect(new Set(widths).size).toBe(1);
      expect(widths[0]).toBeGreaterThan(0);
    }
    const ascii = render(new Strip(items, joiner), ASCII).map((s) => s.text).join("");
    expect(ascii).toMatch(/^[\x20-\x7e]*$/);
  });

  it.each(["powerline", "slant", "backslant", "flame", "pixel", "ice", "bubble"])("%s leads with its seam glyph reversed out of the terminal's ground", (name) => {
    const { seam, caps } = separatorNamed(name);
    expect(caps.glyph.lead).toEqual([{ glyph: (seam.glyph.seam[0] as JoinCell).glyph, fg: "ground", bg: { edge: "right", part: "bg" } }]);
    const [leadSeg] = render(new Strip([RED], separatorNamed(name)));
    expect(leadSeg!.style?.reverse).toBe(true);
    expect(leadSeg!.style?.color?.name).toBe("red");
  });

  it("prism steps through the grounds' thirds in three arrows", () => {
    const segs = joinText(render(new Strip([RED, BLUE], SEPARATOR_STYLES.prism)), [RED, BLUE]);
    expect(segs.slice(1, 4)).toEqual(["\ue0b0", "\ue0b0", "\ue0b0"]);
    const seam = render(new Strip([RED, BLUE], SEPARATOR_STYLES.prism)).slice(2, 5);
    expect(seam[0]!.style?.bgcolor).toEqual(seam[1]!.style?.color);
    expect(seam[1]!.style?.bgcolor).toEqual(seam[2]!.style?.color);
    expect(seam[2]!.style?.bgcolor?.name).toBe("blue");
  });

  it("wrapper and metro close and open each run over the terminal's ground", () => {
    expect(joinText(render(new Strip([RED, BLUE], SEPARATOR_STYLES.wrapper)), [RED, BLUE])).toEqual(["\ue0b2", "\ue0b0", "\ue0b2", "\ue0b0"]);
    const metro = render(new Strip([RED, BLUE], SEPARATOR_STYLES.metro));
    expect(joinText(metro, [RED, BLUE])).toEqual(["\ue0b6", "\ue0b4", "──", "\ue0b6", "\ue0b4"]);
    expect(metro.every((s) => s.text === " red " || s.text === " blue " || s.style?.bgcolor === undefined)).toBe(true);
  });

  it("metro's rail is the theme's strip.rail", () => {
    const theme = new Theme({ "strip.rail": "magenta" });
    const rail = render(new Strip([RED, BLUE], SEPARATOR_STYLES.metro), { ...OPTIONS, theme }).find((s) => s.text === "──");
    expect(rail!.style?.color?.name).toBe("magenta");
  });

  it("stitch and torn sit on the grounds' midpoint and draw nothing at the ends", () => {
    for (const joiner of [SEPARATOR_STYLES.stitch, SEPARATOR_STYLES.torn]) {
      const segs = render(new Strip([RED, BLUE], joiner));
      expect(segs).toHaveLength(3);
      const mid = ColorSpec.blend(ColorSpec.parse("red"), ColorSpec.parse("blue"), 0.5);
      expect(segs[1]!.style?.bgcolor).toEqual(mid);
    }
  });

  it("separatorNamed reads a name from config, and refuses one the table lacks", () => {
    expect(separatorNamed("prism")).toBe(SEPARATOR_STYLES.prism);
    for (const name of ["constructor", "toString", "__proto__", "Powerline"]) expect(() => separatorNamed(name)).toThrow(/no separator named .*the separators are powerline, prism/);
  });

  // #3a3f58 and #4a5070 are ΔE_OK ~.066 apart: a one-cell arrow between them
  // shows as it is, but each of prism's arrows steps a third of that, and is
  // lifted to show.
  const NEAR_A = cell(" a ", "white on #3a3f58");
  const NEAR_B = cell(" b ", "white on #4a5070");
  const seamCells = (strip: Strip, items: readonly RichText[], options: RenderOptions = OPTIONS): Segment[] => {
    const itemTexts = new Set(items.map((i) => i.plain));
    return render(strip, options).filter((s) => !itemTexts.has(s.text)).slice(1, -1);
  };

  it("prism lifts each third-step that would vanish, where a one-cell arrow shows as it is", () => {
    const [arrow] = seamCells(new Strip([NEAR_A, NEAR_B], SEPARATOR_STYLES.powerline), [NEAR_A, NEAR_B]);
    expect(arrow!.style?.color?.value?.hex).toBe("#3a3f58");
    const prism = seamCells(new Strip([NEAR_A, NEAR_B], SEPARATOR_STYLES.prism), [NEAR_A, NEAR_B]);
    expect(prism.map((s) => s.text)).toEqual(["\ue0b0", "\ue0b0", "\ue0b0"]);
    expect(prism.map((s) => standsOffAsDrawn(s.style!))).toEqual([true, true, true]);
    expect(prism[0]!.style?.color?.value?.hex).not.toBe("#3a3f58");
  });

  it("torn lifts its tear off the midpoint where the left ground would vanish into it", () => {
    const tear = render(new Strip([NEAR_A, NEAR_A], SEPARATOR_STYLES.torn))[1]!;
    expect(["\u259a\u259e", "\u259e\u259a", "\u2598\u2597", "\u259d\u2596", "\u2596\u259d", "\u2597\u2598"]).toContain(tear.text);
    expect(tear.style?.color?.value?.hex).not.toBe("#3a3f58");
    expect(standsOffAsDrawn(tear.style!)).toBe(true);
    expect(render(new Strip([NEAR_A, cell(" c ", "white on #a78bfa")], SEPARATOR_STYLES.torn))[1]!.style?.color?.value?.hex).toBe("#3a3f58");
  });

  it("prism and torn draw their seams between two grounds of one palette slot, inked in another slot", () => {
    const red = cell(" r ", "white on red");
    const prism = seamCells(new Strip([red, RED], SEPARATOR_STYLES.prism), [red, RED]);
    expect(prism.map((s) => s.text)).toEqual(["\ue0b0", "\ue0b0", "\ue0b0"]);
    expect(prism.every((s) => s.style?.color?.isSystemDefined && s.style.color.number !== 1)).toBe(true);
    const tear = render(new Strip([red, RED], SEPARATOR_STYLES.torn))[1]!;
    expect(tear.style?.color?.isSystemDefined).toBe(true);
    expect(tear.style?.color?.number).not.toBe(1);
    expect(standsOffAsDrawn(tear.style!)).toBe(true);
  });

  it("prism keeps its arrows at sixteen colors, lifting a third that rounds into an end", () => {
    const sixteen: RenderOptions = { ...OPTIONS, colorSystem: ColorDepth.STANDARD };
    const seam = seamCells(new Strip([RED, BLUE], SEPARATOR_STYLES.prism), [RED, BLUE], sixteen);
    expect(seam.map((s) => s.text)).toEqual(["\ue0b0", "\ue0b0", "\ue0b0"]);
    expect(seam.map((s) => standsOffAsDrawn(s.style!, ColorDepth.STANDARD))).toEqual([true, true, true]);
  });

  it("measures translucent ink composited over its own cell's ground, as drawn", () => {
    const ink: SeamForm = { seam: [{ glyph: "x", fg: { edge: "left", part: "fg" }, bg: { edge: "right", part: "bg" } }] };
    const j = new CellSeparator({ glyph: ink, ascii: ink }, END_CAPS.flat);
    const b = cell(" b ", "white on #3a3f58");
    const drawn = (a: RichText) => render(new Strip([a, b], j))[1]!;
    const faint = drawn(cell(" a ", "#ffffff04 on #3a3f58"));
    expect(faint.text).toBe("x");
    expect(faint.style?.color?.value?.alpha).toBe(1);
    expect(standsOffAsDrawn(faint.style!)).toBe(true);
    expect(drawn(cell(" a ", "#ffffff on #3a3f58")).style?.color?.value?.hex).toBe("#ffffff");
  });

  it("torn picks its quadrant pair per seam", () => {
    const items = Array.from({ length: 12 }, (_, i) => (i % 2 ? RED : BLUE));
    const tears = render(new Strip(items, SEPARATOR_STYLES.torn)).filter((s) => s.text !== " red " && s.text !== " blue ").map((s) => s.text);
    expect(tears).toHaveLength(11);
    expect(new Set(tears).size).toBeGreaterThan(1);
  });
});

describe("a seam ends in any caps", () => {
  const ASCII: RenderOptions = { ...OPTIONS, asciiOnly: true };
  const LEFT_BG = { edge: "left", part: "bg" } as const;
  const cellsWidth = (cells: readonly JoinCell[]): number => cells.reduce((w, c) => w + cellLen(typeof c.glyph === "string" ? c.glyph : c.glyph.oneOf[0]!), 0);
  const drawnWidth = (separator: CellSeparator, left: RichText | null, right: RichText | null, index: number, options: RenderOptions): number =>
    [...separator.join(left, right, { index }).render(options)].reduce((w, s) => w + s.cellLength, 0);
  const PAIRS = (Object.keys(SEPARATORS) as (keyof typeof SEPARATORS)[]).flatMap((seam) => (Object.keys(END_CAPS) as (keyof typeof END_CAPS)[]).map((caps) => [seam, caps] as const));

  it.each(PAIRS)("%s ended in %s draws every seam at one width and its caps at the ends, in either form", (seam, caps) => {
    const joiner = separatorNamed({ seam, caps });
    const items = [RED, BLUE, GREEN, RED, BLUE];
    for (const [options, form] of [[OPTIONS, "glyph"], [ASCII, "ascii"]] as const) {
      const seams = items.slice(1).map((right, i) => drawnWidth(joiner, items[i]!, right, i + 1, options));
      // One width, which may be none: `wrapper` is the caps touching, and
      // `flat` caps are no cells, so the runs meet edge to edge.
      expect(new Set(seams).size).toBe(1);
      expect(drawnWidth(joiner, null, RED, 0, options)).toBe(cellsWidth(END_CAPS[caps][form].lead));
      expect(drawnWidth(joiner, BLUE, null, items.length, options)).toBe(cellsWidth(END_CAPS[caps][form].tail));
    }
    expect(render(new Strip(items, joiner), ASCII).map((s) => s.text).join("")).toMatch(/^[\x20-\x7e]*$/);
  });

  it("prism ended in bubble caps opens and closes in the bubble, stepping through the thirds between", () => {
    const segs = render(new Strip([RED, BLUE], separatorNamed({ seam: "prism", caps: "bubble" })));
    expect(segs.map((s) => s.text)).toEqual(["\ue0b4", " red ", "\ue0b0", "\ue0b0", "\ue0b0", " blue ", "\ue0b4"]);
    expect(segs[0]!.style?.reverse).toBe(true);
    expect(segs[0]!.style?.color?.name).toBe("red");
    expect(segs.at(-1)!.style?.color?.name).toBe("blue");
    expect(segs.at(-1)!.style?.bgcolor).toBeUndefined();
  });

  it("a seam that parts its runs ends each in the caps it is joined with", () => {
    const segs = render(new Strip([RED, BLUE], new CellSeparator(SEPARATORS.capsule, END_CAPS.powerline)));
    expect(segs.map((s) => s.text)).toEqual(["\ue0b0", " red ", "\ue0b0", " ", "\ue0b0", " blue ", "\ue0b0"]);
    const [tail, , lead] = segs.slice(2, 5);
    expect(tail!.style?.color?.name).toBe("red");
    expect(tail!.style?.bgcolor).toBeUndefined();
    expect(lead!.style?.reverse).toBe(true);
    expect(lead!.style?.color?.name).toBe("blue");
  });

  it("ends a gradient ramp in the caps it is given", () => {
    const segs = render(new Strip([cell(" a ", "on #ff0000"), cell(" b ", "on #0000ff")], new CellSeparator(gradientSeam(2), END_CAPS.capsule)));
    expect(segs.map((s) => s.text)).toEqual(["\ue0b6", " a ", " ", " ", " b ", "\ue0b4"]);
  });

  it("refuses a cap that is neither the lead nor the tail, or that draws cells of its own", () => {
    const seam = { seam: [{ cap: "middle" }] } as unknown as SeamForm;
    expect(() => new CellSeparator({ glyph: seam, ascii: seam }, END_CAPS.flat)).toThrow(/^seam: glyph seam\[0\] names a cap that is neither lead nor tail: "middle"$/);
    const tagged = { seam: [{ cap: "lead", glyph: ">", fg: LEFT_BG, bg: "ground" }] } as unknown as SeamForm;
    expect(() => new CellSeparator({ glyph: tagged, ascii: tagged }, END_CAPS.flat)).toThrow(/^seam: glyph seam\[0\] names a cap and draws cells of its own/);
  });

  it("refuses a seam or caps missing a form, naming which", () => {
    expect(() => new CellSeparator({ glyph: SEPARATORS.plain.glyph } as unknown as SeparatorSeam, END_CAPS.flat)).toThrow(/^seam: has no ascii form$/);
    expect(() => new CellSeparator(SEPARATORS.plain, { ascii: END_CAPS.flat.ascii } as unknown as EndCaps)).toThrow(/^caps: has no glyph form$/);
  });

  it("draws a seam that needs no ground between items without one, whatever caps end it", () => {
    const docs = cell("docs", "#38bdf8");
    const guide = cell("guide", "#38bdf8");
    const x = cell("x", "on red");
    const text = (joiner: CellSeparator) => render(new Strip([docs, guide, x], joiner)).map((s) => s.text).join("");
    for (const caps of Object.keys(END_CAPS)) expect(text(separatorNamed({ seam: "plain", caps }))).toContain("docs | guide | x");
  });

  it("separatorNamed reads a seam and caps named apart, and refuses a name either table lacks", () => {
    const mixed = render(new Strip([RED, BLUE], separatorNamed({ seam: "torn", caps: "capsule" })));
    expect(mixed[0]!.text).toBe("\ue0b6");
    expect(() => separatorNamed({ seam: "prism", caps: "prism" })).toThrow(/no caps named "prism"; the caps are powerline, .*, flat/);
    expect(() => separatorNamed({ seam: "toString", caps: "flat" })).toThrow(/no seam named "toString"; the seams are powerline, prism/);
    expect(() => separatorNamed(null as unknown as SeparatorSpec)).toThrow(/^a separator is a name or \{ seam, caps \}, not null$/);
  });

  it("freezes the tables", () => {
    expect(Object.isFrozen(SEPARATORS)).toBe(true);
    expect(Object.isFrozen(END_CAPS)).toBe(true);
  });
});
