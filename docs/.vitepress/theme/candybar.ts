import { cellLen } from "../../../src/core/cells.js";
import { resolveOutputTarget } from "../../../src/core/color.js";
import { segmentsToString } from "../../../src/core/render.js";
import { Segment } from "../../../src/core/segment.js";
import { Style, type AttributeName } from "../../../src/core/style.js";

export type Command = { kind: "play" | "pause" } | { kind: "visible"; visible: boolean } | { kind: "seek"; index: number } | { kind: "width"; width: number };
export interface Step { at: number; turn: number; caption: string }
export interface Run { text: string; fg?: string; bg?: string; attrs?: AttributeName[]; action?: string }
export interface Frame { kind: "frame"; index: number; playing: boolean; steps: Step[]; columns: number; rows: Run[][] }
export type Session = Frame | { kind: "error"; reason: string };

const target = resolveOutputTarget("truecolor", { env: {}, isTTY: true });

// [LAW:one-source-of-truth] Both surfaces and the inspector consume the
// visible runs of a single daemon draw. No parsing ANSI back into HTML.
export function present(run: Run) {
  const { text, fg, bg, attrs = [] } = run;
  const style = new Style({ color: fg, bgcolor: bg, ...Object.fromEntries(attrs.map(a => [a, true])) });
  const reverse = attrs.includes("reverse");
  const css = {
    color: reverse ? bg ?? "#141621" : fg,
    backgroundColor: reverse ? fg : bg,
    fontWeight: attrs.includes("bold") ? "bold" : undefined,
    fontStyle: attrs.includes("italic") ? "italic" : undefined,
  };
  return { ...run, css, cells: cellLen(text), ansi: segmentsToString([new Segment(text, style)], target) };
}

export type Part = ReturnType<typeof present>;

export function explain(parts: Part[]) {
  const first = parts[0]!;
  const action = parts.find(part => part.action)?.action;
  const text = parts.map(part => part.text).join("");
  if (text === "") return first.bg
    ? { name: "Powerline separator", api: "Strip", guide: "strip", why: "The arrow uses its left neighbor’s background as ink and its right neighbor’s as paper. Change either side and the join follows." }
    : { name: "Powerline cap", api: "Strip", guide: "strip", why: "At a row edge the bar meets the terminal background. The opening cap reverses the colors of the closing arrow." };
  if (text.includes("✱")) return { name: "Model", api: "RichText", guide: "text", why: "The star and model name are separate text runs. Each has its own measured width, and both travel with the same colored block." };
  if (text.includes("◴")) return { name: "Cache timer", api: "RichText", guide: "text", why: "The timer combines an icon, the remaining time and a unit. Its alignment depends on the number of terminal cells each occupies." };
  if (text.includes("◔")) return { name: "Context window", api: "RichText", guide: "text", why: "cc-candybar supplies the token count and remaining percentage. RichText keeps the styles attached as the digits change width." };
  if (text.includes("◱") || text.includes("◑")) return { name: "Usage window", api: "ramp", guide: "template-bindings", why: "The template’s ramp function maps usage to theme colors. Try event 25, when the five-hour limit enters the warning range." };
  if (text.includes("⎇")) return { name: "Git status", api: "RichText", guide: "text", why: "Branch name, working tree flags and disclosure marker keep their own colors inside one segment. Try stepping past the edit." };
  if (action) return { name: action === "copyDir" ? "Working directory" : "Interactive region", api: "Style.link", guide: "style", why: `The bar binds this text to “${action}”. A terminal can carry the target in an OSC 8 link. Here you can inspect the region without invoking it.` };
  return { name: "Styled segment", api: "FlexStrip", guide: "strip", why: "The bar fits styled items into rows measured in terminal cells. Narrow the bar to see which items move together." };
}

// This sample uses cc-candybar's Powerline preset. Group adjacent runs
// within each labelled segment, keeping its one-cell joins selectable.
export function regions(rows: Run[][]) {
  // [LAW:domain-language] Identify repeated regions by role and occurrence.
  // Their row and cell offsets can change at every step or resize.
  const counts = new Map<string, number>();
  return rows.flatMap((row, y) => {
    let start = 0;
    const groups: { y: number; start: number; parts: Part[]; width: number; join: boolean }[] = [];
    for (const run of row) {
      const part = present(run);
      const join = run.text === "";
      const previous = groups.at(-1);
      if (join || !previous || previous.join) groups.push({ y, start, parts: [], width: 0, join });
      const group = groups.at(-1)!;
      group.parts.push(part);
      group.width += part.cells;
      start += part.cells;
    }
    return groups.map(group => {
      const info = explain(group.parts);
      const role = group.parts.find(p => p.action)?.action ?? info.name;
      const occurrence = counts.get(role) ?? 0;
      counts.set(role, occurrence + 1);
      return { ...group, ...info, id: `${role}-${occurrence}`, text: group.parts.map(part => part.text).join("") };
    });
  });
}
