import { readFileSync } from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "../scripts/repo-facts.js";
import { isRunnable, scanFences } from "./.vitepress/example-markers.js";
import { pageSidebarRegions } from "./.vitepress/sidebar.js";
import { EFFECTS } from "../examples/effects-feel/vocabulary.js";

// [LAW:one-source-of-truth] Only list guides the card compiler makes
// editable. Count their runnable examples without bundling any programs.
function load() {
  const guides = pageSidebarRegions.flatMap(group => group.items).flatMap(({ link, text }) => {
    const file = link.slice(1) + ".md";
    const source = readFileSync(path.join(REPO_ROOT, "docs", file), "utf8");
    const count = scanFences(file, source).filter(isRunnable).length;
    return count ? [{ title: text, link, count }] : [];
  });
  return { guides, effects: EFFECTS };
}

export declare const data: ReturnType<typeof load>;
export default { watch: ["./*.md", "./.vitepress/sidebar.ts", "../examples/effects-feel/vocabulary.ts"], load };
