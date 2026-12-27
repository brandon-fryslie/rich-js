import { Panel, Group, Rule, RichText } from "@promptctl/rich-js";
import type { Renderable } from "@promptctl/rich-js";
import type { SubagentBlock } from "../../data/types.js";
import { styledTimestamp, borderFor, truncate, emoji, highlightSearch } from "./_common.js";
import type { RenderOpts } from "./index.js";

const PREVIEW_LINES = 6;

export function renderSubagent(block: SubagentBlock, opts: RenderOpts): Renderable {
  const items: Renderable[] = [];

  if (block.description) {
    let desc = new RichText(block.description, { end: "" });
    desc = desc.stylize("italic");
    desc = highlightSearch(desc, opts.searchQuery);
    items.push(desc);
  }
  const promptDisplay = opts.isExpanded
    ? block.prompt
    : truncate(block.prompt, PREVIEW_LINES);
  let promptText = new RichText(promptDisplay, { end: "" });
  promptText = highlightSearch(promptText, opts.searchQuery);
  items.push(promptText);

  if (block.hasResult) {
    items.push(new Rule("[dim magenta]result", { style: "dim magenta" }));
    const resultDisplay = opts.isExpanded
      ? block.resultText
      : truncate(block.resultText, PREVIEW_LINES);
    let resultText = new RichText(resultDisplay || "(empty)", { end: "" });
    resultText = highlightSearch(resultText, opts.searchQuery);
    items.push(resultText);
  } else {
    items.push(new Rule("[dim red]no result", { style: "dim red" }));
  }

  const body = new Group(...items);
  let title = new RichText(`${emoji(":robot:")} subagent: ${block.subagentType}  `, { end: "" });
  title = title.append(styledTimestamp(block.timestamp));
  return new Panel(body, {
    title,
    borderStyle: borderFor("magenta", opts.isSelected),
    padding: [0, 1],
  });
}
