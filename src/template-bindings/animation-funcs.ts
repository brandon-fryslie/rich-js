/**
 * Animation registrations for the rich-js template binding: what a template
 * draws for the moment it is evaluated at.
 *
 * [LAW:no-ambient-temporal-coupling] A compiled template belongs to the
 * engine. Each evaluation supplies its own frame, so a nested draw on the
 * same engine cannot redirect the caller's time or validity listener.
 *
 * Every function draws its animation on a `Timeline` (`../core/timeline.ts`)
 * the host hands in as a getter beside the time — playing from host time 0
 * at rate 1, the host's own clock, when it hands none — so a daemon pauses,
 * reverses, scrubs or speeds one session's animations by changing one value
 * it holds, with nothing recompiled, as `paletteFuncs` follows a theme
 * through its getter. The timeline is a map the drawing runs through, not a
 * number the time is turned into first: a frame's stamp says when it changes
 * on the host's clock, which only `Timeline.run` can carry it back onto —
 * paused, never; backwards, at the validity interval it is about to drop under.
 * [LAW:single-enforcer] `drawn` samples every function on that timeline.
 *
 * `frames <seconds> <frame> <seconds> <frame> …` is a `FrameSequence`
 * (`renderables/frames.ts`) in a template: the frame in progress at the
 * moment, as a fragment at the width of the widest. Its frames arrive as
 * arguments on every evaluation, so the sequence is prepared on every one:
 * a template has nowhere to keep it, and keeping it here would be the memo
 * keyed on the arguments that `FrameSequence` is instead of. `stepped <seconds>
 * <color> <seconds> <color> …` is the color in progress at the moment, a
 * color value like every color function's (`./color-funcs.ts`), so it
 * nests where a color goes — `fg (stepped …)`, `ensureContrast (stepped …) $bg
 * 4.5` — and the ground it must read on is the template's to name, as it
 * is for any color. Either argument list is one float/value cycle end to
 * end, so the engine's `alternating` gate types every slot and lifts each
 * string frame to a fragment; the pairing — a trailing step with no frame or
 * color — is parsed in `pairs`, once. [LAW:types-are-the-program]
 *
 * The rest start at a moment the template names, on the timeline's clock —
 * a field of the host's state, the moment a value changed — and each is the
 * animation `Timeline.play(start)` runs, so a start is a timeline like any
 * other and nothing here offsets a time by hand. `tween <seconds> <ease>
 * <start> <from> <to>` is a number eased from one value to another and held
 * (`core/tween.ts`), its ease spelled by name (`parseEasing`); `loop <seconds>
 * <start>` is the way through a period, 0 to 1 and round again — two
 * cells started a step apart are a stagger. Each is a number, so it goes
 * wherever a number goes: a color tween is `ramp (tween …) "linear" 0 $from
 * 1 $to` and a ramp scrolling is `ramp (loop …) …`, because `ColorRamp` is
 * the one place two colors are blended and a color tween is a two-stop
 * ramp read over time (`ColorRamp.over`). [LAW:one-source-of-truth] A
 * second blender here would be a second answer to what lies between two
 * colors. `glyphs <name> <start> <fragment>` is the fragment through a
 * glyph effect from the catalogue (`GLYPH_EFFECT_CATALOGUE`), at its
 * defaults, before any render (`reglyphText`). Every argument list is an
 * exact arity of typed slots, so a slot of the wrong kind fails at the gate.
 *
 * Every function says when what it drew changes, so a host paints a
 * template while it moves and not after — and says it only for what the
 * output depends on. A number or a color has no cells to carry a validity interval, and
 * a fragment's cells lose theirs the moment it is flattened (`printf "%s"`),
 * so no function stamps cells or tells the frame itself. Each marks its
 * return with the validity interval its value is in (`marked`, the engine's evaluation
 * provenance), and the engine carries the mark beside the value into every
 * variable, dot and function the value passes through, reporting it where
 * the output depends on it. `emitted` is where a template's cells take a
 * validity: every fragment the template emits, stamped with the validity intervals of the
 * marked values its action read, and the frame told them too, as layout changes
 * (`Reads`, `../core/animation.ts`): the engine hands an emission the marks of
 * everything its action read, and a template computes what it likes from a value, a
 * comparison of a color printing `true` or `false`, so no mark can be shown to reach
 * the cells as a paint change only. `decided` is the route for a validity interval no cell
 * can carry, told to the frame (`TemplateFrame.onValidity`): a mark an
 * `if`/`with`/`range` consumed, whichever arm it took, because the frame may
 * show cells for it later and must say when without a cell to say it on, as
 * a placed animation of no cells does (`placed`) — and, by the same rule, a
 * mark a writing function or a throwing action read; `EngineConfig.decided`
 * is the authority on when it is called. A mark bound somewhere nobody reads
 * is reported nowhere, so a value a template computes and never draws or
 * decides on tells the frame nothing (rich-animation-27tq.0gd). Early, never
 * late: an emission may carry a validity interval it did not strictly need, and a validity interval
 * the output depends on is never dropped. [LAW:single-enforcer]
 *
 * The functions and the two hooks go into the host's engine config together,
 * by `withAnimation`: the functions wired without the hooks would compile,
 * draw and never say they move. [LAW:no-silent-failure]
 */

import { marked, type EngineConfig, type Marked, type TemplateFunc } from "@promptctl/go-template-js";
import { Animation, frameTimeOf, validityOf, shownAt, stampValidity } from "../core/animation.js";
import { WrapMode, stepSequence, finiteTime, parseEasing } from "../core/easing.js";
import type { RenderOptions } from "../core/protocol.js";
import type { ValidityInterval } from "../core/style.js";
import type { RichText } from "../core/text.js";
import { Timeline } from "../core/timeline.js";
import { tween } from "../core/tween.js";
import { cellSeed } from "../renderables/effect.js";
import type { EffectTarget } from "../renderables/effects.js";
import { reglyphText, type GlyphEffect } from "../renderables/glyph-effect.js";
import { GLYPH_EFFECT_CATALOGUE, type GlyphLoopName, type GlyphTransitionName } from "../renderables/glyph-effects.js";
import { FrameSequence, type Frame } from "../renderables/frames.js";
import { asColor } from "./color-funcs.js";
import { asFragment, styleOver } from "./helpers.js";

/** What the animation functions are drawn on, beside the frame each evaluation is handed. */
export interface AnimationOptions {
  /** The timeline to draw on, read once per call; the frame's own time when omitted. */
  readonly timeline?: () => Timeline;
}

/**
 * The frame a template is evaluated for, in the fields a render's options
 * carry under the same names: `time` in seconds, `onValidity`, told the validity interval of
 * an animated value the output may depend on with no cell to carry it — one
 * a decision read, whichever arm it took, a writing function's input, a
 * throwing action's (the engine's `decided`) — and the reader's preferences,
 * `reducedMotion`, and `asciiOnly`, which the glyphs an effect picks for
 * itself go through. They arrive with every frame and nowhere else, so a
 * template drawn in an `App` is drawn as the app's preferences say.
 * [LAW:one-source-of-truth]
 *
 * `time` is on the clock `AnimationOptions.timeline` maps from, and
 * `onValidity` hears on that clock. A host outside rich-js hands its own clock's
 * time. Inside a rich-js frame the time is the frame's, which its host's
 * timeline has already mapped, so a template drawn there registers no
 * `timeline` and is handed `templateFrame(options)`.
 */
export interface TemplateFrame extends Pick<RenderOptions, "onValidity" | "reducedMotion" | "asciiOnly"> {
  readonly time: number;
}

/** The frame a renderable is drawn in, as the frame a template it evaluates there is drawn for. */
export function templateFrame(options: RenderOptions): TemplateFrame {
  return { time: frameTimeOf(options), onValidity: options.onValidity, reducedMotion: options.reducedMotion, asciiOnly: options.asciiOnly };
}

/**
 * The mark a function puts on its return: the validity interval its value is in, and the
 * frame it was drawn for, which is the one `decided` tells. Only the two
 * hooks here read one; a consumer's own marks pass through them untouched,
 * and a foreign token shaped like a `ValidityInterval` is not one.
 * [LAW:types-are-the-program]
 */
class ValidityMark {
  constructor(
    readonly validity: ValidityInterval,
    readonly frame: TemplateFrame,
  ) {}
}

/** The host's own clock as a timeline: host time 0 at animation time 0, at rate 1. */
const HOST_CLOCK = Timeline.play(0);

/**
 * The `(seconds, value)` pairs a call spells, each value read through
 * `value`. The gate has typed every even slot as a float and every odd one
 * as `value`'s input; what it cannot see is the pairing, or that a step is
 * a positive number of seconds: both settled here, under the engine's
 * "error calling <function>" and nothing else, since a template author
 * knows neither `FrameSequence` nor `stepSequence`, which refuse the same
 * step in their own names. [LAW:parse-dont-validate]
 */
function pairs<V>(what: string, tail: readonly unknown[], value: (v: unknown) => V): { seconds: number; value: V }[] {
  if (tail.length % 2 !== 0) {
    throw new RangeError(`last step (${String(tail[tail.length - 1])} s) has no ${what} — the arguments are <seconds> <${what}> pairs`);
  }
  const paired: { seconds: number; value: V }[] = [];
  for (let i = 0; i < tail.length; i += 2) {
    const seconds = tail[i] as number;
    if (!Number.isFinite(seconds) || seconds <= 0) {
      throw new RangeError(`step ${i / 2} must be a positive number of seconds, got ${seconds}`);
    }
    paired.push({ seconds, value: value(tail[i + 1]) });
  }
  return paired;
}

/**
 * Every glyph effect in the catalogue by the name a template spells it
 * with, a transition as the effect it runs. [LAW:types-are-the-program]
 * Keyed by both name types, so a name added to the catalogue does not
 * compile until it is spelled here too.
 */
const GLYPH_EFFECTS: Readonly<Record<GlyphLoopName | GlyphTransitionName, (element: EffectTarget) => GlyphEffect>> = {
  ...GLYPH_EFFECT_CATALOGUE.loops,
  typewriter: (element) => GLYPH_EFFECT_CATALOGUE.transitions.typewriter(element).effect,
  scramble: (element) => GLYPH_EFFECT_CATALOGUE.transitions.scramble(element).effect,
  backspace: (element) => GLYPH_EFFECT_CATALOGUE.transitions.backspace(element).effect,
  scrambleOut: (element) => GLYPH_EFFECT_CATALOGUE.transitions.scrambleOut(element).effect,
};

/**
 * The gate a spelled glyph effect crosses: the name in, the effect's maker
 * out, or a refusal naming every legal one. [LAW:parse-dont-validate]
 */
function glyphEffect(name: string): (element: EffectTarget) => GlyphEffect {
  if (!Object.hasOwn(GLYPH_EFFECTS, name)) {
    throw new RangeError(`unknown glyph effect ${JSON.stringify(name)}; expected one of ${Object.keys(GLYPH_EFFECTS).map((n) => JSON.stringify(n)).join(", ")}`);
  }
  return GLYPH_EFFECTS[name as keyof typeof GLYPH_EFFECTS];
}

// [LAW:parse-dont-validate] The engine accepts arbitrary host context.
// Only an animation needs a frame, so ordinary expressions can still run
// without one. A missing frame is distinct from a draw at time zero.
function assertFrame(context: unknown): asserts context is TemplateFrame {
  if (typeof context !== "object" || context === null || !("time" in context) || typeof context.time !== "number") {
    throw new TypeError("pass a TemplateFrame as the second evaluation argument, e.g. template(scope, { time: 0 })");
  }
  if ("reducedMotion" in context && context.reducedMotion !== undefined && typeof context.reducedMotion !== "boolean") {
    throw new TypeError("TemplateFrame.reducedMotion must be a boolean");
  }
  if ("asciiOnly" in context && context.asciiOnly !== undefined && typeof context.asciiOnly !== "boolean") {
    throw new TypeError("TemplateFrame.asciiOnly must be a boolean");
  }
  if ("onValidity" in context && context.onValidity !== undefined && typeof context.onValidity !== "function") {
    throw new TypeError("TemplateFrame.onValidity must be a function");
  }
}

function inFrame<Args extends unknown[]>(body: (frame: TemplateFrame, ...args: Args) => Marked) {
  return {
    contextual: true as const,
    fn(context: unknown, ...args: Args): Marked {
      assertFrame(context);
      return body(context, ...args);
    },
  };
}

/**
 * `config` with `frames`, `stepped`, `tween`, `loop` and `glyphs` registered
 * beside its own functions, each drawn for the frame passed as the second
 * argument of the evaluation — its time in seconds, from whatever zero the
 * host counts from — through `options.timeline`, and each marking its
 * return with the validity interval it is in there; and with the two hooks that carry
 * those validity intervals to the cells (`emitted`) and the frame (`decided`) installed
 * over any `config` already has, which still hear everything they did. One
 * call, so the functions and the hooks that report for them cannot be wired
 * apart: the functions alone would compile, draw, and never say they move.
 * [LAW:types-are-the-program] [LAW:no-silent-failure] [LAW:composability]
 * A `config` that already has one of the five names is refused, which is
 * also what a second `withAnimation` over its own result meets: its template
 * calls would otherwise reach these with no word said.
 *
 * The functions are independent of the frame, so a template compiles once
 * and is evaluated at every moment the host draws. In a frame that says
 * `reducedMotion` each draws its animation reduced (`Animation.reduced`): a
 * loop at its start, a one-shot cut from where it starts to where it arrives
 * when it starts.
 */
export function withAnimation(config: EngineConfig<RichText>, options: AnimationOptions = {}): EngineConfig<RichText> {
  const timeline = options.timeline ?? (() => HOST_CLOCK);
  // What `animation`, on this call's timeline, shows in the frame `at`,
  // under the reader's preference, marked with how long for: the time is
  // read once a call so a value and its validity are one frame's.
  const drawn = <T>(what: string, animation: Animation<T>, at: TemplateFrame): Marked => {
    const t = finiteTime(what, at.time);
    const shown = shownAt(Timeline.run(timeline(), animation), t, at);
    return marked(shown.value, new ValidityMark(validityOf(shown, t), at));
  };
  const startedAt = <T>(start: number, animation: Animation<T>): Animation<T> => Timeline.run(Timeline.play(start), animation);

  const framesFunc: TemplateFunc = {
    ...inFrame((at, ...tail: unknown[]) => {
      const frames: Frame[] = pairs("frame", tail, asFragment).map(({ seconds, value }) => ({ seconds, text: value }));
      return drawn("frames", new FrameSequence(frames), at);
    }),
    argTypes: ["float", "liftable"],
    arity: { kind: "alternating", minimum: 2 },
    returnType: "T",
  };
  const steppedFunc: TemplateFunc = {
    ...inFrame((at, ...tail: unknown[]) => {
      const steps = pairs("color", tail, (v) => asColor(v as string, "stepped"));
      return drawn("stepped", Animation.map(stepSequence(steps.map((s) => s.seconds)), (step) => steps[step]!.value.hex), at);
    }),
    argTypes: ["float", "string"],
    arity: { kind: "alternating", minimum: 2 },
    returnType: "string",
  };
  const tweenFunc: TemplateFunc = {
    ...inFrame((at, seconds: number, ease: string, start: number, from: number, to: number) =>
      drawn("tween", startedAt(start, tween(from, to, { seconds, ease: parseEasing(ease) })), at)),
    argTypes: ["float", "string", "float", "float", "float"],
    arity: { kind: "exact" },
    returnType: "float",
  };
  const loopFunc: TemplateFunc = {
    ...inFrame((at, seconds: number, start: number) => drawn("loop", startedAt(start, Animation.continuous(WrapMode.loop(seconds))), at)),
    argTypes: ["float", "float"],
    arity: { kind: "exact" },
    returnType: "float",
  };
  const glyphsFunc: TemplateFunc = {
    ...inFrame((at, name: string, start: number, child: unknown) => {
      const make = glyphEffect(name);
      const fragment = asFragment(child);
      // One text, one seed: the element is named by what it says.
      const key = fragment.plain;
      const reglyphed = reglyphText(fragment, make({ z: cellSeed(key, 0, 0) }), { key, asciiOnly: at.asciiOnly === true });
      return drawn("glyphs", startedAt(start, reglyphed), at);
    }),
    argTypes: ["string", "float", "liftable"],
    arity: { kind: "exact" },
    returnType: "T",
  };

  const funcs = { frames: framesFunc, stepped: steppedFunc, tween: tweenFunc, loop: loopFunc, glyphs: glyphsFunc };
  const taken = Object.keys(funcs).filter((name) => Object.hasOwn(config.funcs ?? {}, name));
  if (taken.length > 0) {
    throw new RangeError(`withAnimation registers ${taken.join(", ")}, already in config.funcs`);
  }

  const validityMarks = (marks: ReadonlySet<unknown>): ValidityMark[] => [...marks].filter((mark): mark is ValidityMark => mark instanceof ValidityMark);
  // The validity intervals among `marks` layered onto the fragment's base style, which an
  // empty text still draws as its one piece of no width: `Style.add` keeps
  // the later `validFrom` and the sooner `validUntil`, so cells that read
  // two animated values are in the intersection of their validity intervals, as two
  // styles laid together are anywhere. A fragment no validity interval reaches is handed
  // back as it came — the engine calls this for every emission — and one a
  // validity interval reaches is a copy, since the engine may hand the one fragment a
  // scope holds to more than one emission.
  const stamped = (fragment: RichText, marks: ReadonlySet<unknown>): RichText =>
    validityMarks(marks).reduce((stamp, mark) => styleOver(stamp, stampValidity(mark.validity)), fragment);
  const told = (marks: ReadonlySet<unknown>): void => {
    for (const mark of validityMarks(marks)) mark.frame.onValidity?.(mark.validity);
  };
  // The hooks `config` brought run first and hear everything they did; a
  // consumer that stamps or listens on its own loses nothing to this binding.
  const emitted = config.emitted ?? ((fragment) => fragment);
  const decided = config.decided ?? (() => {});
  return {
    ...config,
    funcs: { ...config.funcs, ...funcs },
    emitted: (fragment, marks, styleOnly) => {
      // A consumer hook can change the text even for a style-only input.
      told(marks);
      return stamped(emitted(fragment, marks, styleOnly), marks);
    },
    // `finally`: a consumer hook that throws still leaves the frame told its validity intervals.
    decided: (marks) => {
      try {
        decided(marks);
      } finally {
        told(marks);
      }
    },
  };
}
