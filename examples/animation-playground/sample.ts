/** Sample a nested animation offscreen at its actual frame boundaries. */
import { drawView, FrameSequence, Panel, RichText, Timeline } from "@promptctl/rich-js";

const host = {};
const timeline = Timeline.play(0);
const view = new Panel(new FrameSequence([
  { text: new RichText("waiting"), seconds: 0.8 },
  { text: new RichText("working"), seconds: 0.2 },
]));
let now = 0;
for (let i = 0; i < 3; i++) {
  const frame = drawView(view, { now, timeline }, host, { maxWidth: 18 });
  const rows = frame.lines.map((row) => row.map((segment) => segment.text).join(""));
  console.log(`t = ${now}s\n${rows.join("\n")}`);
  now = frame.validUntil;
}
