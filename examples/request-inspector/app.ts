import { Console, frameRate } from "@promptctl/rich-js";
import { App, keyName } from "@promptctl/rich-js/host";
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";
import { handoff, inspect, plot } from "./report.js";
import { sample, seedTicks, traffic } from "./sample.js";
import { Investigation, RequestWindow, span } from "./stream.js";

export const capacity = 1440;

export async function run(feed: RequestWindow, source: string, pull?: () => string[]) {
  const view = new Investigation(() => feed.snapshot);
  const host = new NodeTerminalHost();
  if (!host.isTTY) {
    new Console({ colorSystem: null }).print(handoff(view));
    return;
  }
  let print = false;
  const app = new App({
    host, surface: "alternate", quitKeys: ["q", "ctrl+c"],
    autoRefresh: false,
    view: () => {
      const { cols, rows } = host.size();
      return inspect(view, source, cols, rows);
    },
  });
  let anchor: number | undefined;
  app.onKey(press => {
    anchor = undefined;
    const key = keyName(press);
    if (key === "x" && view.data.rows.length) {
      print = true;
      app.stop();
    } else if (view.key(key)) app.refresh();
  });
  app.onMouse(event => {
    const size = view.data.rows.length;
    const { cols, rows } = host.size();
    const chart = plot(cols, rows, size);
    if (!size || !chart.visible) return;
    const col = event.x - chart.x;
    if (event.type === "mouse_down" && event.button === 0 && col >= 0 && col < chart.width &&
      event.y >= chart.y && event.y < chart.y + chart.height) anchor = col;
    if (anchor === undefined) return;
    const end = Math.max(0, Math.min(col, chart.width - 1));
    view.select(span(anchor, end, size, chart.width));
    if (event.type === "mouse_up") anchor = undefined;
    app.refresh();
  });
  // [LAW:effects-at-boundaries] Poll the data source on the host clock,
  // independently of rendering. A paused view retains no extra frames.
  const done = app.run();
  const stop = pull && app.clock.every(frameRate(3), () => {
    try {
      const lines = pull();
      if (lines.length) {
        feed.append(lines);
        if (view.live) app.refresh();
      }
    } catch (error) {
      app.fail(error);
    }
  });
  try {
    await done;
  } finally {
    stop?.();
  }
  if (print) new Console().print(handoff(view));
}

export function watchSample(injectTimeout: boolean) {
  const feed = new RequestWindow(capacity);
  feed.append(sample.split("\n"));
  let tick = seedTicks;
  return run(feed, "SAMPLE LIVE", () => traffic(tick++, injectTimeout));
}
