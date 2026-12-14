import { Group, RichText } from "@promptctl/rich-js";
import type { Block } from "./data/types.js";
import type { RawLine } from "./data/loader.js";
import type { AppState } from "./state.js";

export function failed(b: Block) {
  if (b.kind === "tool-call" || b.kind === "subagent") return b.isError;
  return b.kind === "error" && b.source.some(s => s.parsed["isApiErrorMessage"] === true);
}

const number = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : undefined;

// [LAW:one-source-of-truth] One streamed message can supply several text
// blocks and tool calls. Only its last reported usage counts.
export function usage(lines: readonly RawLine[]) {
  const messages = new Map<string | number, { input?: number; output?: number; cache?: number }>();
  for (const { parsed, lineNumber } of lines) {
    const message = parsed["message"];
    if (parsed["type"] !== "assistant" || !message || typeof message !== "object" || !("usage" in message)) continue;
    const u = message.usage;
    if (!u || typeof u !== "object") continue;
    const key = "id" in message && typeof message.id === "string" && message.id ? message.id : lineNumber;
    const last = messages.get(key);
    messages.set(key, {
      input: ("input_tokens" in u ? number(u.input_tokens) : undefined) ?? last?.input,
      output: ("output_tokens" in u ? number(u.output_tokens) : undefined) ?? last?.output,
      cache: ("cache_read_input_tokens" in u ? number(u.cache_read_input_tokens) : undefined) ?? last?.cache,
    });
  }
  const sum = (key: "input" | "output" | "cache") => {
    const counts = [...messages.values()].flatMap(m => m[key] === undefined ? [] : [m[key]]);
    return counts.length ? counts.reduce((n, value) => n + value, 0) : undefined;
  };
  return { input: sum("input"), output: sum("output"), cache: sum("cache") };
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
  const files = new Set<string>();
  const tokens = usage(lines);
  blocks.forEach((b, i) => {
    if (failed(b)) failures.push(i);
    if (b.kind === "tool-call" || b.kind === "subagent") calls.push(i);
    if (b.kind === "tool-call" && b.hasResult && !b.isError && ["Write", "Edit", "MultiEdit"].includes(b.toolName)) files.add(description(b));
  });
  const stats = `${calls.length} calls   ${failures.length} failed   ·   tokens in ${tokens.input ?? "—"}  out ${tokens.output ?? "—"}  cache read ${tokens.cache ?? "—"}`;
  // Handoffs contain pointers and outcomes, never the text of commands,
  // prompts or tool results. Untrusted filenames stay on one literal line.
  const describe = (i: number) => {
    const b = blocks[i]!;
    const result = failed(b) ? "FAILED" : b.kind === "tool-call" || b.kind === "subagent" ? b.hasResult ? "OK" : "no result" : b.kind;
    return clean(`  #${i + 1}   lines ${b.source.map(s => s.lineNumber).join(", ")}   ${description(b)}   ${result}`);
  };
  const summary = [stats, "", "Failures and the next recorded tool call", ...(failures.length ? failures.flatMap(i => {
    const next = calls.find(j => j > i);
    return next === undefined ? [describe(i)] : [describe(i), describe(next)];
  }) : ["  No recorded failures"]), "", "Successful file operations", ...[...files].map(s => clean("  " + s)),
  "", "Last three tool calls", ...calls.slice(-3).map(describe)];
  return { failures, stats, summary };
}

export const stripWidth = (cols: number, count: number) => Math.max(1, Math.min(cols - 4, count));
const ink = { human: "#509af8", assistant: "#a17cef", "tool-call": "#15b39d", subagent: "#e19443", system: "#938fa2", error: "#b0a195", record: "#858796" };
const line = (text: string, style = "") => new RichText(text, { style, noWrap: true, overflow: "ellipsis" });

export function timeline(state: AppState, stats: string, width: number, playing: number, sample: boolean) {
  const { blocks, selectedBlockIndex: index } = state;
  const cells = stripWidth(width, blocks.length);
  const strip = Array.from({ length: cells }, (_, i) => {
    const start = Math.floor(i * blocks.length / cells);
    const chunk = blocks.slice(start, Math.floor((i + 1) * blocks.length / cells));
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
    line("  Space replay   + speed   f next failure   x handoff   Click timeline to seek", "#9776e7"),
  );
}
