// Change the seed or edit any of its eight base roles in the terminal.
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";
import { run } from "./app.js";
await run(new NodeTerminalHost(), "dracula", { publish: text => process.send?.(text) });
