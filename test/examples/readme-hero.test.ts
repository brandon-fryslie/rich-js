/*
 * The README's hero image is what examples/readme-hero/hero.ts draws. The
 * committed SVG is a file snapshot of it, so a change to the library's output
 * or to the hero fails here until the picture is redrawn with `-u`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { REPO_ROOT } from "../../scripts/repo-facts.js";
import { heroSvg } from "../../examples/readme-hero/hero.js";

it("the README's hero image is what the hero draws", async () => {
  const shown = readFileSync(path.join(REPO_ROOT, "examples/readme-hero/releases.ts"), "utf8");
  await expect(heroSvg(shown)).toMatchFileSnapshot("../../docs/public/readme-hero.svg");
});
