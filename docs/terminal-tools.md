# Use the demos in your own terminal

Each download is a Node.js module. Save it in a project with Node.js 20 or newer. Install the library once in that directory.

```sh
npm install @promptctl/rich-js
```

The browser uses bundled examples. Local inputs stay on your computer. Review reports before sharing them, especially paths and tool names. For live API traffic, see [follow your own requests](./request-logs#follow-your-own-requests).

Press **x** in a running browser demo to open its complete output below the terminal. **Copy text** copies the last export. **Save text** downloads it as `report.txt`. Save a theme module with the `.mjs` extension to import it.

## Recover context from a Claude Code session

[Open the replay](./demos/claude-sessions) and press **f**. The cursor moves to a recorded failure. Expand the block with **e** to check the command and its paired result. Select an Edit block and expand it to inspect the old and new text. Scroll through a long block with **[** and **]**. Use **/** to search the session, **S** to search across sessions and **Enter** on a subagent to open its conversation when available. **u** returns to the caller.

**Space** plays or pauses the timeline. **+** cycles through one, two and four blocks per second. Nothing executes during replay. The header sums recorded input, output and cache-read tokens by message ID. Missing counts appear as dashes. Usage covers the open transcript, and separately stored child sessions have their own totals.

Download [sessions.mjs](/code/sessions.mjs). Run it with no arguments to browse `~/.claude/projects`. **x** opens a handoff and **w** saves it locally. A file argument prints the handoff directly.

```sh
node sessions.mjs
node sessions.mjs session.jsonl > handoff.txt
```

For a custom summary, follow [parser.ts](/code/examples/claude-sessions/data/parser.ts.txt) from tool ID to result, then [review.ts](/code/examples/claude-sessions/review.ts.txt) from failure to next recorded call. The handoff lists source lines, operations and outcomes. Inspect the session itself for command text and output.

## Make a deployment view readable over SSH

[Open the theme studio](./demos/theme-studio). Press **d** twice to preview ANSI 16. Check the deployment panel and find the roles that fall below 4.5 to 1 against the background. Press **f** to adjust them and **u** to compare. The scores use rich-js’s reference palette for the selected depth. Your terminal’s configured ANSI colors can differ.

Use **↑ ↓** to pick a role, **← →** to shift hue, **+ −** for lightness and **[ ]** for saturation. Type **#** followed by six hex digits and Enter, or paste a hex color. **t** loads the next palette, **b** switches between light and dark Atom One presets and **r** restores the current preset. Loading a preset replaces edits.

Download [studio.mjs](/code/studio.mjs). Press **x** to see the module, **x** again for [kitty color settings](https://sw.kovidgoyal.net/kitty/conf/#color-scheme), and **w** to write a new timestamped file locally. A redirect exports the starting palette directly.

```sh
node studio.mjs gruvbox
node studio.mjs dracula > theme.mjs
node --input-type=module -e 'import theme from "./theme.mjs"; console.log(theme.get("primary").hex)'
```

[palette.ts](/code/examples/theme-studio/palette.ts.txt) builds the module from eight authored base colors. Change the preview depth without rounding the saved colors. **Fix contrast** changes the authored values, so check the result at all three depths before shipping. The kitty file includes the background, foreground, cursor and slots 0 through 7.

## Trace a missing terminal notification

[Open the debugger](./demos/terminal-debugger). Use **← →** to compare paths for the same request. With unknown tmux passthrough, a request may be skipped. Compare direct delivery with the wrapped bytes for declared passthrough. Use **h** for hex, **i** to compare evidence before and after identification, **p** to change policy and **t** to inspect another sample.

Download [terminal.mjs](/code/terminal.mjs). In a terminal the local profile asks for identity. **x** prints the current decisions. Redirecting output skips the probe and uses environment evidence only.

```sh
node terminal.mjs
node terminal.mjs > capabilities.txt
```

[probe.ts](/code/examples/terminal-debugger/probe.ts.txt) models replies for the sample profiles. [trace.ts](/code/examples/terminal-debugger/trace.ts.txt) passes each path to a rich-js Console and captures its `onSend` decisions in memory. The six test operations never reach the terminal. Each path runs a separate notification request, so generated IDs can differ. A decision to send cannot confirm delivery. Check the receiving application’s preferences and, inside tmux, inspect `tmux show -gv allow-passthrough`.

For your own CLI, start with [terminal features](./terminal-features) and choose a text alternative when a feature is unavailable.
