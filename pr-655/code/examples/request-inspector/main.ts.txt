// Live sample traffic. Flip this and press Restart to force /search timeouts.
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";
import { watchSample } from "./app.js";
await watchSample(new NodeTerminalHost(), false, text => process.send?.(text));
