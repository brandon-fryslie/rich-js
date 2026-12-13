/** The node entry a demo script runs, compiled into `dist-demo/`, with or without arguments after it: `main.js` for a demo that also runs in a card (docs/.vitepress/demo-card.ts), `node.js` for one whose Node run takes what a page cannot give it, `index.js` for one that does not run in a card yet. */
const DEMO_ENTRY = /\bnode dist-demo\/examples\/([^/\s]+)\/(index|main|node)\.js\b/;

// [LAW:one-source-of-truth] The README gate and the runnable docs parse
// exactly the same commands, including the entry a checkout really runs.
export function demoCommands(scripts: Readonly<Record<string, string>>) {
  return Object.entries(scripts).flatMap(([script, command]) => {
    const match = DEMO_ENTRY.exec(command);
    return match ? [{ script, name: match[1]!, entry: match[2]! + ".ts" }] : [];
  });
}
