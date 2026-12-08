import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { workerEntryDiagnostics } from "../../docs/.vitepress/live-entries.js";

it("checks transitive code under the actual worker surface", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "rich-worker-types-"));
  try {
    const entry = path.join(directory, "entry.mts");
    writeFileSync(entry, 'export { run } from "./host.mjs";');
    writeFileSync(path.join(directory, "host.mts"), `
      import * as fs from "node:fs";
      import "node:os";
      export function run() {
        const p = process;
        p.cwd();
        p.on("uncaughtException", () => {});
        p.stdout.getWindowSize();
        globalThis.process.cwd();
        fs.writeFileSync("file", Buffer.from("text"));
      }
    `);
    const errors = (await workerEntryDiagnostics(new Map([["entry", entry]]))).get("entry")!.join("\n");
    for (const missing of ["node:os", "cwd", "uncaughtException", "getWindowSize", "globalThis", "writeFileSync", "Buffer"]) {
      expect(errors).toContain(missing);
    }
    expect(errors).toMatch(/host\.mts:\d+:\d+:/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
