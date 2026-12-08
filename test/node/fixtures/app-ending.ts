// An app on the alternate screen that ends the way argv names, for
// test/node/crash-order.test.ts and test/node/exit-failure.test.ts.
// `traceback` as the second argument installs the rich crash reporter first,
// the way a program's entry point would. The third names an undo that fails
// when the program ends, run by an exit handler the fixture adds to the app's
// host after the app's own.
import { writeSync } from "node:fs";
import { App } from "../../../src/host/app.js";
import { NodeTerminalHost } from "../../../src/node/terminal-host.js";
import { installTraceback } from "../../../src/node/traceback.js";
import { RichText } from "../../../src/core/text.js";

const [ending, reporter, undo = "none"] = process.argv.slice(2);
if (reporter === "traceback") installTraceback();

const host = new NodeTerminalHost();
let frames = 0;
const app = new App({
  host,
  surface: "alternate",
  view: () => {
    frames += 1;
    // `exit-in-view`: the program ends from inside its second frame's render.
    if (ending === "exit-in-view" && frames === 2) process.exit(3);
    return new RichText("FRAME", { end: "" });
  },
});
void app.run();

const undos: Record<string, () => void> = {
  none: () => {},
  fails: () => {
    throw new Error("UNDO-FAILED");
  },
  aggregate: () => {
    throw new AggregateError([new Error("MEMBER-A"), new Error("MEMBER-B")], "UNDOS-FAILED");
  },
  // Larger than a pipe holds, its end marked so a reader can tell it got all of it.
  huge: () => {
    throw new Error(`${"PART ".repeat(40_000)}HUGE-END`);
  },
};
const failing = undos[undo];
if (failing === undefined) throw new Error(`app-ending: no undo named ${JSON.stringify(undo)}`);
host.onExit(failing);
// An exit listener added after the handler: it runs on every ending but a
// signal's, unless the handler's throw skips it.
process.on("exit", () => writeSync(1, "LATER-EXIT-LISTENER\n"));

const endings: Record<string, () => void> = {
  throw: () => {
    setTimeout(() => {
      throw new Error("thrown after the first frame");
    });
  },
  // More stderr than a pipe holds, still queued when the program crashes.
  flood: () => {
    process.stderr.write(`${"NOISE ".repeat(40_000)}NOISE-END\n`);
    setTimeout(() => {
      throw new Error("thrown after the flood");
    });
  },
  reject: () => {
    void Promise.reject(new Error("rejected after the first frame"));
  },
  // Alive until the parent's signal ends it.
  signal: () => {
    setInterval(() => {}, 1000);
  },
  exit: () => process.exit(3),
  "exit-in-view": () => app.refresh(),
  stop: () => app.stop(),
  suspend: () => {
    void app.suspend().then(() => app.stop());
  },
};
endings[ending!]!();
