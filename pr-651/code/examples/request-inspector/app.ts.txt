import { Console, Group } from "@promptctl/rich-js";
import { App, keyName } from "@promptctl/rich-js/host";
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";
import { analyze } from "./log.js";
import { inspect, ranking, summary } from "./report.js";

export async function run(text: string) {
  const report = analyze(text);
  const host = new NodeTerminalHost();
  if (!host.isTTY) {
    new Console({ colorSystem: null }).print(new Group(summary(report), ranking(report.routes)));
    return;
  }
  let index = 0;
  let errors = false;
  const app = new App({
    host, surface: "alternate", quitKeys: ["q", "ctrl+c"],
    view: () => {
      const { cols, rows } = host.size();
      return inspect(report, index, errors, cols, rows);
    },
  });
  app.onKey(press => {
    const key = keyName(press);
    if (key === "e") errors = !errors;
    else if (key === "down" || key === "j") index = (index + 1) % report.routes.length;
    else if (key === "up" || key === "k") index = (index + report.routes.length - 1) % report.routes.length;
    else return;
    app.refresh();
  });
  await app.run();
}
