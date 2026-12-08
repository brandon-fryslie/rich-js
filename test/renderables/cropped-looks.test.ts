/**
 * A crop silences the looks it drops and keeps every layout change.
 *
 * A look — when a cell will look different — rides only on its cells, so
 * content cropped out of view that only changes how it looks wakes no host.
 * A layout change — which cells exist, and where — is told to the frame from
 * wherever it was drawn, since out of view it still moves the rows in view.
 * Each kind of look is cropped three ways: by a `Viewport`, by a scroll slot,
 * and by a container written here that knows nothing of time, which must
 * behave exactly as the library's own. In view, each keeps its own rate.
 */

import { describe, expect, it } from "vitest";
import { createEngine } from "@promptctl/go-template-js";
import { Animation } from "../../src/core/animation.js";
import { ColorDepth } from "../../src/core/color.js";
import { EASES } from "../../src/core/easing.js";
import { render, type Renderable, type RenderOptions } from "../../src/core/protocol.js";
import { Segment } from "../../src/core/segment.js";
import { Style } from "../../src/core/style.js";
import { RichText } from "../../src/core/text.js";
import { tween } from "../../src/core/tween.js";
import { crossfade } from "../../src/renderables/change.js";
import { Constrain } from "../../src/renderables/constrain.js";
import { FrameSequence } from "../../src/renderables/frames.js";
import { dissolveOut, fadeIn } from "../../src/renderables/effects.js";
import { Group } from "../../src/renderables/group.js";
import { lifecycle, throughColors } from "../../src/renderables/lifecycle.js";
import { scroll } from "../../src/renderables/scroll.js";
import { Spinner } from "../../src/renderables/spinner.js";
import { Viewport } from "../../src/renderables/viewport.js";
import { renderTemplate, richTextFuncs, templateFrame, withAnimation, type TemplateFrame } from "../../src/template-bindings/index.js";
import { drawnAt } from "./in-frame.js";

const OPTIONS: RenderOptions = { maxWidth: 30, colorSystem: ColorDepth.TRUECOLOR };
const NEVER = Number.POSITIVE_INFINITY;
const curve = { seconds: 2, ease: EASES.linear, swing: 1 };

/**
 * A crop written outside the library: the first `rows` rows its child draws,
 * the rest dropped. It hands its child the options it was handed and knows
 * nothing of animations, time or validity.
 */
const firstRows = (rows: number, child: Renderable): Renderable => ({
  render: (options) =>
    Segment.splitLines(render(child, options))
      .slice(0, rows)
      .flatMap((line) => [...line, Segment.line()]),
});

/** `subject` under one still row, cropped to that row by each of the three crops. */
const crops: readonly [string, (subject: Renderable) => Renderable][] = [
  ["a Viewport", (subject) => new Viewport({ rows: 1 }).showing(new Group(new RichText("still"), subject))],
  ["a scroll slot", (subject) => scroll(new Group(new RichText("still"), subject), { width: 10, height: 1 })],
  ["a crop written outside rich-js", (subject) => firstRows(1, new Group(new RichText("still"), subject))],
];

/**
 * Each look, when it next changes in view at `t`, and when a frame that crops
 * it away does: never, but for a lifecycle, whose arrival ends at 2 and is
 * taken as the one moment it may change which cells it draws.
 */
const looks: readonly [string, () => Renderable, (t: number) => number, number][] = [
  ["a FrameSequence", () => new FrameSequence([{ text: new RichText("a"), seconds: 0.5 }, { text: new RichText("bb"), seconds: 0.5 }]), (t) => Math.floor(t * 2 + 1) / 2, NEVER],
  ["a Spinner", () => new Spinner("line"), (t) => Math.floor(t / 0.13 + 1) * 0.13, NEVER],
  ["a running Change", () => crossfade(curve).effect({ from: new RichText("old"), to: new RichText("new") }), (t) => t, NEVER],
  [
    "a tween mapped to coloured text, declared a look",
    () => Animation.looks(Animation.map(tween(0, 255, curve), (v) => new RichText("dot", { style: new Style({ color: `rgb(${Math.round(v)},0,0)` }) }))),
    (t) => t,
    NEVER,
  ],
  ["a lifecycle fading in", () => lifecycle(new RichText("line"), { enter: throughColors(fadeIn(curve, 0)), exit: throughColors(dissolveOut(curve, 0)), key: "line" }, 0), (t) => t, 2],
];

const TIMES = [0.25, 1 / 60, 1, 1.75];

describe("a look cropped out of view wakes no host", () => {
  for (const [what, made, inView, cropped] of looks) {
    describe(what, () => {
      for (const [by, crop] of crops) {
        it(`cropped by ${by}, its frame says nothing changes on its account`, () => {
          for (const t of TIMES) expect(drawnAt(crop(made()), t, OPTIONS).validUntil).toBe(cropped);
        });
      }

      it("in view, changes at its own rate", () => {
        for (const t of TIMES) expect(drawnAt(made(), t, OPTIONS).validUntil).toBeCloseTo(inView(t), 9);
      });
    });
  }
});

describe("a layout change out of view still wakes the host", () => {
  /** Draws nothing until 5, then a row: out of view, it moves every row under it. */
  const appearing = Animation.of({
    at: (t: number): Renderable => (t < 5 ? new Group() : new RichText("new row")),
    validUntil: (t: number) => (t < 5 ? 5 : NEVER),
    validFrom: (t: number) => (t < 5 ? Number.NEGATIVE_INFINITY : 5),
    reduced: () => Animation.constant<Renderable>(new Group()),
  });

  for (const [by, crop] of crops) {
    it(`cropped by ${by}`, () => {
      // The appearing row sits under the one shown, so a crop to one row never shows it.
      for (const t of [0, 1, 4.5]) expect(drawnAt(crop(appearing), t, OPTIONS).validUntil).toBe(5);
    });
  }

  // A template, as a renderable drawn in the frame it is handed.
  let drawnIn: TemplateFrame = { time: 0 };
  const engine = createEngine<RichText>(withAnimation({ fromString: (s) => new RichText(s), isT: (v) => v instanceof RichText, toString: (rt) => rt.plain, funcs: richTextFuncs() }, () => drawnIn));
  const templated = (source: string): Renderable => ({
    render: (options) => {
      drawnIn = templateFrame(options);
      return renderTemplate(engine, source, {}, options);
    },
  });

  it("a number left of a scroll slot that grows moves the text in the slot, and the frame says when", () => {
    const counting = templated(`{{ tween 10.0 "linear" 0.0 0.0 1000.0 | printf "%.0f" }} VISIBLE`);
    // A template measures nothing, so it is given the width it draws at.
    const slot = scroll(new Constrain(counting, 20), { width: 6, height: 1, col: Animation.constant(4) });
    const at0 = drawnAt(slot, 0, OPTIONS);
    // The tween moves every frame, so the frame drawn at 0 says it changes at once.
    expect(at0.validUntil).toBe(0);
    expect(at0.lines.map((line) => line.map((s) => s.text).join(""))).toEqual(["SIBLE "]);
    // At 1 the count is 100, three digits wide, and the slot shows what that pushed into it.
    expect(drawnAt(slot, 1, OPTIONS).lines.map((line) => line.map((s) => s.text).join(""))).toEqual(["VISIBL"]);
  });

  it("a template line above a Viewport's window that wraps to more rows wakes the host when it does", () => {
    // Twelve cells wide, the line is one row at 0 and wraps to two once the count is wide.
    const growing = templated(`{{ tween 10.0 "linear" 0.0 0.0 100000000.0 | printf "%.0f" }} words here\n`);
    const view = new Viewport({ rows: 1 });
    const shown = view.showing(new Group(growing, new RichText("a"), new RichText("b")));
    const narrow = { ...OPTIONS, maxWidth: 12 };
    view.scrollTo(2);
    drawnAt(shown, 0, narrow); // the scroll takes at the next frame
    const at0 = drawnAt(shown, 0, narrow);
    expect(at0.lines.map((line) => line.map((s) => s.text).join("").trimEnd())).toEqual(["b"]);
    // The line above the window is moving, so the frame says it changes at once.
    expect(at0.validUntil).toBe(0);
    // And at 0.5 it has wrapped: the row the window is at is now `a`.
    expect(drawnAt(shown, 0.5, narrow).lines.map((line) => line.map((s) => s.text).join("").trimEnd())).toEqual(["a"]);
  });
});
