/**
 * Shared internal helpers for the rich-js template binding layer.
 *
 * [LAW:one-source-of-truth] `styleOver` is the one way a Style goes over an
 * existing RichText fragment: on a copy, the new style on top. The style
 * functions reach it through `applyStyleToFragment`, behind the fragment gate;
 * the animation functions stamp validity through it directly.
 */

import { layerStyle, type Style } from "../core/style.js";
import { RichText } from "../core/text.js";

/**
 * Apply a style on top of an already-styled RichText fragment.
 *
 * [LAW:single-enforcer] Type validation lives here; callers trust the result.
 * The `"liftable"` arg type lifts string literals to `RichText` via the
 * engine's `fromString` before the body runs, so `child` is always a
 * `RichText` by the time this runs. The instanceof check exists because
 * `"liftable"` admits any non-primitive — the engine cannot prove the object
 * is the binding's own `T`. Misuse (`{{ red someMap }}`) fails loudly here
 * rather than producing a malformed fragment.
 *
 * Conflict resolution: `Style.add` — the outer (newly applied) style wins. A
 * base style that is a name is layered under, not resolved: a template runs
 * before the render whose theme says what the name stands for.
 */
export function applyStyleToFragment(child: unknown, style: Style): RichText {
  return styleOver(asFragment(child), style);
}

/**
 * `fragment` with `style` laid over its own, as a copy: the engine may hand the
 * one fragment a scope holds to more than one emission.
 */
export function styleOver(fragment: RichText, style: Style): RichText {
  const result = fragment.copy();
  result.style = layerStyle(fragment.style, style);
  return result;
}

/**
 * The gate every `"liftable"` slot's value crosses: the binding's own `T`, or
 * a loud failure. [LAW:parse-dont-validate] What leaves is a `RichText`, so
 * no body re-checks it.
 */
export function asFragment(child: unknown): RichText {
  if (!(child instanceof RichText)) {
    throw new TypeError(
      `template function expected a RichText fragment, got ${typeof child === "object" ? Object.prototype.toString.call(child) : typeof child}`,
    );
  }
  return child;
}

/**
 * A fragment slot whose result's text is computed from the fragment's text
 * alone, never from its style (`content`, go-template-js's `ArgRole`): what
 * `fg` or `bold` styles, a frame `frames` shows, the text `glyphs` reglyphs.
 * A mark on the fragment keeps the side it arrived on, so a color animated
 * inside it is still a paint change when it reaches the output.
 * [LAW:types-are-the-program] A body that read its fragment's style to choose
 * its text would make that claim false, and the slot must then carry no role.
 */
export const FRAGMENT = { type: "liftable", role: "content" } as const;
