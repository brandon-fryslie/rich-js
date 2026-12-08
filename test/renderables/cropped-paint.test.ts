/**
 * A crop silences the paint changes it drops and keeps every layout change.
 *
 * A paint change — when a cell will look different — rides only on its cells,
 * so content cropped out of view that only changes how it looks wakes no host.
 * A layout change — which cells exist, and where — is told to the frame from
 * wherever it was drawn, since out of view it still moves the rows in view.
 * Each paint change is cropped three ways: by a `Viewport`, by a scroll slot,
 * and by a container written here that knows nothing of time, which must
 * behave exactly as the library's own. In view, each keeps its own rate, and
 * every value it takes draws the same cells, which is what declaring it
 * paint-only claims.
 */

import { describe, expect, it } from "vitest";
import { createEngine } from "@promptctl/go-template-js";
import { Animation } from "../../src/core/animation.js";
import { cellLen } from "../../src/core/cells.js";
import { ColorDepth } from "../../src/core/color.js";
import { EASES } from "../../src/core/easing.js";
import { render, type Measurable, type Renderable, type RenderOptions } from "../../src/core/protocol.js";
import { Segment } from "../../src/core/segment.js";
import { Style } from "../../src/core/style.js";
import { Timeline } from "../../src/core/timeline.js";
import { RichText } from "../../src/core/text.js";
import { tween } from "../../src/core/tween.js";
import { crossfade } from "../../src/renderables/change.js";
import { Constrain } from "../../src/renderables/constrain.js";
import { FrameSequence } from "../../src/renderables/frames.js";
import { Effected } from "../../src/renderables/effect.js";
import { dissolveOut, fadeIn } from "../../src/renderables/effects.js";
import { GlyphEffected } from "../../src/renderables/glyph-effect.js";
import { caseWave } from "../../src/renderables/glyph-effects.js";
import { Group } from "../../src/renderables/group.js";
import { lifecycle, throughColors } from "../../src/renderables/lifecycle.js";
import { marquee, scroll } from "../../src/renderables/scroll.js";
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

/** The next multiple of `step` after `t`: when something turning every `step` seconds from 0 next turns. */
const nextStep = (step: number) => (t: number) => Math.floor(t / step + 1) * step;

/** A text of `width` cells whose only motion is its red channel, declared paint-only. */
const glowing = () => Animation.paintOnly(Animation.map(tween(0, 255, curve), (v) => new RichText("dot", { style: new Style({ color: `rgb(${Math.round(v)},0,0)` }) })));

/**
 * Each paint change, when it next changes in view at `t`, and when a frame
 * that crops it away does: never, but for a lifecycle, whose arrival ends at
 * 2 and whose exit, told at 1, is gone at 3, each the one moment it may
 * change which cells it draws.
 */
const paints: readonly [string, () => Renderable, (t: number) => number, (t: number) => number][] = [
  ["a FrameSequence", () => new FrameSequence([{ text: new RichText("a"), seconds: 0.5 }, { text: new RichText("bb"), seconds: 0.5 }]), nextStep(0.5), () => NEVER],
  ["a Spinner", () => new Spinner("line"), nextStep(0.13), () => NEVER],
  // A spinner as a part: the declaration is read through every combinator it is placed in.
  ["a Spinner inside a combinator", () => Animation.map(Animation.all([new Spinner("line"), Animation.constant("label")]), ([spinner]) => spinner), nextStep(0.13), () => NEVER],
  ["a running Change", () => crossfade(curve).effect({ from: new RichText("an old line"), to: new RichText("new") }), (t) => t, () => NEVER],
  // Played at three times its rate, a part's report is read back on the clock it was drawn on.
  ["a running Change on a timeline at rate 3", () => Timeline.run(Timeline.play(0, 3), crossfade({ ...curve, seconds: 6 }).effect({ from: new RichText("old"), to: new RichText("new") })), (t) => t, () => NEVER],
  ["an Effected", () => new Effected(new RichText("glow"), fadeIn(curve, 0).effect, { key: "glow" }), (t) => t, () => NEVER],
  ["a GlyphEffected", () => new GlyphEffected(new RichText("word"), caseWave({ step: 0.5, width: 1 }, 0), { key: "word" }), nextStep(0.5), () => NEVER],
  ["a tween mapped to coloured text, declared paint-only", glowing, (t) => t, () => NEVER],
  ["a scroll's window moving", () => scroll(new RichText("a long line of text"), { width: 5, height: 1, col: tween(0, 10, curve) }), (t) => t, () => NEVER],
  ["a marquee", () => marquee(new RichText("ticker"), { width: 5, step: 0.5 }), nextStep(0.5), () => NEVER],
  ["a lifecycle fading in", () => lifecycle(new RichText("line"), { enter: throughColors(fadeIn(curve, 0)), exit: throughColors(dissolveOut(curve, 0)), key: "line" }, 0), (t) => t, () => 2],
  [
    "a lifecycle fading in, then out once told to leave at 1",
    () => lifecycle(new RichText("line"), { enter: throughColors(fadeIn(curve, 0)), exit: throughColors(dissolveOut(curve, 0)), key: "line" }, 0).leave(1),
    (t) => t,
    (t) => (t < 1 ? 1 : 3),
  ],
];

const TIMES = [0.25, 1 / 60, 1, 1.75];

/** What a frame's rows take: each row's cells. A paint change keeps it. */
const geometry = (lines: readonly Segment[][]): number[] => lines.map((line) => cellLen(line.map((s) => s.text).join("")));

// A template, as a renderable drawn in the frame it is handed.
let drawnIn: TemplateFrame = { time: 0 };
const engine = createEngine<RichText>(withAnimation({ fromString: (s) => new RichText(s), isT: (v) => v instanceof RichText, toString: (rt) => rt.plain, funcs: richTextFuncs() }, () => drawnIn));
const templated = (source: string): Renderable => ({
  render: (options) => {
    drawnIn = templateFrame(options);
    return renderTemplate(engine, source, {}, options);
  },
});

describe("a paint change cropped out of view wakes no host", () => {
  for (const [what, made, inView, cropped] of paints) {
    describe(what, () => {
      for (const [by, crop] of crops) {
        it(`cropped by ${by}, its frame says nothing changes on its account`, () => {
          for (const t of TIMES) expect(drawnAt(crop(made()), t, OPTIONS).validUntil).toBe(cropped(t));
        });
      }

      it("in view, changes at its own rate", () => {
        for (const t of TIMES) expect(drawnAt(made(), t, OPTIONS).validUntil).toBeCloseTo(inView(t), 9);
      });

      it("draws the same cells at every moment, which is what makes it a paint change", () => {
        const shapes = TIMES.filter((t) => t < cropped(0)).map((t) => geometry(drawnAt(made(), t, OPTIONS).lines));
        for (const shape of shapes) expect(shape).toEqual(shapes[0]);
      });
    });
  }
});

describe("a template's animated colour is a paint change; what a template prints from it is not", () => {
  const STEPPED = `stepped 1 "#ff0000" 1 "#0000ff"`;
  const everySecond = nextStep(1);
  // Each template, and when a crop that hides it says the frame next changes on its account at `t`.
  const templates: readonly [string, string, (t: number) => number][] = [
    ["a colour sink", `{{ fg (${STEPPED}) "pulse" }}`, () => NEVER],
    ["a colour sink inside another style function", `{{ bold (fg (${STEPPED}) "x") }}`, () => NEVER],
    ["a style spec computed from the colour", `{{ $c := ${STEPPED} }}{{ style (printf "bold %s" $c) "x" }}`, () => NEVER],
    // Its text changes at the step, and a change of text out of view can move what is shown.
    ["a comparison printing true or false", `{{ eq (${STEPPED}) "#ff0000" }}`, everySecond],
    ["the colour printed", `{{ printf "%s" (${STEPPED}) }}`, everySecond],
  ];
  // A template measures nothing, so it is given the width it draws at.
  const drawn = (source: string): Renderable => new Constrain(templated(source), 10);
  const colourAt = (source: string, t: number): string | undefined => drawnAt(drawn(source), t, OPTIONS).lines[0]![0]!.style?.color?.name;

  for (const [what, source, cropped] of templates) {
    describe(what, () => {
      for (const [by, crop] of crops) {
        it(`cropped by ${by}, wakes the host ${cropped === everySecond ? "at the step" : "never"}`, () => {
          for (const t of TIMES) expect(drawnAt(crop(drawn(source)), t, OPTIONS).validUntil).toBe(cropped(t));
        });
      }

      it("in view, changes at the step", () => {
        for (const t of TIMES) expect(drawnAt(drawn(source), t, OPTIONS).validUntil).toBe(everySecond(t));
      });
    });
  }

  it("in view, the colour it paints is the step's", () => {
    expect([0.25, 1.25].map((t) => colourAt(`{{ fg (${STEPPED}) "pulse" }}`, t))).toEqual(["#ff0000", "#0000ff"]);
  });
});

describe("a Change settling is a paint change too", () => {
  // Past its two seconds the change holds the new renderable, at the size every frame of it was drawn at.
  const changes: readonly [string, () => Renderable][] = [
    ["a Change", () => crossfade(curve).effect({ from: new RichText("an old line"), to: new RichText("new") })],
    ["a Change on a timeline at rate 3", () => Timeline.run(Timeline.play(0, 3), crossfade({ ...curve, seconds: 6 }).effect({ from: new RichText("old"), to: new RichText("new") }))],
  ];
  for (const [what, made] of changes) {
    it(`${what}: cropped, its settling wakes no host, run either way; in view, it holds once settled; its cells stay put`, () => {
      // Run backwards from past the settle, a host reads the frame's `validFrom` as when it next changes.
      const backwards = Timeline.play(0, -1);
      for (const [, crop] of crops) {
        for (const t of [1.75, 2, 2.5]) expect(drawnAt(crop(made()), t, OPTIONS).validUntil).toBe(NEVER);
        expect(drawnAt(crop(made()), -2.5, OPTIONS, backwards).validUntil).toBe(NEVER);
      }
      expect(drawnAt(made(), 2.5, OPTIONS).validUntil).toBe(NEVER);
      expect(geometry(drawnAt(made(), 2.5, OPTIONS).lines)).toEqual(geometry(drawnAt(made(), 1, OPTIONS).lines));
    });
  }
});

describe("a renderable of the caller's own, cropped", () => {
  // Four cells wide, as a scroll slot asks of what it windows.
  const measure = () => ({ minimum: 4, maximum: 4 });
  const stamped = (): Renderable & Measurable => ({
    measure,
    render: () => [new Segment("mine", new Style({ validity: { validFrom: Number.NEGATIVE_INFINITY, validUntil: 5 } })), Segment.line()],
  });
  const told = (): Renderable & Measurable => ({
    measure,
    render: (options) => {
      options.onValidity?.({ validFrom: Number.NEGATIVE_INFINITY, validUntil: 5 });
      return [new Segment("mine"), Segment.line()];
    },
  });

  it("in view, wakes its host when its cells say, and when it tells", () => {
    expect(drawnAt(stamped(), 1, OPTIONS).validUntil).toBe(5);
    expect(drawnAt(told(), 1, OPTIONS).validUntil).toBe(5);
  });

  for (const [by, crop] of crops) {
    it(`cropped by ${by}, a stamp alone is a paint change and is dropped with its cells; what it tells is kept`, () => {
      expect(drawnAt(crop(stamped()), 1, OPTIONS).validUntil).toBe(NEVER);
      expect(drawnAt(crop(told()), 1, OPTIONS).validUntil).toBe(5);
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
