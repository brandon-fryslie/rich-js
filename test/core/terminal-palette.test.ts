/**
 * Contract of the palette rows: kitty's color stack pushed with the colors a
 * program draws in, and popped — their exact bytes, who is sent them, and
 * that no layer carries them.
 *
 * [LAW:behavior-not-structure] Asserted on what `pick` decides for each.
 */

import { describe, expect, it } from "vitest";

import { ColorRgba, ColorTable, TerminalColors } from "../../src/core/color.js";
import { declareCapabilities, pick, type Layer, type TerminalFeatures } from "../../src/core/terminal-capabilities.js";
import { PALETTE, PALETTE_POP } from "../../src/core/terminal-requests.js";

const ESC = "\x1b";
const ST = `${ESC}\\`;

type Deciding = Pick<TerminalFeatures, "capabilities" | "policy" | "layers">;

// Slot i is (i, 2i, 3i), so each slot's bytes say which slot they set.
const slots = new ColorTable(Array.from({ length: 16 }, (_, i) => new ColorRgba(i, 2 * i, 3 * i)));
const colors = new TerminalColors(new ColorRgba(0x10, 0x20, 0x30), new ColorRgba(0xe0, 0xd0, 0xc0), slots);

const hex = (n: number): string => n.toString(16).padStart(2, "0");
const PUSH = `${ESC}]30001${ST}${Array.from({ length: 16 }, (_, i) => `${ESC}]4;${i};#${hex(i)}${hex(2 * i)}${hex(3 * i)}${ST}`).join("")}${ESC}]10;#e0d0c0${ST}${ESC}]11;#102030${ST}`;
const POP = `${ESC}]30101${ST}`;

const kitty = (layers: readonly Layer[] = []): Deciding => ({ capabilities: declareCapabilities([], "kitty"), policy: "strict", layers });
const inferredKitty = (policy: Deciding["policy"]): Deciding => ({
  capabilities: { terminal: { name: "kitty", evidence: "inferred", source: "TERM=xterm-kitty" }, declared: new Set() },
  policy,
  layers: [],
});

describe("the palette rows", () => {
  it("push kitty's color stack, then set the sixteen slots, the foreground and the background", () => {
    expect(pick(PALETTE, colors, kitty()).bytes).toBe(PUSH);
    expect(pick(PALETTE_POP, undefined, kitty()).bytes).toBe(POP);
  });

  it.each(["strict", "bestGuess"] as const)("refuse the push to a kitty the environment alone names, under %s: a terminal without the stack would keep the colors", (policy) => {
    const push = pick(PALETTE, colors, inferredKitty(policy));
    expect(push.bytes).toBeUndefined();
    expect(push.reason).toContain("kept where unsupported");
  });

  it("refuse both to a terminal that is not kitty", () => {
    const iterm2: Deciding = { capabilities: declareCapabilities([], "iterm2"), policy: "strict", layers: [] };
    expect(pick(PALETTE, colors, iterm2).bytes).toBeUndefined();
    expect(pick(PALETTE_POP, undefined, iterm2).bytes).toBeUndefined();
  });

  it.each<Layer["kind"]>(["tmux", "screen", "zellij", "editor"])("cross no %s, passthrough declared or not", (kind) => {
    const layer = { kind, evidence: "declared", passthrough: "declared" } as Layer;
    const push = pick(PALETTE, colors, kitty([layer]));
    const pop = pick(PALETTE_POP, undefined, kitty([layer]));
    expect([push.bytes, pop.bytes]).toEqual([undefined, undefined]);
    expect(push.reason).toContain(kind);
  });
});
