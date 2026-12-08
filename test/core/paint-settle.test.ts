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

interface Painted {
  renderer: SurfaceRenderer;
  out: () => string;
  /** The bytes of each send the log heard, in the order heard. */
  heard: () => readonly (string | undefined)[];
}

/**
 * A painter that has taken the terminal, whose send log hands each send it
 * hears to `hear` with the painter to settle through, and whose host's write
 * is `write` — a plain sink unless a test makes it call back.
 */
function painter(hear: (send: TerminalSend, renderer: SurfaceRenderer) => void, write: (bytes: string, renderer: SurfaceRenderer) => void = () => {}): Painted {
  let bytes = "";
  const heard: (string | undefined)[] = [];
  const features = (): TerminalFeatures => ({
    capabilities: declareCapabilities([], "kitty"),
    policy: "strict",
    layers: [],
    onSend: (send) => {
      heard.push(send.bytes);
      hear(send, renderer);
    },
  });
  const out = sender((written) => {
    bytes += written;
    write(written, renderer);
  }, sendLog(features));
  const renderer: SurfaceRenderer = new SurfaceRenderer("inline", out, features);
  renderer.take();
  return { renderer, out: () => bytes, heard: () => heard };
}

describe("a settle made while the send log hears a frame", () => {
  // The ticket's repro (rich-control-codes-xh4n.6ch.rgt): the frame declares
  // the text pointer, and the handler hearing it settles the crosshair.
  function settledOnHearing(): Painted {
    // Once only: a later settle back to "text" is heard as pointer("text") too,
    // and must not settle the crosshair again.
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
    expect(out().endsWith(SYNC_END + pointer("text") + pointer("crosshair"))).toBe(true);
  });

  it("is heard by the log after the frame's decision", () => {
    const { heard } = settledOnHearing();
    const pointers = heard().filter((bytes) => bytes?.startsWith("\x1b]22;"));
    expect(pointers).toEqual([pointer("text"), pointer("crosshair")]);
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

describe("a painter's write between frames", () => {
  it("is refused after the hand-back, and writes nothing", () => {
    const { renderer, out } = painter(() => {});
    renderer.handBack();
    const before = out().length;
    expect(() => renderer.settle({ pointer: pointerShape("crosshair") })).toThrow(/does not hold the terminal/);
    expect(() => renderer.resend()).toThrow(/does not hold the terminal/);
    expect(out().slice(before)).toBe("");
  });

  it("is refused when the host's write calls back into it, and the frame's record stands", () => {
    let calledBack = false;
    const { renderer, out } = painter(
      () => {},
      (bytes, painter) => {
        if (calledBack || !bytes.includes(SYNC_END)) return;
        calledBack = true;
        painter.settle({ pointer: pointerShape("crosshair") });
      },
    );
    renderer.declare({ kind: "pointer", shape: pointerShape("text") });
    expect(() => renderer.paint(() => [[new Segment("frame")]], screen, target)).toThrow();
    expect(out()).not.toContain(pointer("crosshair"));
    // The frame's write is complete whatever its host threw: a settle of the
    // pointer the frame declared sends nothing.
    const before = out().length;
    renderer.settle({ pointer: pointerShape("text") });
    expect(out().slice(before)).toBe("");
  });
});
