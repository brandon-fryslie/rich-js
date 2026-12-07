/*
 * The README's hero image is what examples/readme-hero/hero.ts draws. The
 * committed SVG is a file snapshot of it, so a change to the library's output
 * or to the hero fails here until the picture is redrawn with `-u`.
 */
import { expect, it } from "vitest";
import { heroSvg } from "../../examples/readme-hero/hero.js";

it("the README's hero image is what the hero draws", async () => {
  await expect(heroSvg()).toMatchFileSnapshot("../../docs/public/readme-hero.svg");
});
