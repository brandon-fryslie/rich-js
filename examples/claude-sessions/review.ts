import { Group, RichText } from "@promptctl/rich-js";
import type { Block } from "./data/types.js";
import { usage } from "./data/usage.js";
import type { RawLine } from "./data/loader.js";
import type { AppState } from "./state.js";

export function failed(b: Block) {
  if (b.kind === "tool-call" || b.kind === "subagent") return b.isError;
  return b.kind === "error" && b.source.some(s => s.parsed["isApiErrorMessage"] === true);
}

const clean = (s: string) => s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "");

function description(b: Block) {
  if (b.kind === "subagent") return clean(b.subagentType);
  if (b.kind !== "tool-call") return b.kind;
  const path = b.input && typeof b.input === "object" && "file_path" in b.input ? b.input.file_path : undefined;
  return clean(typeof path === "string" ? `${b.toolName} · ${path.split(/[\\/]/).pop()}` : b.toolName);
}

export function review(blocks: readonly Block[], lines: readonly RawLine[]) {
  const failures: number[] = [];
  const calls: number[] = [];
  const files: number[] = [];
  const tokens = usage(lines);
  blocks.forEach((b, i) => {
    if (failed(b)) failures.push(i);
    if (b.kind === "tool-call" || b.kind === "subagent") calls.push(i);
    if (b.kind === "tool-call" && b.hasResult && !b.isError && ["Write", "Edit", "MultiEdit"].includes(b.toolName)) files.push(i);
  });
  const apiErrors = failures.filter(i => blocks[i]!.kind === "error").length;
  const stats = `${calls.length} ${calls.length === 1 ? "call" : "calls"}   ${failures.length - apiErrors} failed${apiErrors ? `   API errors ${apiErrors}` : ""}   ·   tokens in ${tokens.input ?? "—"}  out ${tokens.output ?? "—"}  cache read ${tokens.cache ?? "—"}`;
  // Handoffs contain pointers and outcomes, never the text of commands,
  // prompts or tool results. Untrusted filenames stay on one literal line.
  const describe = (i: number) => {
    const b = blocks[i]!;
    const result = failed(b) ? "FAILED" : b.kind === "tool-call" || b.kind === "subagent" ? b.hasResult ? "OK" : "no result" : b.kind;
    return clean(`  #${i + 1}   lines ${b.source.map(s => s.lineNumber).join(", ")}   ${description(b)}   ${result}`);
  };
  // Tool start lines increase in display order. An earlier call can finish
  // later, so look up the next start by result line, independent of block order.
  function nextCall(outcome: number) {
    let lo = 0, hi = calls.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (blocks[calls[mid]!]!.source[0]!.lineNumber <= outcome) lo = mid + 1;
      else hi = mid;
    }
    return calls[lo];
  }
  const summary = [stats, "", "Failures and the next recorded tool call", ...(failures.length ? failures.flatMap(i => {
    // A parallel call may already be running when the failure arrives.
    const outcome = blocks[i]!.source.at(-1)!.lineNumber;
    const next = nextCall(outcome);
    return next === undefined ? [describe(i)] : [describe(i), describe(next)];
  }) : ["  No recorded failures"]), "", "Successful file operations", ...(files.length ? files.map(describe) : ["  None recorded"]),
  "", "Last three tool calls", ...calls.slice(-3).map(describe)];
  return { failures, stats, summary };
}

export const stripWidth = (cols: number, count: number) => Math.max(1, Math.min(cols - 4, count));
const ink = { human: "#509af8", assistant: "#a17cef", "tool-call": "#15b39d", subagent: "#e19443", system: "#938fa2", error: "#b0a195", record: "#858796" };
const line = (text: string, style = "") => new RichText(text, { style, noWrap: true, overflow: "ellipsis" });

// Draw and seek through the same bins, even for transcripts wider than the screen.
export function timelineCell(i: number, count: number, cells: number) {
  return { start: Math.floor(i * count / cells), end: Math.floor((i + 1) * count / cells) };
}

export function timeline(state: AppState, stats: string, width: number, playing: number, sample: boolean) {
  const { blocks, selectedBlockIndex: index } = state;
  const cells = stripWidth(width, blocks.length);
  const strip = Array.from({ length: cells }, (_, i) => {
    const { start, end } = timelineCell(i, blocks.length, cells);
    const chunk = blocks.slice(start, end);
    const at = index >= start && index < start + chunk.length;
    const failure = chunk.some(failed);
    return new RichText(at ? "▼" : failure ? "×" : "▰", { style: at ? "bold white on #6541c9" : failure ? "bold #f05d62" : ink[chunk[0]!.kind] });
  });
  const block = blocks[index]!;
  const time = Date.parse(block.timestamp);
  const when = Number.isFinite(time) ? new Date(time).toISOString().slice(11, 19) + " UTC" : "time unavailable";
  return new Group(
    line(`  ${sample ? "SAMPLE" : "LOCAL"}   ${stats}`, "bold"),
    RichText.assemble(["  ", ...strip]),
    line(`  ${playing ? `PLAY ${playing}×` : "STEP"}  ${index + 1}/${blocks.length}   ${when}   ${failed(block) ? "FAILED  " : ""}${description(block)}`, failed(block) ? "bold #ee6b66" : "bold"),
    line("  Space replay   + speed   f next failure   x handoff   Click to seek   [ ] scroll", "#9776e7"),
  );
}
