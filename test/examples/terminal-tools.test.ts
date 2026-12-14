import { expect, it } from "vitest";
import { profiles } from "../../examples/terminal-debugger/probe.js";
import { escaped, report, trace } from "../../examples/terminal-debugger/trace.js";
import { seed, depths, themes, audit, exportTheme, roles } from "../../examples/theme-studio/palette.js";

it("scores displayed colors and fixes the low roles at each depth, preserving good roles", () => {
  for (const name of themes) {
    const original = seed(name);
    for (const depth of depths) {
      const study = audit(original, depth.value);
      const authored = study.fix();
      const corrected = audit(authored, depth.value);
      expect(corrected.low, `${name} / ${depth.name}`).toEqual([]);
      for (const role of roles) {
        if (!study.low.includes(role)) expect(authored[role]).toBe(original[role]);
      }
    }
  }
});

it("exports authored settings even after simulating a different terminal", () => {
  const base = seed("dracula");
  const display = audit(base, depths[2]!.value).preview;
  expect(display.background.hex).not.toBe(base.background.hex);
  expect(exportTheme(base, "module")).toContain(`primary: parseRgbHex("${base.primary.hex.slice(1)}")`);
  expect(exportTheme(base, "kitty")).toContain(`color1 ${base.error.hex}`);
});

it("captures the real terminal decisions with and without tmux, escaping output in the report", async () => {
  const [tmux, kitty] = await profiles();
  expect(tmux!.after.layers[0]).toMatchObject({ kind: "tmux", evidence: "identified" });
  expect(kitty!.after.capabilities.terminal.name).toBe("kitty");
  const matrix = trace(tmux!.after, "strict");
  const clipboard = matrix.map(m => m.sends.find(s => s.feature === "clipboard")!);
  expect(clipboard[1]!.bytes).toContain("\x1b]52");
  expect(clipboard[2]!.bytes).toBeUndefined();
  expect(clipboard[3]!.wrapped).toBe(true);
  const text = report(tmux!.after, "strict", matrix);
  expect(text).toContain(escaped(clipboard[3]!.bytes!));
  expect(text).not.toContain("\x1b");
});

it("escapes control characters and directional overrides in report fields", () => {
  expect(escaped("\u001b]0;check\u009b\u202e")).toBe("␛]0;check\\u009b\\u202e");
});
