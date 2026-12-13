/// <reference lib="dom" />
import { startSession, type Transport } from "./candybar-session.js";
import type { Command, Session } from "./candybar.js";

// [LAW:effects-at-boundaries] cc-candybar's Pages build contains the daemon,
// simulated filesystem and scenario clock. One worker owns their lifetime.
// Pin both the Pages commit and the bytes we execute in the visitor's browser.
const source = "https://cdn.jsdelivr.net/gh/promptctl/cc-candybar@947c76fcb0feb5ce2ac22c4de3c03033980ff9d4/main/transport.js";
const integrity = "sha384-Y2oFy3br28w5u9NAXZvCXLGZk06fCdMFpxiC9Hd0CS2tvi10bLOZdCv3X3RJbUc1";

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

const send = (message: Session) => postMessage(message);

async function start(width: number) {
  let visible = true;
  // [LAW:no-ambient-temporal-coupling] Keep the latest viewport while loading.
  // Playback controls are available only once the first frame arrives.
  onmessage = ({ data }: MessageEvent<Command>) => {
    if (data.kind === "width") width = data.width;
    if (data.kind === "visible") visible = data.visible;
  };
  const transport = await load();
  const command = startSession(transport, width, visible, send);
  onmessage = ({ data }: MessageEvent<Command>) => command(data);
}

onmessage = ({ data }: MessageEvent<Command>) => {
  if (data.kind === "width") {
    void start(data.width).catch(error => send({ kind: "error", reason: String(error) }));
  }
};
