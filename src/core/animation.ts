/**
 * Animation — a value for a time, and when it next changes: the one type
 * anything in rich-js that changes with time is an instance of.
 *
 * `at(t)` is the value at `t` seconds. `validUntil(t)` is the first moment,
 * on `t`'s own timeline, at which the value may stop being `at(t)`: never
 * before `t`. A later time says the value is held until then, `Infinity`
 * that it never changes again, and `t` itself that it is moving at `t` — it
 * changes every frame, however close together they are drawn. An early
 * answer costs a host a frame that draws what the last one did; a late one
 * skips a change. So an animation that cannot say answers `t`, as
 * `continuous` does. An answer that depends on what the frame drew, an
 * effect's, is told by that drawing (`Reads`). A value drawn as cells carries this answer on every
 * cell (`Style.validity`, both ends of the validity interval below), so a host holding
 * the composed frame reads it there (`Segment.validUntil`); a value that is
 * not drawn — a number, a color — has `validUntil` as its only way to say
 * when to look again.
 *
 * `validFrom(t)` is the other end of the same validity interval: the last moment, never
 * after `t`, at which the value may have become `at(t)` — `-Infinity` if it
 * always was, `t` while it moves. Together they bound the validity interval, `[validFrom(t),
 * validUntil(t))`, and the answer may be narrower than the truth and never
 * wider. It is what a host running the animation backwards reads
 * (`./timeline.ts`): run down the timeline, the value next changes where it
 * began. An animation that cannot say answers `t` here too.
 *
 * `reduced()` is the same animation with its motion taken out: what it shows,
 * and when it starts and stops showing it, kept; every moment between two
 * values skipped. A loop holds its first value, a one-shot cuts to its end
 * when it starts, a transition to its new state, a stagger has everyone arrived, and an element is
 * there from when it entered until it is told to leave. Terminals have no
 * `prefers-reduced-motion`, so a host is told (`reducedMotion`,
 * `./protocol.ts`), and under it draws every animation's reduced form, which
 * wakes it only where content changes. It is the one place the preference is
 * honoured for every kind at once, because every kind is this type, and each
 * combinator says its reduced form so a built animation answers it too.
 * [LAW:types-are-the-program] It is an animation and not a value because
 * which content shows is a fact about time that motion is not: a value with
 * no time could only show a scheduled exit as already gone.
 *
 * The instances already in the tree: a `StepSequence` is an animation of which step
 * is in progress (`./easing.ts`), a `FrameSequence` of the frame shown and a
 * `Spinner` of the spinner drawn (`../renderables/`), and an `Effect` is, for
 * what an element draws in a frame, an animation of how its cells' colors
 * move (`../renderables/effect.ts`). Every kind of motion is one more.
 *
 * An animation of renderables is a renderable — its face, `placedRender`:
 * placed as the child of any container — a `Panel`, a `Table` cell, a
 * `Group`, a container a user wrote — it draws at the time of the frame it
 * is drawn in (`RenderOptions.frame`; 0, its own start, when printed) and
 * stamps its cells with its validity there, under whatever its value's cells
 * already say, so a frame's validity is the intersection of its cells' validity intervals.
 * [LAW:composability] No time is threaded through the code that places it,
 * and no container knows animations exist. An animation placed inside
 * another's value draws at the frame's time too: a combinator remaps the
 * time it hands its parts, never a value's contents, so content that should
 * follow a part's clock is composed into the part (`map`, `all`) and the
 * result placed. [LAW:one-source-of-truth]
 *
 * [LAW:no-ambient-temporal-coupling] Pure: `t` is an argument and never a
 * clock read (`./clock.ts`), the same `t` gives the same value, nothing is
 * kept between calls, and a call costs the same at `t = 0` and `t = 10⁶`, so
 * a host sampling once a second and one sampling sixty times see the same
 * value at every `t` they share.
 *
 * [LAW:one-type-per-behavior] The combinators here are the ones every kind
 * of motion is built from — a constant, a value moving every moment, a map
 * over the value, several at once, one animation after another, and one
 * played again every period — and each says how
 * `validUntil` composes, so an animation built from them answers it without
 * its author doing anything.
 *
 * Tier 5 of `src/core/`: `./easing.ts`, `./measure.ts`, `./protocol.ts`,
 * `./segment.ts` and `./style.ts`, nothing else. [LAW:one-way-deps]
 */

import { stepSequence, firstReaching, passAt, positiveSeconds, type StepSequence } from "./easing.js";
import { Measurement } from "./measure.js";
import { isRenderable, render, type Measurable, type Motion, type Renderable, type RenderOptions } from "./protocol.js";
import { Segment } from "./segment.js";
import { intersection, NEVER_CHANGES, Style, type ValidityInterval } from "./style.js";

/**
 * What a frame's drawing said of the validity interval the element named `key`, drawn at
 * `t`, is in, or nothing if the frame heard of no such drawing: handed to an
 * animation asked about a frame already drawn, so an answer only a drawing
 * knows goes up through the combinators that remapped the time. It reads by
 * `key` and not by the effect, which `reduced()` and a `repeat`'s `nth` build
 * anew at each asking, and by `t`, since one element may be drawn at two
 * moments. Parts sharing both share the intersection of what was drawn:
 * narrower and never wider. A drawing a container hid, by not handing on its
 * options, reads as none and stays early, unless a part sharing its key and
 * `t` told. An animation that does not read it ignores it, and one that
 * forwards it to no part stays early. [LAW:one-source-of-truth] The frame's
 * one drawing says it, so the answer cannot disagree with what the frame
 * shows.
 *
 * Every part read here is a look: an effect's frame, or an animation declared
 * to change only how its cells look (`Animation.looks`, read under `LOOK`).
 * So the layout question — when which cells exist may next change — is these
 * same reads answering never-changing for every part (`LAYOUT`).
 */
export type Reads = (t: number, key: string | typeof LOOK) => ValidityInterval | undefined;

/**
 * The key an animation declared a look (`Animation.looks`) is read under. A
 * drawing reports only under a string key (`RenderOptions.onReads`), so a
 * frame's drawing reads nothing here and the declared animation answers its
 * own hold, exactly; only the layout question reads it, as never-changing.
 * [LAW:types-are-the-program] A symbol, so no element's key can be it.
 */
export const LOOK: unique symbol = Symbol("look");

/**
 * The layout question: when which cells an animation draws, and where they
 * sit, may next change — every look read as never changing. An effect
 * changes how cells look and never which exist, and so does an animation
 * declared a look (`Animation.looks`); a combinator's own switches and every
 * other part still answer. It is the hold `placed` tells the frame, since a
 * layout change out of view moves the rows in view, and what a measurement
 * answers, since it draws nothing. [LAW:types-are-the-program]
 */
export const LAYOUT: Reads = () => NEVER_CHANGES;

/** A value of `T` at a time in seconds, and the validity interval it is in: what every animation answers, whatever its values. */
export interface Behavior<T> {
  /** The value at `t` seconds. */
  at(t: number): T;
  /** The first moment, never before `t`, at which the value may stop being `at(t)`: `t` while it moves, `Infinity` once it never will. */
  validUntil(t: number, moves?: Reads): number;
  /** The last moment, never after `t`, at which the value may have become `at(t)`: `t` while it moves, `-Infinity` if it always was. */
  validFrom(t: number, moves?: Reads): number;
  /** This animation with its motion taken out — a loop at its first value, a one-shot cut to its end — drawn in its place under reduced motion. */
  reduced(): Animation<T>;
}

/**
 * A value of `T` at a time, and — when its values are renderables — a
 * renderable itself, drawn wherever a renderable goes at the time of the
 * frame it is drawn in (`placedRender`). [LAW:types-are-the-program] The
 * face is on the type exactly when the values can be drawn: a tween of a
 * number is no renderable and a `Panel` refuses it; a tween mapped to a
 * `RichText` is one, and a `Panel` holds it.
 */
export type Animation<T> = Behavior<T> & ([T] extends [Renderable] ? Renderable & Measurable : unknown);

/** What a frame drawn at a time shows of an animation, and what that says. */
export interface Shown<T> {
  readonly value: T;
  /** The animation the value is drawn from: the one handed in, or under reduced motion its reduced form. */
  readonly drawn: Behavior<T>;
  /** Whether it is the animation reduced: drawn under reduced motion, changing only where content does. */
  readonly reduced: boolean;
}

/**
 * What a frame drawn at `t` shows of `animation` under `motion`, and when
 * that changes: the animation's, or under reduced motion its reduced form's
 * (`reduced`). [LAW:single-enforcer] The one place the preference is read:
 * every placed animation (`placedRender`), every effect, a spinner and
 * the template functions choose here, so a host told once
 * reduces every one.
 */
export function shownAt<T>(animation: Behavior<T>, t: number, motion: Motion): Shown<T> {
  const reduced = motion.reducedMotion === true;
  const drawn: Behavior<T> = reduced ? animation.reduced() : animation;
  return { value: drawn.at(t), drawn, reduced };
}

/** The validity interval `shown`, drawn at `t`, is in: its animation's two answers there, given what its drawing said. */
export function validityOf(shown: Shown<unknown>, t: number, moves?: Reads): ValidityInterval {
  return { validFrom: shown.drawn.validFrom(t, moves), validUntil: shown.drawn.validUntil(t, moves) };
}

/** The style saying a cell is in `validity`. */
export function stampValidity(validity: ValidityInterval): Style {
  return new Style({ validity });
}

/**
 * `segments`, every one carrying `validity` under whatever it already said: the
 * later `validFrom` and the sooner `validUntil` win (`Style.add`), so a
 * frame's validity is the intersection of its cells', narrower than the truth
 * and never wider. [LAW:single-enforcer] The one way a time is put on drawn
 * cells, by whatever draws for a time it knows.
 */
export function stampValidityFrame(segments: Iterable<Segment>, validity: ValidityInterval): Iterable<Segment> {
  return Segment.applyStyle(segments, stampValidity(validity));
}

/**
 * The moment a frame drawn under `options` is drawn for: the frame's time,
 * which the host writes once a frame (`RenderOptions.frame`), or with no
 * frame — a `print` — 0, the start of an animation's own clock, the one
 * moment it can name without reading one. [LAW:one-source-of-truth] Nothing
 * else hands a placed animation its time, so an animation inside another's
 * value draws at the frame's time too, never at a time a combinator mapped.
 */
export function frameTimeOf(options: RenderOptions): number {
  return options.frame?.time ?? 0;
}

/** `value` as what an animation's face draws. [LAW:no-silent-failure] An animation of numbers made through `Animation.of` has a face at runtime and nothing to draw. */
function drawable(value: unknown): Renderable {
  if (!isRenderable(value)) throw new TypeError("an Animation is drawn only when its values are renderables; place what it maps to (Animation.map)");
  return value;
}

/**
 * An animation placed in the frame `options` draws: its value at the frame's
 * time (`frameTimeOf`, `shownAt`), drawn whole by `draw` under the options it
 * is handed, every segment then stamped with its validity there under whatever
 * its own cells say. The frame is told (`RenderOptions.onValidity`) its
 * layout validity (`LAYOUT`): a frame of no cells, an element not yet
 * entered, must say when it will have some without a row to say it in, and a
 * switch cropped away may move the rows that show. A look — an effect's
 * frame, an animation declared one (`Animation.looks`) — changes how cells
 * look and never which exist, so its validity rides only on its cells, and a
 * crop that drops them drops it. Drawn first,
 * because the validity is asked with what the drawing said (`Reads`); each report
 * goes on outward too, since a value drawn inside a placement in this value
 * may be a part of an animation placed further out. [LAW:single-enforcer]
 * The one placement: an animation of renderables (`placedRender`), an effect
 * and a widget drawing one cell from an animation of its own (a caret's
 * blink) place through it, so how a time reaches an animation and how its
 * validity reaches the frame is written once.
 */
export function* placed<T>(animation: Behavior<T>, options: RenderOptions, draw: (value: T, options: RenderOptions) => Iterable<Segment>): Iterable<Segment> {
  const t = frameTimeOf(options);
  const shown = shownAt(animation, t, options);
  // What the drawing said, by the time each part was drawn at and its key.
  const said = new Map<number, Map<string | typeof LOOK, ValidityInterval>>();
  const onReads = (at: number, key: string, validity: ValidityInterval): void => {
    const atTime = said.get(at) ?? new Map<string | typeof LOOK, ValidityInterval>();
    said.set(at, atTime);
    const known = atTime.get(key);
    atTime.set(key, known === undefined ? validity : intersection(known, validity));
    options.onReads?.(at, key, validity);
  };
  const segments = [...draw(shown.value, { ...options, onReads })];
  // The cells carry the whole validity interval, so a crop takes it away with them. The frame is told the
  // layout validity (`LAYOUT`): a switch may move the rows that show even when it is cropped away, and a
  // look never does. Two walks: a drawing nothing read reads as none and stays early, which is not
  // `LAYOUT`'s answer.
  options.onValidity?.(validityOf(shown, t, LAYOUT));
  yield* stampValidityFrame(segments, validityOf(shown, t, (at, key) => said.get(at)?.get(key)));
}

/**
 * An animation's face, `render`: `placed`, its value drawn as the renderable
 * it is. A container — the library's or a user's — that draws its children
 * through `render` draws an animation among them with no word about time:
 * the validity goes back the way the time came in. [LAW:composability]
 */
export function placedRender(animation: Behavior<unknown>, options: RenderOptions): Iterable<Segment> {
  return placed(animation, options, (value, drawing) => render(drawable(value), drawing));
}

/**
 * An animation's face, `measure`: what it shows at the frame's time, measured,
 * and its validity there told (`RenderOptions.onValidity`), because a container lays
 * out from the measurement and must lay out again when it changes.
 */
export function placedMeasure(animation: Behavior<unknown>, options: RenderOptions): { minimum: number; maximum: number } {
  const t = frameTimeOf(options);
  const shown = shownAt(animation, t, options);
  options.onValidity?.(validityOf(shown, t, LAYOUT));
  return Measurement.get(options, drawable(shown.value));
}

/** What `Animation.of` makes of `X`: `X`, with the face its values call for. */
export type Faced<X extends Behavior<unknown>> = X & Animation<X extends Behavior<infer T> ? T : never>;

/**
 * Every member of `source`, its own and its class's, as own properties of a
 * new object: a method bound to `source`, a getter read off it live, a field
 * as it is. So a class instance keeps its methods, and a spread of the copy
 * is whole.
 */
function membersOf(source: object): Record<PropertyKey, unknown> {
  const copy: Record<PropertyKey, unknown> = {};
  for (let layer: object | null = source; layer !== null && layer !== Object.prototype; layer = Object.getPrototypeOf(layer) as object | null) {
    for (const key of Reflect.ownKeys(layer)) {
      if (key === "constructor" || Object.hasOwn(copy, key)) continue;
      const member = Object.getOwnPropertyDescriptor(layer, key)!;
      Object.defineProperty(
        copy,
        key,
        member.get !== undefined
          ? { enumerable: true, configurable: true, get: () => Reflect.get(source, key) }
          : { enumerable: true, configurable: true, writable: true, value: typeof member.value === "function" ? (member.value as (...args: unknown[]) => unknown).bind(source) : member.value },
      );
    }
  }
  return copy;
}

/**
 * Item `n` of `items` for every integer `n`, counted round the list both
 * ways: `n mod items.length`, the Euclidean remainder, so `-1` is the last.
 * What a rotation through a list is indexed by — `Animation.repeat(period,
 * cyclic(turns))` plays the turns in order for ever, before 0 too.
 * [LAW:no-silent-failure] An empty list has no item for any `n`, and is
 * refused when the rotation is made rather than when it is first read.
 */
export function cyclic<T>(items: readonly T[]): (n: number) => T {
  if (items.length === 0) throw new RangeError("cyclic: the list is empty, so no turn has an item");
  // Copied, so it stays the list it was made from whatever the caller does to its array.
  const held = [...items];
  return (n) => {
    if (!Number.isInteger(n)) throw new RangeError(`cyclic: a turn is a whole number, got ${n}`);
    return held[((n % held.length) + held.length) % held.length]!;
  };
}

export const Animation = {
  /**
   * `timed` as an animation: every member it carries kept (`membersOf`),
   * with the face its values call for — `render` and `measure`,
   * drawing it at the frame's time. Every animation made from a literal is
   * made here, the library's and a user's alike. [LAW:single-enforcer] The
   * one cast in the type: a literal's `T` is not known at runtime, so every
   * animation made here has the face, and one whose values are not
   * renderables throws when it is drawn.
   */
  of<X extends Behavior<unknown>>(timed: X): Faced<NoInfer<X>> {
    const faced = Object.assign(membersOf(timed), {
      render: (options: RenderOptions) => placedRender(faced as unknown as Behavior<unknown>, options),
      measure: (options: RenderOptions) => placedMeasure(faced as unknown as Behavior<unknown>, options),
    });
    return faced as unknown as Faced<NoInfer<X>>;
  },

  /**
   * Whether `animation` never changes again from `t`: a one-shot that has
   * run, a loop at a depth that shows no motion. [LAW:single-enforcer] The
   * one reading of "never": a `Transition`'s `done` and a lifecycle's
   * arrived and gone moments are this, so what ends a one-shot is written
   * once. An early answer the contract allows is a finite one, so `Infinity`
   * is only ever a true never.
   */
  done(animation: Behavior<unknown>, t: number): boolean {
    return animation.validUntil(t) === Number.POSITIVE_INFINITY;
  },

  /** `value` at every time, never changing. */
  constant<T>(value: T): Animation<T> {
    const still: Animation<T> = Animation.of({ at: () => value, validUntil: () => Number.POSITIVE_INFINITY, validFrom: () => Number.NEGATIVE_INFINITY, reduced: () => still });
    return still;
  },

  /**
   * `before` until 0, then `after`: an instant change at 0 — a cut, what a
   * one-shot is with its motion taken out, its start kept and its end at once.
   */
  cut<T>(before: T, after: T): Animation<T> {
    const cut: Animation<T> = Animation.of({
      at: (t: number) => (t < 0 ? before : after),
      validUntil: (t: number) => (t < 0 ? 0 : Number.POSITIVE_INFINITY),
      validFrom: (t: number) => (t < 0 ? Number.NEGATIVE_INFINITY : 0),
      reduced: () => cut,
    });
    return cut;
  },

  /**
   * The value `at` gives, taken to move at every moment: what an animation
   * that cannot say when it holds still is, so a host draws it every frame.
   * Reduced, it holds its first value, as a loop does; a one-shot built on
   * it says its own end (`transition`, `../renderables/effects.ts`).
   */
  continuous<T>(at: (t: number) => T): Animation<T> {
    return Animation.of({ at, validUntil: (t: number) => t, validFrom: (t: number) => t, reduced: () => Animation.constant(at(0)) });
  },

  /**
   * The time itself, in seconds, moving at every moment: what a clock, a
   * counter or anything else that reports the time is mapped from. It is
   * information and not motion, so reduced it is itself, and a clock shown
   * to a reader who wants no motion still keeps the time; motion computed
   * from the time is `continuous`, which reduced holds still.
   * [LAW:types-are-the-program]
   */
  time(): Animation<number> {
    const time: Animation<number> = Animation.of({ at: (t: number) => t, validUntil: (t: number) => t, validFrom: (t: number) => t, reduced: () => time });
    return time;
  },

  /**
   * `animation`'s value through `f`, changing when it does. Two values `f`
   * maps alike make an early answer, which the contract allows.
   */
  map<T, U>(animation: Behavior<T>, f: (value: T) => U): Animation<U> {
    return Animation.of({
      at: (t: number) => f(animation.at(t)),
      validUntil: (t: number, moves?: Reads) => animation.validUntil(t, moves),
      validFrom: (t: number, moves?: Reads) => animation.validFrom(t, moves),
      reduced: () => Animation.map(animation.reduced(), f),
    });
  },

  /**
   * `animation`, declared to change only how its cells look: its values all
   * draw the same cells in the same places — a sequence of frames padded to
   * one width, a caret's blink, a tween mapped to the color of one fixed
   * text. Its hold then rides only on the cells it draws, so a crop that
   * drops them drops it and an animation out of view wakes no host; in view
   * it changes exactly when `animation` does. Undeclared, a change is taken
   * to move cells, and is told to the frame from wherever it was cropped.
   * [LAW:types-are-the-program] The declaration is a value, read under
   * `LOOK`, so it holds wherever the animation is placed — on its own, or as
   * a part of any combinator. A declaration that is false — values that do
   * draw different cells — leaves a layout change out of view unseen.
   */
  looks<T>(animation: Behavior<T>): Animation<T> {
    return Animation.of({
      at: (t: number) => animation.at(t),
      validUntil: (t: number, moves?: Reads) => moves?.(t, LOOK)?.validUntil ?? animation.validUntil(t, moves),
      validFrom: (t: number, moves?: Reads) => moves?.(t, LOOK)?.validFrom ?? animation.validFrom(t, moves),
      reduced: () => Animation.looks(animation.reduced()),
    });
  },

  /**
   * Every one of `animations` at once, their values in order, changing when
   * the soonest of them does — so a stack of effects drawn together holds
   * still exactly while each of them does, and reduced each reduced — a
   * stagger with every child arrived. None never changes.
   */
  all<const T extends readonly unknown[]>(animations: { readonly [K in keyof T]: Behavior<T[K]> }): Animation<T> {
    return Animation.of({
      // [LAW:types-are-the-program] Each value at its own place in the tuple,
      // which `map` cannot say of its array.
      at: (t: number) => animations.map((animation: Behavior<unknown>) => animation.at(t)) as unknown as T,
      // A fold, not a spread: a stagger over a table's rows is a list as long
      // as the table, past what an engine takes as arguments.
      validUntil: (t: number, moves?: Reads) => animations.reduce((soonest: number, animation: Behavior<unknown>) => Math.min(soonest, animation.validUntil(t, moves)), Number.POSITIVE_INFINITY),
      validFrom: (t: number, moves?: Reads) => animations.reduce((latest: number, animation: Behavior<unknown>) => Math.max(latest, animation.validFrom(t, moves)), Number.NEGATIVE_INFINITY),
      reduced: () => Animation.all<T>(animations.map((animation: Behavior<unknown>) => animation.reduced()) as unknown as { readonly [K in keyof T]: Behavior<T[K]> }),
    });
  },

  /**
   * `animation` sampled once a step of `stepSequence`: within a step, its value at
   * the step's start, and at each step's start it moves on. It changes at the
   * first step's start the sampled animation has moved by: the end of this
   * step for one that moves every moment, the step its next change falls in
   * for one that holds longer, and never for one that never changes again.
   * The answer is read off what the animation says, never a comparison of
   * values, so one that is back on the same value by the next step still
   * turns the step there, an early answer the contract allows.
   * [LAW:one-source-of-truth] The one stepping rule, for an effect's frames
   * and a transition's schedule alike.
   */
  sampleAndHold<T>(animation: Behavior<T>, stepSequence: StepSequence): Animation<T> {
    return Animation.of({
      at: (t: number) => animation.at(stepSequence.validFrom(t)),
      validUntil(t: number, moves?: Reads) {
        const moved = animation.validUntil(stepSequence.validFrom(t), moves);
        if (moved === Number.POSITIVE_INFINITY) return moved;
        const end = stepSequence.validUntil(t);
        // The step boundaries after `t` are `end`, then each step's end in turn;
        // the value turns at the first one the animation has moved by.
        return moved <= end ? end : stepSequence.validFrom(moved) === moved ? moved : stepSequence.validUntil(moved);
      },
      // The value held now began at this step's start at the latest: an early
      // answer where the animation had not moved by it, which the contract
      // allows. One that always was never turned on any step.
      validFrom(t: number, moves?: Reads) {
        const began = stepSequence.validFrom(t);
        const moved = animation.validFrom(began, moves);
        return moved === Number.NEGATIVE_INFINITY ? moved : began;
      },
      // Reduced, nothing moves between steps, so there is nothing to sample on them.
      reduced: () => animation.reduced(),
    });
  },

  /**
   * `first` until `seconds`, then `then`, handed the time since it began —
   * each part on its own clock from 0, as every effect is. Before the switch
   * the value next changes when `first`'s does or at the switch, whichever is
   * sooner; after it, when `then`'s does, carried back onto this timeline.
   * Reduced, each part is reduced and the switch kept, so what either shows
   * shows on time; a one-shot that is the motion into what follows says its
   * own end (`transition`, `../renderables/effects.ts`).
   */
  sequence<T>(first: Behavior<T>, seconds: number, then: Behavior<T>): Animation<T> {
    positiveSeconds("Animation.sequence seconds", seconds);
    // `then`'s moment `local`, on its own clock, carried back onto this
    // timeline: the first moment whose time since the switch reaches
    // `local`, which the sum `local + seconds` can round to either side of —
    // under it, where `at` still shows the old value, or over it, a float
    // after the change showed.
    const carried = (local: number): number => (Number.isFinite(local) ? firstReaching(local + seconds, (x) => x - seconds >= local) : local);
    return Animation.of({
      at: (t: number) => (t - seconds >= 0 ? then.at(t - seconds) : first.at(t)),
      validUntil(t: number, moves?: Reads) {
        const into = t - seconds;
        if (into < 0) return Math.min(first.validUntil(t, moves), seconds);
        return Math.max(t, carried(then.validUntil(into, moves)));
      },
      // After the switch the value became what it is at the switch or when
      // `then`'s did since, whichever is later; before it, when `first`'s did.
      validFrom(t: number, moves?: Reads) {
        const into = t - seconds;
        if (into < 0) return first.validFrom(t, moves);
        return Math.min(t, Math.max(seconds, carried(then.validFrom(into, moves))));
      },
      reduced: () => Animation.sequence(first.reduced(), seconds, then.reduced()),
    });
  },

  /**
   * `nth(n)` for every time in the `n`th turn, `[n·period, (n+1)·period)`,
   * handed the time since that turn began — a one-shot played again every
   * `period` seconds, a different one each turn if `nth` says so. `n` is any
   * integer, so a timeline run back past 0 is in turn −1. Within a turn the
   * value next changes when the turn's does or at the next turn, whichever is
   * sooner, and became what it is when the turn's did or at this turn's start,
   * whichever is later: run backwards, a host wakes where the turn began.
   * Reduced, each turn is reduced and the turns kept, so a turn showing
   * something new still shows it on time and a one-shot inside cuts to its
   * end there. Nothing is walked through: a call reads only its turn.
   */
  repeat<T>(period: number, nth: (n: number) => Behavior<T>): Animation<T> {
    positiveSeconds("Animation.repeat period", period);
    // [LAW:single-enforcer] Which turn a time is in, and how far into it, is
    // `passAt`, the wrap a step sequence and `WrapMode.loop` read time through, so a
    // repeat beside a loop of the same period turns on the same float; where
    // a turn begins and the next begins are a one-step sequence's two ends.
    const turns = stepSequence([period]);
    // The turn's moment `local`, on its own clock, carried onto this one: the
    // first float the wrap places at or past `local` in turn `n`, or in a
    // later turn, found as `sequence` carries its second part's.
    const carried = (n: number, began: number, local: number): number =>
      Number.isFinite(local)
        ? firstReaching(began + local, (x) => {
            const { pass, into } = passAt("Animation.repeat", x, period);
            return pass > n || (pass === n && into >= local);
          })
        : local;
    return Animation.of({
      at: (t: number) => {
        const { pass, into } = passAt("Animation.repeat", t, period);
        return nth(pass).at(into);
      },
      validUntil(t: number, moves?: Reads) {
        const { pass, into } = passAt("Animation.repeat", t, period);
        return Math.max(t, Math.min(turns.validUntil(t), carried(pass, turns.validFrom(t), nth(pass).validUntil(into, moves))));
      },
      validFrom(t: number, moves?: Reads) {
        const { pass, into } = passAt("Animation.repeat", t, period);
        const began = turns.validFrom(t);
        return Math.min(t, Math.max(began, carried(pass, began, nth(pass).validFrom(into, moves))));
      },
      reduced: () => Animation.repeat(period, (n) => nth(n).reduced()),
    });
  },
};
