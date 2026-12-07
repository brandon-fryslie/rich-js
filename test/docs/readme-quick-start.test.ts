/*
 * The README's quick start is examples/quick-start/quick-start.ts, quoted
 * whole. The file is compiled with every other example, so the README's one
 * program names only symbols the library has; this test keeps the quote and
 * the file the same text.
 *
 * [LAW:one-source-of-truth] The README's fences are read by the parser the
 * docs build reads every page with, so "the quick start" is the one fence
 * under that heading, not any text that happens to match it.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { REPO_ROOT } from "../../scripts/repo-facts.js";
import { scanFences } from "../../docs/.vitepress/example-markers.js";

const read = (file: string): string => readFileSync(path.join(REPO_ROOT, file), "utf8");

it("the README's quick start quotes examples/quick-start/quick-start.ts", () => {
  const quoted = scanFences("README.md", read("README.md"))
    .filter((fence) => fence.section === "Quick start")
    .map((fence) => fence.code.trimEnd());
  expect(quoted).toEqual([read("examples/quick-start/quick-start.ts").trimEnd()]);
});
