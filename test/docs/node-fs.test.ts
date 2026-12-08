/**
 * The `node:fs` stand-in a live program's report is written through: fd 1
 * and fd 2 are the program's terminal (end to end in
 * test/docs/simulated-process.test.ts); any other descriptor fails as Node's
 * does on a process with nothing open there.
 */
import { describe, expect, it } from "vitest";
import { writeSync } from "../../docs/.vitepress/node-fs.js";

describe("node-fs stand-in", () => {
  it("refuses a descriptor other than the standard streams with EBADF", () => {
    expect(() => writeSync(3, new TextEncoder().encode("x"))).toThrow(expect.objectContaining({ code: "EBADF" }));
  });
});
