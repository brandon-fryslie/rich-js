/*
 * The README's quick start is examples/quick-start/quick-start.ts, quoted
 * whole. The file is compiled with every other example, so the README's one
 * program names only symbols the library has; this test keeps the quote and
 * the file the same text.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { REPO_ROOT } from "../../scripts/repo-facts.js";

const read = (file: string): string => readFileSync(path.join(REPO_ROOT, file), "utf8");

it("the README's quick start quotes examples/quick-start/quick-start.ts", () => {
  const program = read("examples/quick-start/quick-start.ts").trimEnd();
  expect(read("README.md")).toContain(["## Quick start", "", "```typescript", program, "```"].join("\n"));
});
