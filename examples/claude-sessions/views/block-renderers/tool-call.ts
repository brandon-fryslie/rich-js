import { Panel, RichText, Group, Rule, Syntax } from "@promptctl/rich-js";
import type { Renderable } from "@promptctl/rich-js";
import type { ToolCallBlock } from "../../data/types.js";
import { styledTimestamp, borderFor, truncate, emoji, highlightSearch } from "./_common.js";
import type { RenderOpts } from "./index.js";

const RESULT_PREVIEW_LINES = 12;
const INPUT_PREVIEW_LINES = 8;

function summarizeInput(toolName: string, input: unknown): string {
  if (input === null || input === undefined) return "";
  if (typeof input !== "object") return String(input);
  const obj = input as Record<string, unknown>;

  switch (toolName) {
    case "Bash":
      return `$ ${String(obj["command"] ?? "")}`;
    case "Read":
      return `${emoji(":book:")} ${String(obj["file_path"] ?? "")}`;
    case "Write":
      return `${emoji(":memo:")} ${String(obj["file_path"] ?? "")}`;
    case "Edit":
      return `${emoji(":memo:")} ${String(obj["file_path"] ?? "")}`;
    case "Glob":
      return `${emoji(":magnifying_glass:")} ${String(obj["pattern"] ?? "")}`;
    case "Grep":
      return `${emoji(":magnifying_glass:")} ${String(obj["pattern"] ?? "")}` +
        (obj["path"] ? `  in ${String(obj["path"])}` : "");
    case "WebFetch":
      return `${emoji(":globe:")} ${String(obj["url"] ?? "")}`;
    case "WebSearch":
      return `${emoji(":magnifying_glass:")} ${String(obj["query"] ?? "")}`;
    default:
      return JSON.stringify(input, null, 2);
  }
}

export function renderToolCall(block: ToolCallBlock, opts: RenderOpts): Renderable {
  const baseColor = block.isError ? "red" : "yellow";

  const inputSummary = summarizeInput(block.toolName, block.input);
  const inputDisplay = opts.isExpanded
    ? inputSummary
    : truncate(inputSummary, INPUT_PREVIEW_LINES);

  let inputRenderable: Renderable;
  if (block.toolName === "Bash") {
    inputRenderable = new Syntax(inputDisplay, "bash");
  } else {
    let rt = new RichText(inputDisplay, { end: "" });
    rt = highlightSearch(rt, opts.searchQuery);
    inputRenderable = rt;
  }

  const items: Renderable[] = [inputRenderable];
  if (opts.isExpanded && block.input && typeof block.input === "object") {
    const input = block.input;
    if (block.toolName === "Edit" && "old_string" in input && "new_string" in input) {
      for (const [prefix, change, style] of [["−", input.old_string, "red"], ["+", input.new_string, "green"]] as const) {
        if (typeof change === "string") items.push(highlightSearch(new RichText(change.split("\n").map(s => `${prefix} ${s}`).join("\n"), { style }), opts.searchQuery));
      }
    } else if (block.toolName === "Write" && "content" in input && typeof input.content === "string") {
      items.push(highlightSearch(new RichText(input.content), opts.searchQuery));
    }
  }
  if (block.hasResult) {
    items.push(new Rule("[dim]result", { style: "dim" }));
    const resultDisplay = opts.isExpanded
      ? block.result
      : truncate(block.result, RESULT_PREVIEW_LINES);
    let resultText = new RichText(resultDisplay || "(empty)", { end: "" });
    if (block.isError) resultText = resultText.stylize("red");
    resultText = highlightSearch(resultText, opts.searchQuery);
    items.push(resultText);
  } else {
    items.push(new Rule("[dim red]no result", { style: "dim red" }));
  }

  const body = new Group(...items);

  const errorTag = block.isError ? `  ${emoji(":warning:")} ERROR` : "";
  let title = new RichText(`${emoji(":gear:")} ${block.toolName}  `, { end: "" });
  title = title.append(styledTimestamp(block.timestamp));
  title = title.append(errorTag);
  return new Panel(body, {
    title,
    borderStyle: borderFor(baseColor, opts.isSelected),
    padding: [0, 1],
  });
}
