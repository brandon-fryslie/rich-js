import type { Command, Run, Session, Step } from "./candybar.js";

interface Moment { index: number; playing: boolean }
export interface Transport {
  scenario: {
    steps: Step[];
    subscribe(listener: (moment: Moment) => void): void;
    pause(): void;
    play(): void;
    seek(fraction: number): void;
  };
  frame(size: { width: number; rows: number }): Promise<{
    pending: string[];
    rows: { runs: (Run & { link?: string; region?: { name: string } })[] }[];
  }>;
}

// [LAW:effects-at-boundaries] The worker supplies the transport and receives
// every frame or failure. Its termination disposes the browser daemon and timers.
export function startSession(
  { scenario, frame }: Transport, width: number, visible: boolean, send: (message: Session) => void,
): (command: Command) => void {
  const { steps } = scenario;
  scenario.pause();
  // Start with the first edit so git, context and tool activity are all visible.
  const seek = (index: number) => scenario.seek(steps[index]!.at + Number.EPSILON);
  seek(9);

  // [LAW:no-ambient-temporal-coupling] Serialise calls into the daemon. A seek
  // or resize supersedes a draw, including one waiting for git to answer.
  let latest: Moment;
  let drawing = false;
  let refresh: ReturnType<typeof setTimeout> | undefined;
  let previous: string | undefined;
  function redraw() {
    clearTimeout(refresh);
    // Pause and seek each notify. Read the resulting moment once per command.
    void Promise.resolve().then(draw).catch(error => send({ kind: "error", reason: String(error) }));
  }
  async function draw() {
    if (drawing || !visible) return;
    drawing = true;
    try {
      for (;;) {
        const moment = latest;
        const columns = width;
        const bar = await frame({ width: columns, rows: 30 });
        if (!visible) return;
        if (moment !== latest || columns !== width) continue;
        // [LAW:effects-at-boundaries] Keep session-specific dispatch URLs in
        // the worker. A selection on the site only inspects the styled text.
        const rows = bar.rows.map(row => row.runs.map(({ text, fg, bg, attrs, region }) =>
          ({ text, fg, bg, attrs, action: region?.name })));
        const key = JSON.stringify([moment.index, moment.playing, columns, rows]);
        if (key !== previous) {
          send({ kind: "frame", index: moment.index, playing: moment.playing, steps, columns, rows });
          previous = key;
        }
        // A seek can return cached Git and activity data before the watchers
        // see the new files. Match the bar's one-second cadence while paused.
        // During playback the scenario itself already ticks every second.
        if (bar.pending.length || !moment.playing) {
          refresh = setTimeout(redraw, bar.pending.length ? 200 : 1000);
        }
        return;
      }
    } finally {
      drawing = false;
    }
  }
  scenario.subscribe(moment => {
    latest = moment;
    redraw();
  });
  return data => {
    switch (data.kind) {
      case "play": scenario.play(); break;
      case "pause": scenario.pause(); break;
      case "seek": scenario.pause(); seek(data.index); break;
      case "width": width = data.width; redraw(); break;
      case "visible":
        visible = data.visible;
        if (visible) redraw();
        else scenario.pause();
        break;
    }
  };
}
