import { writeFileSync } from "node:fs";
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";
import { installTraceback } from "@promptctl/rich-js/node/traceback";
import { NodeFileSystem } from "../_capabilities/node-file-system.js";
import { run } from "./app.js";
import { loadSession } from "./data/loader.js";
import { parseBlocks } from "./data/parser.js";
import { review } from "./review.js";

installTraceback();
const fs = new NodeFileSystem();
const file = process.argv[2];
if (file) {
  const { lines, skipped } = loadSession(fs, file);
  if (!lines.length) throw new Error("No Claude records found");
  process.stdout.write([`${skipped} malformed lines skipped`, ...review(parseBlocks(lines), lines).summary].join("\n") + "\n");
} else {
  await run(new NodeTerminalHost(), fs, {
    save(summary) {
      const path = `handoff-${Date.now()}.txt`;
      writeFileSync(path, summary, { flag: "wx", mode: 0o600 });
      return path;
    },
  }).done;
}
