/**
 * Contract of a settle a send-log handler makes while it hears a frame: the
 * settle's bytes follow the whole frame on the wire, and the painter's record
 * of the terminal is what the wire left it showing, so the next commit sends
 * exactly what differs from it.
 *
 * [LAW:behavior-not-structure] What is asserted is the bytes the painter
 * writes — the record is read through what a later settle sends, never off
 * the painter's fields.
 */

import { describe, it, expect } from "vitest";
import { ALL_UNDERLINES, type OutputTarget } from "../../src/core/color.js";
import { SurfaceRenderer } from "../../src/core/paint.js";
import { Segment } from "../../src/core/segment.js";
import { declareCapabilities, sendLog, sender, type TerminalFeatures, type TerminalSend } from "../../src/core/terminal-capabilities.js";
import { pointerShape } from "../../src/core/terminal-requests.js";

const screen = { rows: 4, cols: 20 };
const target: OutputTarget = { colorSystem: null, hyperlinks: false, underlines: ALL_UNDERLINES, isTerminal: false, reducedMotion: false, textOrder: "plain" };
const pointer = (shape: string): string => `\x1b]22;${shape}\x1b\\`;
const SYNC_END = "\x1b[?2026l";

/** A painter whose send log hands each send it hears to `hear`, with the painter to settle through. */
function painter(hear: (send: TerminalSend, renderer: SurfaceRenderer) => void): { renderer: SurfaceRenderer; out: () => string } {
  let bytes = "";
  const features = (): TerminalFeatures => ({
    capabilities: declareCapabilities([], "kitty"),
    policy: "strict",
    layers: [],
    onSend: (send) => hear(send, renderer),
  });
  const renderer: SurfaceRenderer = new SurfaceRenderer("inline", sender((written) => (bytes += written), sendLog(features)), features);
  renderer.take();
  return { renderer, out: () => bytes };
}

describe("a settle made while the send log hears a frame", () => {
  // The ticket's repro (rich-control-codes-xh4n.6ch.rgt): the frame declares
  // the text pointer, and the handler hearing it settles the crosshair.
  function settledOnHearing(): { renderer: SurfaceRenderer; out: () => string } {
    let settled = false;
    const painted = painter((send, renderer) => {
      if (settled || send.bytes !== pointer("text")) return;
      settled = true;
      renderer.settle({ pointer: pointerShape("crosshair") });
    });
    painted.renderer.declare({ kind: "pointer", shape: pointerShape("text") });
    painted.renderer.paint(() => [[new Segment("frame")]], screen, target);
    return painted;
  }

  it("writes its bytes after the whole frame's", () => {
    const { out } = settledOnHearing();
    const wire = out();
    expect(wire.indexOf(pointer("text"))).toBeGreaterThan(-1);
    expect(wire.indexOf(pointer("text"))).toBeLessThan(wire.indexOf(pointer("crosshair")));
    expect(wire.lastIndexOf(SYNC_END)).toBeLessThan(wire.indexOf(pointer("crosshair")));
    expect(wire.endsWith(pointer("crosshair"))).toBe(true);
  });

  it("leaves the painter believing the terminal shows what the settle sent", () => {
    const { renderer, out } = settledOnHearing();
    const before = out().length;
    renderer.settle({ pointer: pointerShape("crosshair") });
    expect(out().slice(before)).toBe("");
    renderer.settle({ pointer: pointerShape("text") });
    expect(out().slice(before)).toBe(pointer("text"));
  });
});
