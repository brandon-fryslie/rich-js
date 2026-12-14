import { Console } from "@promptctl/rich-js";
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";
import { run } from "./app.js";
import { profiles } from "./probe.js";
import { report } from "./trace.js";

const host = new NodeTerminalHost();
if (host.isTTY) await run(host, await profiles(), { kind: "local" });
else process.stdout.write("Local environment only · no probe\n" + report(new Console().terminalFeatures, "strict") + "\n");
