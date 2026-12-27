import type { RawLine } from "./loader.js";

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
