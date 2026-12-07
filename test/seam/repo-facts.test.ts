/*
 * The two judgements scripts/repo-facts.ts makes for every gate that asks it:
 * whether a path is inside a root, and whether an exports key is one Node
 * resolves as the package or a subpath of it.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import { exportsKey, isPathInside } from "../../scripts/repo-facts.js";

describe("isPathInside", () => {
  it("holds a name that begins with two dots inside the root", () => {
    expect(isPathInside("examples", path.join("examples", "..cache", "x.ts"))).toBe(true);
  });

  it("refuses the root itself, its parent, and anything beside it", () => {
    expect(isPathInside("examples", "examples")).toBe(false);
    expect(isPathInside("examples", ".")).toBe(false);
    expect(isPathInside("examples", path.join("src", "x.ts"))).toBe(false);
  });
});

describe("exportsKey", () => {
  it.each([".", "./widgets", "./node/save", "./*"])("takes %s", (key) => {
    expect(exportsKey(key)).toBe(key);
  });

  it.each(["widgets", "./", "./../x", "./a//b", "./a/./b", "import"])("refuses %s", (key) => {
    expect(() => exportsKey(key)).toThrow(`exports key '${key}'`);
  });
});
