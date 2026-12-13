/// <reference lib="dom" />
import type { Command, Session, Step, Run } from "./candybar.js";

// [LAW:effects-at-boundaries] cc-candybar's Pages build contains the daemon,
// simulated filesystem and scenario clock. One worker owns their lifetime.
// Pin both the Pages commit and the bytes we execute in the visitor's browser.
const source = "https://cdn.jsdelivr.net/gh/promptctl/cc-candybar@947c76fcb0feb5ce2ac22c4de3c03033980ff9d4/main/transport.js";
const integrity = "sha384-Y2oFy3br28w5u9NAXZvCXLGZk06fCdMFpxiC9Hd0CS2tvi10bLOZdCv3X3RJbUc1";

interface Moment { index: number; playing: boolean }
interface Transport {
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

async function load(): Promise<Transport> {
  const response = await fetch(source, { integrity, credentials: "omit", signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`cc-candybar returned HTTP ${response.status}`);
  const url = URL.createObjectURL(await response.blob());
  try {
    return (await import(/* @vite-ignore */ url)).transport;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function send(message: Session) {
  postMessage(message);
}

function fail(error: unknown) {
  send({ kind: "error", reason: error instanceof Error ? error.message : String(error) });
}

async function start(width: number) {
  let visible = true;
  // Resizing while the import is pending must not start another daemon.
  onmessage = ({ data }: MessageEvent<Command>) => {
    if (data.kind === "width") width = data.width;
    if (data.kind === "visible") visible = data.visible;
  };
  const { scenario, frame } = await load();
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
    void draw().catch(fail);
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
  onmessage = ({ data }: MessageEvent<Command>) => {
    switch (data.kind) {
      case "play": scenario.play(); break;
      case "pause": scenario.pause(); break;
      case "seek": scenario.pause(); seek(data.index); break;
      case "width": width = data.width; redraw(); break;
      case "visible":
        visible = data.visible;
        if (!visible) scenario.pause();
        redraw();
        break;
    }
  };
}

onmessage = ({ data }: MessageEvent<Command>) => {
  if (data.kind === "width") void start(data.width).catch(fail);
};
