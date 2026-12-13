import { readFileSync } from "node:fs";
import { run } from "./app.js";
import { sample } from "./sample.js";

// [LAW:effects-at-boundaries] Only the local entry opens files.
try {
  const path = process.argv[2];
  const text = path === undefined ? sample : readFileSync(path === "-" ? 0 : path, "utf8");
  await run(text);
} catch (error) {
  process.stderr.write(`request-inspector: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
