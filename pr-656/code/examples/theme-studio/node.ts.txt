import { writeFileSync } from "node:fs";
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";
import { exportTheme, seed } from "./palette.js";
import { run } from "./app.js";

const name = process.argv[2] ?? "dracula";
const host = new NodeTerminalHost();
if (!host.isTTY) process.stdout.write(exportTheme(seed(name), "module") + "\n");
else await run(host, name, { save(content, extension) {
  const file = `palette-${Date.now()}.${extension}`;
  try {
    writeFileSync(file, content + "\n", { flag: "wx" });
    return `Saved ${file}`;
  } catch (error) {
    return String(error);
  }
} });
