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
  download?: { file: string; art?: "incident" | "agent" | "palette" | "wire"; input: string; use: string };
  keys?: Record<string, string>;
}

// [LAW:one-source-of-truth] The gallery, individual pages and plain text index
// all teach the same task. The filesystem still decides which demos exist.
const descriptions: Record<string, Workflow> = {
  "request-inspector": {
    title: "Find a slow API route", category: "Tools",
    task: "Watch traffic arrive, isolate a latency spike and trace a 5xx error to its source lines.",
    try: "Live sample traffic shifts between services. Drag across a spike or press p to freeze the peak. Press e for errors, ← → to follow requests and Space to catch up.",
    adapt: "Send JSONL to the live inspector with --follow. Keep arrival order and line numbers in stream.ts, then use the same report.ts for interactive, text or HTML reports.",
    guides: ["request-logs", "tables", "group", "app"],
    download: { file: "requests.mjs", art: "incident", input: "--follow requests.jsonl", use: "Follow an append-only request log" },
    keys: { "↑ Previous": "k", "↓ Next": "j", "Toggle 5xx": "e", "Pause / resume": " ", "Peak": "p", "Earlier": "[", "Later": "]", "Next request": "\x1b[C", "All": "a", "Report": "x" },
  },
  "rich-explore": {
    title: "Explore a codebase", category: "Tools",
    task: "Read Markdown, source and JSON beside a directory tree without leaving your terminal.",
    try: "Move with ↑ ↓, press Enter to open a directory and Tab to focus the preview. The browser uses a snapshot of rich-js.",
    adapt: "Pass a directory to the local command. To browse remote files instead, supply the file operations in _capabilities/file-system.ts to run in app.ts.",
    guides: ["tree", "syntax", "markdown", "viewport"],
    download: { file: "explore.mjs", input: ".", use: "Inspect this directory" },
    keys: { "↑ Up": "k", "↓ Down": "j", "Open": "l", "Back": "h", "Switch pane": "\t" },
  },
  "claude-sessions": {
    title: "Replay an agent session", category: "Tools",
    task: "Find a failed command in a Claude Code session. Inspect the next tool call and take a handoff back to your project.",
    try: "Press f in the scrubbed sample to jump to the failed Bash call. Expand it with e. Space replays events, + changes speed and x opens the handoff.",
    adapt: "Run locally to browse ~/.claude/projects. Search with / or S, open a subagent with Enter and return with u. Adapt review.ts to summarize your own recorded tool outcomes.",
    guides: ["terminal-tools", "viewport", "markdown", "syntax", "app"],
    keys: { "Next failure": "f", "Expand": "e", "Replay / pause": " ", "Speed": "+", "Handoff": "x", "↑ Up": "k", "↓ Down": "j", "Read ↑": "[", "Read ↓": "]", "Open": "\r", "Back": "\x1b[D", "Parent": "u", "Switch pane": "\t" },
    download: { file: "sessions.mjs", art: "agent", input: "session.jsonl", use: "Print a handoff for a single Claude transcript" },
  },
  "theme-studio": {
    title: "Design a terminal theme", category: "Motion & color",
    task: "Tune a deployment screen, repair hard-to-read colors and export a palette for rich-js or kitty.",
    try: "Press d to simulate a limited terminal. Use f to fix contrast, u to compare and x to see the export. Paste a hex color to try your own.",
    adapt: "Start with a bundled theme or supply eight base colors in palette.ts. Measure the displayed colors at each depth. On your machine, use w in the export view to save a file.",
    guides: ["terminal-tools", "contrast", "text-on", "adjust"],
    keys: { "Next role": "\x1b[B", "Hue −": "\x1b[D", "Hue +": "\x1b[C", "Lighter": "+", "Darker": "-", "Theme": "t", "Light / dark": "b", "Depth": "d", "Fix contrast": "f", "Compare": "u", "Export": "x", "Back": "\x1b" },
    download: { file: "studio.mjs", art: "palette", input: "gruvbox", use: "Start from another palette" },
  },
  "terminal-debugger": {
    title: "Debug a terminal feature", category: "Terminal",
    task: "Discover why notifications disappear inside tmux. Compare identity evidence, routing and the exact bytes rich-js would send.",
    try: "Start with the simulated tmux reply. Move right to compare direct delivery and passthrough. Switch terminals with t, compare policy with p and toggle hex with h.",
    adapt: "On your machine the first view asks for local terminal identity. Reuse trace.ts to collect decisions from your own CLI. The example directs feature tests into memory.",
    guides: ["terminal-tools", "terminal-features", "control-codes", "app"],
    keys: { "Next request": "\x1b[B", "Next path": "\x1b[C", "Terminal": "t", "Policy": "p", "Before / after": "i", "Hex": "h", "Report": "x" },
    download: { file: "terminal.mjs", art: "wire", input: "> capabilities.txt", use: "Record environment evidence without querying a TTY" },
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
