// Replay documented terminal responses in memory. See trace.ts for the requests.
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";
import { profiles } from "./probe.js";
import { run } from "./app.js";
await run(new NodeTerminalHost(), await profiles(), { kind: "sample", publish: text => process.send?.(text) });
