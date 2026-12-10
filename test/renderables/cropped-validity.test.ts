/** A Viewport keeps validity metadata only for the effect cells it draws. */

import { describe, expect, it } from "vitest";
import { ColorDepth } from "../../src/core/color.js";
import type { Renderable, RenderOptions } from "../../src/core/protocol.js";
import { RichText } from "../../src/core/text.js";
import { Effected } from "../../src/renderables/effect.js";
import { ATTRIBUTE_DEFAULTS, blink } from "../../src/renderables/effects.js";
import { Group } from "../../src/renderables/group.js";
import { Viewport } from "../../src/renderables/viewport.js";
import { drawnAt } from "./in-frame.js";

const OPTIONS: RenderOptions = { maxWidth: 20, colorSystem: ColorDepth.TRUECOLOR };
const NEVER = Number.POSITIVE_INFINITY;
/** Sample times at one frame a second and sixty, and far out. */
const TIMES = [0, 1, 2, 1 / 60, 2 / 60, 1e6];

/** A blinking line: its next change is its next half second. */
const blinking = (): Renderable => new Effected(new RichText("blinks"), blink(ATTRIBUTE_DEFAULTS.blink), { key: "blink" });
const still = (label: string): Renderable => new RichText(label);

/** Rows 0..n-1 of still text, then the blinking line. */
const tall = (n: number): Renderable => new Group(...Array.from({ length: n }, (_, i) => still(`row ${i}`)), blinking());

describe("a crop drops the validity intervals of the looks it drops", () => {
  it("a blink carries its next half second only in view", () => {
    const viewport = new Viewport({ rows: 2 });
    const view = viewport.showing(tall(5));
    for (const t of TIMES) {
      expect(drawnAt(view, t, OPTIONS).validUntil).toBe(NEVER);
    }
    viewport.scrollTo(4);
    drawnAt(view, 0, OPTIONS); // the move takes at the next frame
    for (const t of TIMES) {
      expect(drawnAt(view, t, OPTIONS).validUntil).toBe(Math.floor(t * 2 + 1) / 2);
    }
  });
});
