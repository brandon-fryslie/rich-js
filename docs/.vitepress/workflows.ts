import { PACKAGE_MANIFEST } from "../../scripts/repo-facts.ts";
import { demoCommands } from "../../scripts/demo-commands.ts";
import { demoNames } from "./demo-entry.ts";

interface Workflow {
  title: string;
  category: "Tools" | "Interfaces" | "Motion & color" | "Terminal";
  task: string;
  try: string;
  adapt: string;
  guides: string[];
  download?: { file: string; art: "incident" | "tree"; input: string };
  keys?: Record<string, string>;
}

// [LAW:one-source-of-truth] The gallery, individual pages and plain text index
// all teach the same task. The filesystem still decides which demos exist.
const descriptions: Record<string, Workflow> = {
  "request-inspector": {
    title: "Find a slow API route", category: "Tools",
    task: "Rank routes by latency, isolate server errors and trace a spike to a line in your request log.",
    try: "The sample has two bursts on /checkout. Press e to see the 5xx lines, then ↓ to compare /search. Press q to quit.",
    adapt: "Start with record parsing in log.ts. Feed your JSONL file to the local command or redirect its output to save a report. The table and chart share one analysis.",
    guides: ["request-logs", "tables", "group", "app"],
    download: { file: "requests.mjs", art: "incident", input: "requests.jsonl" },
    keys: { "↑ Previous": "k", "↓ Next": "j", "Toggle 5xx": "e" },
  },
  "rich-explore": {
    title: "Explore a codebase", category: "Tools",
    task: "Read Markdown, source and JSON beside a directory tree without leaving your terminal.",
    try: "Move with ↑ ↓, press Enter to open a directory and Tab to focus the preview. The browser uses a snapshot of rich-js.",
    adapt: "Pass a directory to the local command. To browse remote files instead, supply the file operations in _capabilities/file-system.ts to run in app.ts.",
    guides: ["tree", "syntax", "markdown", "viewport"],
    download: { file: "explore.mjs", art: "tree", input: "." },
    keys: { "↑ Up": "k", "↓ Down": "j", "Open": "l", "Back": "h", "Switch pane": "\t" },
  },
  "claude-sessions": {
    keys: { "↑ Up": "\x1b[A", "↓ Down": "\x1b[B", "Open": "\r", "Back": "\x1b[D" },
    title: "Search coding sessions", category: "Tools",
    task: "Recover a decision buried in a Claude Code conversation and follow a tool call into its details.",
    try: "Open a sample session with Enter. Press / to search inside it or S to search across sessions.",
    adapt: "The local viewer reads ~/.claude/projects. Follow the search keys from keymap.ts to app.ts to reuse the navigation with a different transcript format.",
    guides: ["viewport", "markdown", "syntax", "app"],
  },
  "rich-dash": {
    title: "Watch a build runner", category: "Tools",
    task: "Track machine load, build progress and project notes together while a job runs.",
    try: "Watch the sample vitals and job change independently. Press q to leave the dashboard.",
    adapt: "The local demo reads real system metrics and a README. Replace the simulated job in widgets/job.ts with your runner’s progress events.",
    guides: ["layout", "progress", "markdown", "app"],
  },
  "rich-template-bindings": {
    title: "Design a status line", category: "Interfaces",
    task: "Edit a colored status template and see it update everywhere the application uses it.",
    try: "Type in the first field and watch the output and panel. PageDown takes you to themes, ramps and motion.",
    adapt: "In app.ts, follow buildRowSegments from template and scope to renderTemplate. Supply your own scope and forward the host render options.",
    guides: ["template-bindings", "frames", "widgets"],
  },
  "rich-config": {
    title: "Build a settings panel", category: "Interfaces",
    task: "Let someone try palette changes in a live preview before choosing a theme.",
    try: "Tab between the controls and change a slider with the arrow keys.",
    adapt: "Follow the controls in app.ts into the preview. Bind them to your settings and save on an explicit action.",
    guides: ["widgets", "adjust", "contrast"],
  },
  "rich-viewport": {
    title: "Navigate a long list", category: "Interfaces",
    task: "Keep a selection visible while the reader scrolls through more items than fit on screen.",
    try: "Move down past the last visible row, then scroll back with the wheel.",
    adapt: "Keep the Viewport in main.ts across renders. Replace the generated list with results from your own query.",
    guides: ["viewport", "widgets", "group"],
  },
  "dropdown-demo": {
    title: "Pick a changing option", category: "Interfaces",
    task: "Search a list of choices and handle options that change while the menu is open.",
    try: "Tab to the searchable menu, open it and type to filter the choices.",
    adapt: "Follow the Dropdown options in app.ts and use the same pattern with project names or deployment targets.",
    guides: ["widgets", "app"],
  },
  "animation-playground": {
    title: "Tune motion for a terminal", category: "Motion & color",
    task: "Compare playback speeds, limited color and reduced motion across a gallery of animations.",
    try: "Pause, scrub and reverse the gallery. Compare the same moment at different color depths.",
    adapt: "Use the shared timeline in playground.ts for playback and take an animation from kinds/ into a panel.",
    guides: ["animation", "easing", "effects-playground"],
  },
  "themes-and-color-studio": {
    title: "Check a theme for contrast", category: "Motion & color",
    task: "See which labels stay legible when palettes and backgrounds change.",
    try: "Inspect the color pairs and edit the inputs in the contrast example.",
    adapt: "Follow contrast.ts and text-on.ts to choose readable text for your own theme.",
    guides: ["contrast", "text-on", "adjust"],
  },
  "rich-strip": {
    title: "Lay out a prompt", category: "Terminal",
    task: "Compare ways to separate the path, branch and status in a compact prompt.",
    try: "Edit the segment labels in app.ts and compare the separators.",
    adapt: "Replace the sample segments with your current directory and branch. Choose separators your users’ fonts support.",
    guides: ["strip", "style"],
  },
  "rich-markup-plugins": {
    title: "Format build messages", category: "Terminal",
    task: "Give repeated status badges and links consistent styling across a CLI.",
    try: "Change a badge style in main.ts and inspect the rendered messages.",
    adapt: "Register your own tags on a local MarkupRegistry. Keep untrusted values in literal RichText.",
    guides: ["markup-tags", "markup", "text"],
  },
  "terminal-host": {
    title: "Diagnose keyboard input", category: "Terminal",
    task: "Find out how a terminal reports a key before binding it in an application.",
    try: "Focus the terminal and press an arrow key. Compare it with a printable character.",
    adapt: "Run the same inspector locally to compare your terminal with the browser. Use those names in an App keymap.",
    guides: ["app", "terminal-features", "control-codes"],
  },
};

export function workflows() {
  const scripts = demoCommands(PACKAGE_MANIFEST.scripts ?? {});
  const node = PACKAGE_MANIFEST.engines?.["node"];
  const checkoutNode = PACKAGE_MANIFEST.devEngines?.runtime.version;
  if (!node || !checkoutNode) throw new Error("Demo instructions need Node ranges for consumers and contributors");
  return demoNames().map(name => {
    const description = descriptions[name];
    const script = scripts.find(item => item.name === name);
    if (!description || !script) throw new Error(`${name} needs a workflow description and a demo command`);
    return { name, node, checkoutNode, entry: script.entry, command: `npm run ${script.script}`, ...description };
  }).sort((a, b) => Number(!!b.download) - Number(!!a.download) || a.title.localeCompare(b.title));
}

export type Demo = ReturnType<typeof workflows>[number];
