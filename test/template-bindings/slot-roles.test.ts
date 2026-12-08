import { describe, expect, it } from "vitest";
import { createEngine, type ArgSlot, type TemplateFunc } from "@promptctl/go-template-js";
import { renderMarkup } from "../../src/core/markup.js";
import { RichText } from "../../src/core/text.js";
import { richTextFuncs, withAnimation } from "../../src/template-bindings/index.js";

// [LAW:behavior-not-structure] A slot's role is a claim about its function's body, which the engine
// cannot see: a `style` argument never changes the text the function returns, and a `content` one
// changes it only through its own text, never its style. `emitted` trusts the claim to decide which
// animated values the frame is told, so every function the binding registers is held to it here,
// by what it returns.

const funcs = withAnimation(
  { fromString: (s) => new RichText(s), isT: (v) => v instanceof RichText, toString: (rt) => rt.plain, funcs: richTextFuncs() },
  () => ({ time: 0.5 }),
).funcs!;
const engine = createEngine<RichText>({ fromString: (s) => new RichText(s), isT: (v) => v instanceof RichText, toString: (rt) => rt.plain, funcs });

/** Strings a style slot is tried with; each function takes the ones it accepts, and must accept two. */
const STYLE_VALUES = ["#ff0000", "#0000ff", "bold", "italic red", "https://a.example", "https://b.example"];
/** The same text twice, styled two ways: a `content` slot must return the same text for both. */
const FRAGMENTS = [new RichText("pulse"), renderMarkup("[bold red]pu[/][blue]lse[/]")];
/** What a slot with no role is given, where its type alone does not say. */
const PLAIN_ARGS: Readonly<Record<string, Readonly<Record<number, unknown>>>> = { glyphs: { 0: "typewriter" } };

const typeOf = (slot: ArgSlot): string => (typeof slot === "string" ? slot : slot.type);
const roleOf = (slot: ArgSlot): string | undefined => (typeof slot === "string" ? undefined : slot.role);

/** The value each of `name`'s slots takes when it is not the one under test. */
function baseArgs(name: string, func: TemplateFunc): unknown[] {
  return func.argTypes.map((slot, i) => {
    if (roleOf(slot) === "content") return FRAGMENTS[0];
    if (roleOf(slot) === "style") return STYLE_VALUES[0];
    if (typeOf(slot) === "float") return 1;
    const given = PLAIN_ARGS[name]?.[i];
    if (given === undefined) throw new Error(`${name}: slot ${i} (${typeOf(slot)}) has no value to be called with; add one to PLAIN_ARGS`);
    return given;
  });
}

/** The text `name` returns for `args`, or undefined when it refuses them. */
function textOf(name: string, args: readonly unknown[]): string | undefined {
  const call = `{{ ${name} ${args.map((_, i) => `.a${i}`).join(" ")} }}`;
  const data = Object.fromEntries(args.map((a, i) => [`a${i}`, a]));
  try {
    return RichText.fromFragments(engine.compile(call)(data)).plain;
  } catch {
    return undefined;
  }
}

const declaring = Object.entries(funcs).filter(([, func]) => func.argTypes.some((slot) => roleOf(slot) !== undefined));

describe("every slot role the binding declares holds of its function's body", () => {
  it("covers the style functions and the animation functions that take a fragment", () => {
    expect(declaring.map(([name]) => name)).toEqual(expect.arrayContaining(["fg", "bg", "underlineColor", "bold", "link", "style", "frames", "glyphs"]));
  });

  for (const [name, func] of declaring) {
    func.argTypes.forEach((slot, i) => {
      const role = roleOf(slot);
      if (role === undefined) return;
      it(`${name}, slot ${i} (${role})`, () => {
        const values = role === "style" ? STYLE_VALUES : FRAGMENTS;
        const texts = values.map((value) => {
          const args = baseArgs(name, func);
          args[i] = value;
          return textOf(name, args);
        });
        const accepted = texts.filter((text): text is string => text !== undefined);
        expect(accepted.length, `${name} accepts at least two of ${JSON.stringify(values.map(String))}`).toBeGreaterThanOrEqual(2);
        expect(new Set(accepted).size, `${name} returns one text whatever its ${role} argument is`).toBe(1);
      });
    });
  }
});
