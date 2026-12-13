import { describe, it, expect } from "vitest";
import { createEngine, marked, sprigConversions, sprigLists, sprigMath, type Engine, type EngineConfig, type FuncMap } from "@promptctl/go-template-js";
import { renderToString } from "../../src/core/render.js";
import { intersection, NEVER_CHANGES, Style, type ValidityInterval } from "../../src/core/style.js";
import { RichText } from "../../src/core/text.js";
import { FrameSequence, type Frame } from "../../src/renderables/frames.js";
import { paletteFuncs, renderTemplate, richTextFuncs, withAnimation, type TemplateFrame } from "../../src/template-bindings/index.js";
import { render, type Renderable } from "../../src/core/protocol.js";
import { EASES, WrapMode } from "../../src/core/easing.js";
import { Segment } from "../../src/core/segment.js";
import { Timeline } from "../../src/core/timeline.js";
import { tween } from "../../src/core/tween.js";
import { ColorRamp } from "../../src/themes/ramp.js";
import { GRUVBOX } from "../../src/themes/terminalThemes.js";
import { cellSeed } from "../../src/renderables/effect.js";
import { Reglyphed, reglyphText } from "../../src/renderables/glyph-effect.js";
import { GLYPH_EFFECT_CATALOGUE } from "../../src/renderables/glyph-effects.js";

// [LAW:behavior-not-structure] The binding's contract: a template evaluated
// at a time draws the bytes a `FrameSequence` shows at that time, and the time is
// the host's capability, read when the template is evaluated.

const CHEVRONS = ["\u{F0143}", "\u{F013F}", "\u{F0DBC}"];
const COLORS = ["red", "green", "blue"];

function animatedEngine(): Engine<RichText> {
  return createEngine<RichText>(withAnimation({ fromString: (s) => new RichText(s), isT: (v) => v instanceof RichText, toString: (rt) => rt.plain, funcs: richTextFuncs() }));
}

const TEMPLATE = `{{ frames 1 (fg "red" "${CHEVRONS[0]}") 1 (fg "green" "${CHEVRONS[1]}") 1 (fg "blue" "${CHEVRONS[2]}") }}`;
const chevrons: Frame[] = CHEVRONS.map((glyph, i) => ({ text: new RichText(glyph, { style: new Style({ color: COLORS[i]! }) }), seconds: 1 }));

describe("frames in a template", () => {
  it("draws the same bytes a FrameSequence shows at the same times", () => {
    const compiled = animatedEngine().compile(TEMPLATE);
    for (const t of [0, 1.5, 2.2, 3.0, 1e6 + 0.5]) {
      const fragments = compiled({}, { time: t });
      expect(fragments).toHaveLength(1);
      expect(renderToString(RichText.fromFragments(fragments), { width: 10 })).toBe(
        renderToString(new FrameSequence(chevrons).at(t), { width: 10 }),
      );
    }
  });

  it("reads the time when the template is evaluated, not when it is compiled", () => {
    const compiled = animatedEngine().compile(TEMPLATE);
    expect(compiled({}, { time: 2 })[0]!.plain).toBe(CHEVRONS[2]);
  });

  it("sampled every 1/60 s over 3 s, each chevron is drawn for exactly 60 consecutive samples", () => {
    const compiled = animatedEngine().compile(TEMPLATE);
    const samples = Array.from({ length: 180 }, (_, i) => {
      return compiled({}, { time: i / 60 })[0]!.plain;
    });
    expect(samples.join("")).toBe(CHEVRONS.map((glyph) => glyph.repeat(60)).join(""));
  });

  it("frames of unequal width draw at the widest one's, and a frame may be a bare string or a piped fragment", () => {
    const engine = animatedEngine();
    const compiled = engine.compile(`{{ frames 1 "a" 0.5 ("abc" | bold) }}`);
    expect(compiled({}, { time: 0 })[0]!.plain).toBe("a  ");
    expect(compiled({}, { time: 1.2 })[0]!.plain).toBe("abc");
    expect(compiled({}, { time: 1.2 })[0]!.resolvedStyle({ maxWidth: 10 }).bold).toBe(true);
  });

  it("steps are seconds, so the same template plays at one redraw a second and at sixty", () => {
    const compiled = animatedEngine().compile(`{{ frames 0.25 "a" 0.25 "b" 0.25 "c" 0.25 "d" }}`);
    const at = (t: number): string => {
      return compiled({}, { time: t })[0]!.plain;
    };
    expect([0, 1, 2, 3].map(at)).toEqual(["a", "a", "a", "a"]);
    expect(new Set(Array.from({ length: 60 }, (_, i) => at(i / 60)))).toEqual(new Set(["a", "b", "c", "d"]));
  });

  it("is refused at the arity gate with no frame at all", () => {
    expect(() => animatedEngine().parse(`{{ frames }}`).evaluate({}, { time: 0 })).toThrow(/frames/);
  });

  it("a last step with no frame is refused, naming the pairs", () => {
    expect(() => animatedEngine().parse(`{{ frames 1 "a" 2 }}`).evaluate({}, { time: 0 })).toThrow(/^error calling frames: last step \(2 s\) has no frame — the arguments are <seconds> <frame> pairs$/);
  });

  it("a step that is not a positive number of seconds is refused", () => {
    expect(() => animatedEngine().parse(`{{ frames 0 "a" }}`).evaluate({}, { time: 0 })).toThrow(/^error calling frames: step 0 must be a positive number of seconds, got 0$/);
  });

  it("a step's seconds where a frame belongs fails the type gate before the body runs", () => {
    expect(() => animatedEngine().parse(`{{ frames "a" 1 }}`).evaluate({}, { time: 0 })).toThrowError();
  });
});

describe("stepped in a template", () => {
  const STEPPED = `{{ stepped 1 "#ff5555" 1 "#f1fa8c" 1 "#50fa7b" }}`;
  const HEXES = ["#ff5555", "#f1fa8c", "#50fa7b"];

  it("is the color in progress at the moment, as a color value, looping", () => {
    const compiled = animatedEngine().compile(STEPPED);
    for (const [t, hex] of [[0, 0], [0.99, 0], [1, 1], [2.5, 2], [3, 0], [1e6 + 0.5, 1]] as const) {
      expect(compiled({}, { time: t })[0]!.plain).toBe(HEXES[hex]);
    }
  });

  it("goes where a color goes: fg, and ensureContrast against the ground the template names", () => {
    const engine = animatedEngine();
    const asInk = engine.compile(`{{ "›››" | fg (stepped 1 "#ff5555" 1 "#f1fa8c") }}`)({}, { time: 1 })[0]!;
    expect(asInk.resolvedStyle({ maxWidth: 10 }).color!.getTruecolor().hex).toBe("#f1fa8c");
    // Pale yellow on white does not read; ensureContrast moves it, as it moves any color.
    const legible = engine.compile(`{{ ensureContrast (stepped 1 "#ff5555" 1 "#f1fa8c") "#ffffff" 4.5 }}`)({}, { time: 1 })[0]!.plain;
    expect(legible).not.toBe("#f1fa8c");
    expect(legible).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("reads the time when the template is evaluated, so one template plays at one redraw a second and at sixty", () => {
    const compiled = animatedEngine().compile(STEPPED);
    const at = (t: number): string => {
      return compiled({}, { time: t })[0]!.plain;
    };
    expect([0, 1, 2, 3].map(at)).toEqual([...HEXES, HEXES[0]]);
    expect(Array.from({ length: 180 }, (_, i) => at(i / 60)).join(" ")).toBe(HEXES.map((hex) => Array.from({ length: 60 }, () => hex).join(" ")).join(" "));
  });

  it("a last step with no color is refused, naming the pairs", () => {
    expect(() => animatedEngine().parse(`{{ stepped 1 "#ff5555" 2 }}`).evaluate({}, { time: 0 })).toThrow(/^error calling stepped: last step \(2 s\) has no color — the arguments are <seconds> <color> pairs$/);
  });

  it("a value that is not a color is refused as every color function refuses one", () => {
    expect(() => animatedEngine().parse(`{{ stepped 1 "primary" }}`).evaluate({}, { time: 0 })).toThrow(/stepped expected a color .* wrap it: stepped \(color "primary"\)/);
  });

  it("a step that is not a positive number of seconds is refused", () => {
    expect(() => animatedEngine().parse(`{{ stepped 0 "#ff5555" }}`).evaluate({}, { time: 0 })).toThrow(/^error calling stepped: step 0 must be a positive number of seconds, got 0$/);
  });
});

// ─── The toolbox: tween, loop, glyphs, the timeline ─────────────────────────

/** The soonest moment any segment of `text`, drawn, says it changes. */
const validUntilOf = (text: RichText): number => Segment.validUntil(text.render({ maxWidth: 80 }));

/** A host with a real palette, sprig functions and a mark of its own. */
function toolbox(timeline: Timeline = Timeline.play(0)): Engine<RichText> {
  return createEngine<RichText>(
    withAnimation(
      {
        fromString: (s) => new RichText(s),
        isT: (v) => v instanceof RichText,
        toString: (rt) => rt.plain,
        funcs: {
          ...sprigMath(),
          ...sprigLists(),
          ...sprigConversions(),
          ...richTextFuncs(),
          ...paletteFuncs(() => GRUVBOX.palette),
          pulse: { fn: () => marked("p", "a mark of the consumer's own"), argTypes: [], arity: { kind: "exact" }, returnType: "string" },
        },
      },
      { timeline: () => timeline },
    ),
  );
}

/** `source` evaluated at each of `times`, its fragments' plain text. */
function sample(engine: Engine<RichText>, preferences: Omit<TemplateFrame, "time">, source: string, times: readonly number[]): string[] {
  const compiled = engine.compile(source);
  return times.map((t) => {
    return RichText.fromFragments(compiled({ at: 10, was: 0 }, { ...preferences, time: t })).plain;
  });
}

/** Every second from 0 to `seconds`, and every sixtieth: a host at one frame a second and one at sixty. */
const rates = (seconds: number): [number[], number[]] => [
  Array.from({ length: seconds + 1 }, (_, i) => i),
  Array.from({ length: seconds * 60 + 1 }, (_, i) => i / 60),
];

describe("tween in a template", () => {
  const TWEEN = `{{ .at | tween 0.4 "ease-out" 10 .was | printf "%.6f" }}`;

  it("is the core tween started at the moment the template names, a number like any other", () => {
    const reference = tween(0, 10, { seconds: 0.4, ease: EASES["ease-out"] });
    const times = [0, 9.99, 10, 10.1, 10.25, 10.4, 11, 1e6];
    expect(sample(toolbox(), {}, TWEEN, times)).toEqual(times.map((t) => reference.at(t - 10).toFixed(6)));
  });

  it("reads the same at one frame a second and at sixty, at every moment they share", () => {
    const source = `{{ .at | tween 2.5 "spring" 1 .was | printf "%.9f" }}`;
    const [slow, fast] = rates(4);
    const bySixty = sample(toolbox(), {}, source, fast);
    expect(sample(toolbox(), {}, source, slow)).toEqual(slow.map((t) => bySixty[t * 60]));
  });

  it("under reduced motion is where it starts until it starts, then where it arrives", () => {
    expect(sample(toolbox(), { reducedMotion: true }, TWEEN, [0, 9.99, 10, 10.1, 1e6])).toEqual(["0.000000", "0.000000", "10.000000", "10.000000", "10.000000"]);
  });

  it("refuses an ease it does not know, naming every one it does", () => {
    expect(() => toolbox().parse(`{{ tween 1 "wobble" 0 0 1 }}`).evaluate({}, { time: 0 })).toThrow(/unknown ease "wobble"; expected one of "linear", .*"spring"/);
  });

  it("refuses a slot of the wrong kind, or a missing one, at the gate", () => {
    expect(() => toolbox().parse(`{{ tween "fast" "linear" 0 0 1 }}`).evaluate({}, { time: 0 })).toThrowError(/tween/);
    expect(() => toolbox().parse(`{{ tween 1 "linear" 0 0 }}`).evaluate({}, { time: 0 })).toThrowError(/tween/);
  });
});

describe("loop in a template", () => {
  it("is the way through its period from the moment it started, 0 to 1 and round again", () => {
    const times = [2, 2.75, 5, 6.5, 1e6 + 0.3];
    expect(sample(toolbox(), {}, `{{ loop 3 2 | printf "%.6f" }}`, times)).toEqual(times.map((t) => WrapMode.loop(3)(t - 2).toFixed(6)));
  });

  it("under reduced motion holds at its start", () => {
    expect(new Set(sample(toolbox(), { reducedMotion: true }, `{{ loop 3 2 | printf "%.6f" }}`, [0, 1.3, 2.7, 1e6]))).toEqual(new Set(["0.000000"]));
  });
});

describe("a color tween and a ramp scrolling are a tween and a loop read through a ramp", () => {
  it("a ramp read at a tween is the two-stop ramp read over time, byte for byte", () => {
    const [from, to] = [GRUVBOX.palette.get("surface")!, GRUVBOX.palette.get("warning")!];
    const over = new ColorRamp(EASES.linear, [{ at: 0, color: from }, { at: 1, color: to }]).over(0.8);
    const times = [0, 0.1, 0.4, 0.79, 0.8, 5];
    const source = `{{- $p := 1 | tween 0.8 "linear" 0 0 -}}{{ ramp $p "linear" 0 "surface" 1 "warning" }}`;
    expect(sample(toolbox(), {}, source, times)).toEqual(times.map((t) => over.at(t).hex));
  });

  it("two cells whose loops start a step apart show the ramp a step apart", () => {
    const cell = (start: number) => `{{- $p := loop 3 ${start} -}}{{ ramp $p "linear" 0 "#ff0000" 0.5 "#0000ff" 1 "#ff0000" }}`;
    const [first] = sample(toolbox(), {}, cell(0), [1]);
    expect(sample(toolbox(), {}, cell(0.5), [1.5])[0]).toBe(first);
    expect(sample(toolbox(), {}, cell(0.5), [1])[0]).not.toBe(first);
  });
});

describe("glyphs in a template", () => {
  const typewriterAt = (text: string, t: number): string => {
    const effect = GLYPH_EFFECT_CATALOGUE.transitions.typewriter({ z: cellSeed(text, 0, 0) }).effect;
    return renderToString(new Reglyphed(new RichText(text, { end: "" }), effect, { t, key: text }), { width: 40 });
  };

  it("types the fragment as GlyphEffected types the same text, from the moment the template names", () => {
    const compiled = toolbox().compile(`{{ "deploying" | glyphs "typewriter" 3 }}`);
    for (const t of [0, 3, 3.5, 4.2, 5, 9]) {
      expect(renderToString(RichText.fromFragments(compiled({}, { time: t })), { width: 40 })).toBe(typewriterAt("deploying", t - 3));
    }
  });

  it("keeps every style and span of the fragment on the glyphs it covers", () => {
    const fragment = RichText.fromFragments(toolbox().compile(`{{ "ok " | bold | glyphs "wave" 0 }}`)({}, { time: 1e6 }));
    expect(fragment.plain).toHaveLength(3);
    expect(renderToString(fragment, { width: 10, colorSystem: "truecolor" })).toContain("\u001b[1m");
    let spanned = new RichText("ab");
    spanned = spanned.stylize("italic", 1, 2);
    const typed = reglyphText(spanned, GLYPH_EFFECT_CATALOGUE.transitions.typewriter({ z: 0 }).effect, { key: "ab", asciiOnly: false });
    expect(typed.at(1).spans.map((s) => [s.start, s.end, String(s.style)])).toEqual([[1, 2, "italic"]]);
  });

  it("says when it next changes on the host's clock: while typing, every frame; typed, never", () => {
    const compiled = toolbox().compile(`{{ "go" | glyphs "typewriter" 1 }}`);
    expect(validUntilOf(RichText.fromFragments(compiled({}, { time: 1.5 })))).toBe(1.5);
    expect(validUntilOf(RichText.fromFragments(compiled({}, { time: 10 })))).toBe(Number.POSITIVE_INFINITY);
  });

  it("draws the same bytes at one frame a second and at sixty, at every moment they share", () => {
    const source = `{{ "   loading   " | glyphs "rain" 0 }}`;
    const [slow, fast] = rates(3);
    const bySixty = sample(toolbox(), {}, source, fast);
    expect(sample(toolbox(), {}, source, slow)).toEqual(slow.map((t) => bySixty[t * 60]));
  });

  it("draws its own glyphs as ASCII when the output draws nothing else", () => {
    const drawn = sample(toolbox(), { asciiOnly: true }, `{{ "${" ".repeat(40)}" | glyphs "rain" 0 }}`, rates(3)[1]).join("");
    expect(drawn).toMatch(/^[ |:]+$/);
    expect(drawn).toMatch(/[|:]/);
  });

  it("under reduced motion shows the fragment as written once it starts", () => {
    expect(sample(toolbox(), { reducedMotion: true }, `{{ "deploying" | glyphs "typewriter" 3 }}`, [3, 3.1, 1e6])).toEqual(["deploying", "deploying", "deploying"]);
  });

  it("refuses an effect it does not know, naming every one it does", () => {
    expect(() => toolbox().parse(`{{ "x" | glyphs "melt" 0 }}`).evaluate({}, { time: 0 })).toThrow(/unknown glyph effect "melt"; expected one of "wave", "rain", "stars", "typewriter", "scramble", "backspace", "scrambleOut"/);
  });
});

describe("every function draws on the timeline the host hands in", () => {
  const FRAMES = `{{ frames 1 "a" 1 "b" 1 "c" }}`;
  const TWEEN = `{{ .at | tween 4 "linear" 0 .was | printf "%.3f" }}`;

  it("paused, nothing moves and a frame says it never changes", () => {
    const timeline = Timeline.pause(Timeline.play(0), 1.5);
    const engine = toolbox(timeline);
    expect(new Set(sample(engine, {}, FRAMES, [1.5, 7, 1e6]))).toEqual(new Set(["b"]));
    expect(new Set(sample(engine, {}, TWEEN, [1.5, 7]))).toEqual(new Set(["3.750"]));
    expect(validUntilOf(RichText.fromFragments(engine.compile(FRAMES)({}, { time: 7 })))).toBe(Number.POSITIVE_INFINITY);
  });

  it("backwards, frames run in reverse and say when they turn on the host's clock", () => {
    const timeline = Timeline.withRate(Timeline.play(0), 2.5, -1);
    const engine = toolbox(timeline);
    expect(sample(engine, {}, FRAMES, [2.5, 3, 3.6, 4.6])).toEqual(["c", "c", "b", "a"]);
    // At host 3.5 the animation is at 1.5, in "b"'s hold from 1; coming down, it leaves it the first host moment after 4.
    const next = validUntilOf(RichText.fromFragments(engine.compile(FRAMES)({}, { time: 3.5 })));
    expect(next).toBeGreaterThan(4);
    expect(next).toBeLessThan(4 + 1e-9);
  });

  it("sought, a tween is where it was put", () => {
    const timeline = Timeline.seek(Timeline.play(0), 100, 2);
    expect(sample(toolbox(timeline), {}, TWEEN, [100, 101])).toEqual(["5.000", "7.500"]);
  });
});

// rich-animation-27tq.0gd: a validity interval reaches the frame only through what the
// output depends on. The engine carries each function's mark beside its value
// into every variable, dot and function it passes through; `emitted` puts the
// validity interval on the cells of an emission that read it, `decided` tells the frame of
// one an `if`/`with`/`range` read, and a value bound where nobody reads it
// tells nothing. Early, never late.
describe("a validity interval reaches the frame only through what is drawn or decided", () => {
  const NEVER: ValidityInterval = { validFrom: Number.NEGATIVE_INFINITY, validUntil: Number.POSITIVE_INFINITY };
  const STEPPED = `stepped 1 "#ff0000" 1 "#0000ff"`;
  const TWEEN = `tween 2 "linear" 0 0 1`;

  /** `source` evaluated at `t`: the validity interval its emitted cells are in, and the one the frame was told, which no crop drops. */
  function heldAt(source: string, t: number, options: { reducedMotion?: boolean } = {}): { cells: ValidityInterval; told: ValidityInterval } {
    const told: ValidityInterval[] = [];
    const frame: TemplateFrame = { time: t, ...options, onValidity: v => told.push(v) };
    const segments = [...RichText.fromFragments(toolbox().compile(source)({}, frame)).render({ maxWidth: 80 })];
    return { cells: { validFrom: Segment.validFrom(segments), validUntil: Segment.validUntil(segments) }, told: told.reduce(intersection, NEVER_CHANGES) };
  }

  describe("a value computed and never drawn or decided on tells nothing, at t = 0.25", () => {
    it.each([
      `{{ $c := ${STEPPED} }}{{ if false }}{{ fg $c "x" }}{{ end }}still`,
      `{{ $t := ${TWEEN} }}still`,
      `{{ $l := loop 2 0 }}still`,
    ])("%s", (source) => {
      expect(heldAt(source, 0.25)).toEqual({ cells: NEVER, told: NEVER });
    });
  });

  // Told too: an emission's cells may be cropped away, and what a template computes from a value — a
  // comparison printing `true` or `false` — may change which cells it draws.
  describe("a stepped color drawn carries its step, [0, 1), on the cells and to the frame, through whatever it passed", () => {
    it.each([
      [`a color sink`, `{{ fg (${STEPPED}) "x" }}`],
      [`a variable`, `{{ $c := ${STEPPED} }}{{ fg $c "x" }}`],
      [`printf, a function rich-js does not own`, `{{ $c := ${STEPPED} }}{{ printf "%s" $c }}`],
      [`an emission of the bare value`, `{{ $c := ${STEPPED} }}{{ $c }}`],
      [`a comparison`, `{{ $c := ${STEPPED} }}{{ eq $c "#ff0000" }}`],
      [`the dot of a template invocation`, `{{ define "paint" }}{{ fg . "x" }}{{ end }}{{ $c := ${STEPPED} }}{{ template "paint" $c }}`],
      [`a frame flattened by printf`, `{{ printf "%s" (frames 1 "a" 1 "b") }}`],
    ])("%s", (_, source) => {
      expect(heldAt(source, 0.25)).toEqual({ cells: { validFrom: 0, validUntil: 1 }, told: { validFrom: 0, validUntil: 1 } });
    });
  });

  it("a tween through sprig maths moves every frame on the cells it reaches, and tells the frame so", () => {
    expect(heldAt(`{{ printf "%.0f" (add 1 (${TWEEN})) }}`, 0.25)).toEqual({ cells: { validFrom: 0.25, validUntil: 0.25 }, told: { validFrom: 0.25, validUntil: 0.25 } });
  });

  it("a tween moves until it lands, then never changes", () => {
    expect(heldAt(`{{ tween 1 "linear" 0 0 10 }}`, 0.5).cells).toEqual({ validFrom: 0.5, validUntil: 0.5 });
    expect(heldAt(`{{ tween 1 "linear" 0 0 10 }}`, 2).cells).toEqual({ validFrom: 1, validUntil: Number.POSITIVE_INFINITY });
  });

  it("a loop moves at every moment, and reduced holds still", () => {
    expect(heldAt(`{{ loop 2 0 }}`, 0.7).cells).toEqual({ validFrom: 0.7, validUntil: 0.7 });
    expect(heldAt(`{{ loop 2 0 }}`, 0.7, { reducedMotion: true }).cells.validUntil).toBe(Number.POSITIVE_INFINITY);
  });

  it("cells that read two animated values are in the intersection of their validity intervals", () => {
    expect(heldAt(`{{ fg (${STEPPED}) (printf "%.1f" (${TWEEN})) }}`, 0.25).cells).toEqual({ validFrom: 0.25, validUntil: 0.25 });
  });

  describe("a decision on an animated value tells the frame, whichever arm it takes, at t = 0.25", () => {
    it.each([
      [`an if whose arm is not taken`, `{{ if gt (loop 2 0) 0.5 }}x{{ end }}still`],
      [`a range over an empty list from an animated count`, `{{ range $i := until (int (${TWEEN})) }}x{{ end }}still`],
      [`a variable decided on later`, `{{ $t := ${TWEEN} }}{{ if gt $t 0.5 }}on{{ end }}still`],
    ])("%s", (_, source) => {
      expect(heldAt(source, 0.25)).toEqual({ cells: NEVER, told: { validFrom: 0.25, validUntil: 0.25 } });
    });

    it("and the arm it takes carries the validity interval on its cells too", () => {
      expect(heldAt(`{{ if lt (loop 2 0) 0.5 }}on{{ end }}`, 0.25)).toEqual({ cells: { validFrom: 0.25, validUntil: 0.25 }, told: { validFrom: 0.25, validUntil: 0.25 } });
    });
  });

  it("a config that already has one of the five names is refused, not silently replaced", () => {
    const own = { loop: { fn: () => 0, argTypes: [], arity: { kind: "exact" }, returnType: "float" } } satisfies FuncMap;
    const config: EngineConfig<RichText> = { fromString: (s) => new RichText(s), toString: (rt) => rt.plain, isT: (v) => v instanceof RichText };
    expect(() => withAnimation({ ...config, funcs: own })).toThrow(/^withAnimation registers loop, already in config\.funcs$/);
    expect(() => withAnimation(withAnimation(config))).toThrow(/frames, stepped, tween, loop, glyphs/);
  });

  it("a consumer's own mark is not a validity interval, and passes through both hooks untouched", () => {
    expect(heldAt(`{{ if eq pulse "p" }}{{ pulse }}{{ end }}`, 0.25)).toEqual({ cells: NEVER, told: NEVER });
  });

  it("forwards style-only provenance to the consumer's emission hook", () => {
    const heard: unknown[] = [];
    const engine = createEngine<RichText>(withAnimation({
      fromString: s => new RichText(s),
      isT: v => v instanceof RichText,
      toString: text => text.plain,
      funcs: {
        ink: { fn: () => marked("red", "ink"), argTypes: [], arity: { kind: "exact" }, returnType: "string" },
        paint: {
          fn: (color: string) => new RichText("ok", { style: color }),
          argTypes: [{ type: "string", role: "style" }],
          arity: { kind: "exact" },
          returnType: "T",
        },
      },
      emitted: (fragment, _marks, styleOnly) => {
        heard.push(...styleOnly);
        return fragment;
      },
    }));
    engine.compile(`{{ paint ink }}`)({});
    expect(heard).toEqual(["ink"]);
  });

  it("the hooks a config brought still hear every emission and decision, and what they emit is what gets stamped", () => {
    const heard: { emitted: string[]; decided: number } = { emitted: [], decided: 0 };
    const engine = createEngine<RichText>(
      withAnimation(
        {
          fromString: (s) => new RichText(s),
          isT: (v) => v instanceof RichText,
          toString: (rt) => rt.plain,
          funcs: richTextFuncs(),
          emitted: (fragment) => {
            heard.emitted.push(fragment.plain);
            return new RichText(`[${fragment.plain}]`);
          },
          decided: () => {
            heard.decided += 1;
          },
        },
      ),
    );
    const segments = [...RichText.fromFragments(engine.compile(`{{ if gt (loop 2 0) 0.5 }}x{{ end }}{{ printf "%.2f" (tween 2 "linear" 0 0 1) }}`)({}, { time: 0.5 })).render({ maxWidth: 80 })];
    expect(segments.map((s) => s.text).join("")).toBe("[0.25]");
    expect(Segment.validUntil(segments)).toBe(0.5);
    expect(heard).toEqual({ emitted: ["0.25"], decided: 1 });
  });
});

// A template evaluated inside a frame is drawn as that frame says: its time,
// the validity intervals it tells and the reader's preference all come from the frame, so
// a reduced-motion host never ticks for a template's loop.
describe("a template drawn in a frame is drawn as the frame says", () => {
  const engine = animatedEngine();
  const templated = (source: string, scope: unknown = {}): Renderable => ({
    render: (options) => renderTemplate(engine, source, scope, options),
  });
  /** What `source` draws at `time` in a frame: its text, when its cells say they change, and the validity interval the frame was told. */
  const drawnAt = (source: string, time: number, reducedMotion: boolean): { text: string; validUntil: number; told: ValidityInterval } => {
    let told = NEVER_CHANGES;
    const segments = [...render(templated(source), { maxWidth: 20, reducedMotion, frame: { time, host: {} }, onValidity: (validity) => (told = intersection(told, validity)) })];
    return { text: segments.map((s) => s.text).join(""), validUntil: Segment.validUntil(segments), told };
  };

  it("distinguishes an omitted frame from a draw at zero", () => {
    const draw = engine.compile(`{{ loop 4 0 }}`);
    expect(() => draw({})).toThrow(/TemplateFrame/);
    expect(draw({}, { time: 0 })[0]!.plain).toBe("0");
  });

  it.each(["asciiOnly", "reducedMotion", "onValidity"])("rejects invalid %s on the frame when sampling", field => {
    const draw = engine.compile(`{{ loop 4 0 }}`);
    expect(() => draw({}, { time: 1, [field]: "true" })).toThrow(`TemplateFrame.${field}`);
  });

  it("keeps the outer preferences when a nested evaluation fails", () => {
    const draw = engine.compile('{{ loop 4 0 }}|{{ call .inner }}|{{ loop 4 0 }}');
    const inner = () => {
      const fail = engine.compile('{{ loop 4 0 }}{{ frames 0 "x" }}');
      expect(() => fail({}, { time: 3, reducedMotion: true })).toThrow(/positive/);
      return "failed";
    };
    expect(RichText.fromFragments(draw({ inner }, { time: 1 })).plain).toBe("0.25|failed|0.25");
  });

  it("resumes the outer template's time and validity listener after a nested draw", () => {
    const sample = '{{ loop 4 0 | printf "%.2f" }}';
    const outerDeadlines: number[] = [];
    const innerDeadlines: number[] = [];
    const draw = (view: Renderable, time: number, deadlines: number[]) =>
      [...render(view, { maxWidth: 30, frame: { time, host: {} }, onValidity: v => deadlines.push(v.validUntil) })]
        .map(segment => segment.text).join("").trimEnd();
    const inner = templated(sample);
    const outer = templated(`${sample}|{{ call .inner }}|${sample}`, {
      inner: () => draw(inner, 3, innerDeadlines),
    });
    expect({ text: draw(outer, 1, outerDeadlines), outerDeadlines, innerDeadlines }).toEqual({
      text: "0.25|0.75|0.25", outerDeadlines: [1, 1], innerDeadlines: [3],
    });
  });

  it("draws at the frame's time, stamps the frame's cells and tells the frame", () => {
    expect(drawnAt(`{{ loop 2 0 | printf "%.2f" }}`, 0.5, false)).toEqual({ text: "0.25", validUntil: 0.5, told: { validFrom: 0.5, validUntil: 0.5 } });
  });

  it("tells the frame's own listener of a decision that drew nothing", () => {
    expect(drawnAt(`{{ if gt (loop 2 0) 0.9 }}late{{ end }}`, 0.5, false)).toEqual({ text: "", validUntil: Number.POSITIVE_INFINITY, told: { validFrom: 0.5, validUntil: 0.5 } });
  });

  it("holds still under the frame's reduced motion", () => {
    const { text, validUntil } = drawnAt(`{{ loop 2 0 | printf "%.2f" }}`, 0.5, true);
    expect(text).toBe("0.00");
    expect(validUntil).toBe(Number.POSITIVE_INFINITY);
  });
});
