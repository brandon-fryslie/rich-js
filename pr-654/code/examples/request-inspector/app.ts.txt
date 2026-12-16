import { frameRate, renderToString } from "@promptctl/rich-js";
import { App, keyName, type TerminalHost } from "@promptctl/rich-js/host";
import { handoff, inspect, plot } from "./report.js";
import { sample, seedTicks, traffic } from "./sample.js";
import { Investigation, RequestWindow, span, extend, type Range } from "./stream.js";

export const capacity = 1440;

export async function run(host: TerminalHost, feed: RequestWindow, source: string,
  pull?: (signal: AbortSignal) => Promise<void>, publish?: (text: string) => void) {
  // [LAW:no-ambient-temporal-coupling] Polling queues a later draw. Until
  // then, pointer and key events belong to the chart still on the screen.
  let shown = feed.snapshot;
  const view = new Investigation(() => shown);
  if (!host.isTTY) {
    host.write(renderToString(handoff(view, source), { width: host.size().cols, colorSystem: null }) + "\n");
    return;
  }
  let print = false;
  const app = new App({
    host, surface: "alternate", quitKeys: ["q", "ctrl+c"],
    autoRefresh: false,
    view: () => {
      const { cols, rows } = host.size();
      shown = feed.snapshot;
      return inspect(view, source, cols, rows);
    },
  });
  let anchor: Range | undefined;
  app.onKey(press => {
    anchor = undefined;
    const key = keyName(press);
    if (key === "x" && view.data.rows.length) {
      if (publish) return publish(renderToString(handoff(view, source), { width: 96, colorSystem: null }));
      print = true;
      app.stop();
    } else if (view.key(key)) app.refresh();
  });
  app.onMouse(event => {
    const size = view.data.rows.length;
    const { cols, rows } = host.size();
    const chart = plot(cols, rows, size);
    if (!size || !chart.visible || event.type === "mouse_down") anchor = undefined;
    if (!size || !chart.visible) return;
    const col = event.x - chart.x;
    if (event.type === "mouse_down" && event.button === 0 && col >= 0 && col < chart.width &&
      event.y >= chart.y && event.y < chart.y + chart.height) anchor = span(col, col, size, chart.width);
    if (anchor === undefined) return;
    const end = Math.max(0, Math.min(col, chart.width - 1));
    view.select(extend(anchor, span(end, end, size, chart.width)));
    if (event.type === "mouse_up") anchor = undefined;
    app.refresh();
  });
  // [LAW:effects-at-boundaries] A file can drain many chunks per tick.
  // Repaint at most three times per second, only for changed live data.
  const done = app.run();
  const controller = new AbortController();
  let reading: Promise<void> | undefined;
  const stop = pull && app.clock.every(frameRate(3), () => {
    if (!reading) {
      reading = pull(controller.signal).catch(error => app.fail(error)).finally(() => { reading = undefined; });
    }
    if (view.live && shown !== feed.snapshot) app.refresh();
  });
  try {
    await done;
  } finally {
    stop?.();
    controller.abort();
    await reading;
  }
  if (print) host.write(renderToString(handoff(view, source), { width: host.size().cols }) + "\n");
}

export function watchSample(host: TerminalHost, injectTimeout: boolean, publish?: (text: string) => void) {
  const feed = new RequestWindow(capacity);
  feed.append(sample.split("\n"));
  let tick = seedTicks;
  return run(host, feed, "SAMPLE LIVE", async () => {
    feed.append(traffic(tick++, injectTimeout));
  }, publish);
}
