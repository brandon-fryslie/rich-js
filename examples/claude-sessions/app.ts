/**
 * Main loop for claude-sessions: key → action → reducer → render, in an `App`
 * on the alternate screen. Search-typing mode reads keys through its own
 * keymap, which passes every key but the lifecycle ones to the query.
 *
 * [LAW:effects-at-boundaries] `run` is parameterised on both a
 * `TerminalHost` (where I/O goes) and a `FileSystem` (where session data
 * comes from). The demo body never branches on environment; the two
 * capabilities are the values that differ between `main.ts` and `node.ts`.
 */

import { Group, RichText, frameRate } from "@promptctl/rich-js";
import { review, stripWidth, timelineCell, timeline } from "./review.js";
import { App, keyName, type KeyEvent, type TerminalHost } from "@promptctl/rich-js/host";
import type { FileSystem } from "../_capabilities/file-system.js";
import {
  initialState,
  openSelectedSession,
  moveSidebar,
  descendSidebar,
  ascendSidebar,
  moveViewer,
  toggleSidebar,
  toggleFocus,
  toggleViewMode,
  toggleExpand,
  toggleHidden,
  jumpToParent,
  drillIntoSelected,
  popSession,
  searchEnter,
  globalSearchEnter,
  searchType,
  searchBackspace,
  searchSubmit,
  searchNext,
  searchExit,
  openSelectedGlobalHit,
  selectedBlock,
  type AppState,
} from "./state.js";
import { lookup, lookupTyping, type Action } from "./keymap.js";
import { buildShell, sessionsView } from "./views/shell.js";

function isTyping(state: AppState): boolean {
  return state.search.mode === "typing-local" || state.search.mode === "typing-global";
}

/** `open` is polymorphic by focus/context:
 *   - sidebar: descend into project/session tree
 *   - viewer + global-results: open the selected hit's session
 *   - viewer + selected block is subagent: drill into subagent file
 *   - viewer otherwise: no-op */
function handleOpen(state: AppState): AppState {
  if (state.focus === "sidebar") return descendSidebar(state);
  if (state.search.mode === "results-global") return openSelectedGlobalHit(state);
  const block = selectedBlock(state);
  if (block?.kind === "subagent") return drillIntoSelected(state);
  return state;
}

function reduce(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "move":
      // In global-results view, move scrolls the hit list (not the block list)
      if (state.search.mode === "results-global") {
        return searchNext(state, action.delta);
      }
      return state.focus === "sidebar"
        ? moveSidebar(state, action.delta)
        : moveViewer(state, action.delta);
    case "first":
      return state.focus === "sidebar" ? state : moveViewer(state, -Infinity);
    case "last":
      return state.focus === "sidebar" ? state : moveViewer(state, Infinity);
    case "open":
      return handleOpen(state);
    case "back":
      return state.focus === "sidebar" ? ascendSidebar(state) : state;
    case "toggle-sidebar":
      return toggleSidebar(state);
    case "toggle-focus":
      return toggleFocus(state);
    case "toggle-view-mode":
      return state.focus === "viewer" ? toggleViewMode(state) : state;
    case "toggle-expand":
      return state.focus === "viewer" ? toggleExpand(state) : state;
    case "toggle-hidden":
      return state.focus === "viewer" ? toggleHidden(state) : state;
    case "jump-parent":
      return state.focus === "viewer" ? jumpToParent(state) : state;
    case "pop-session":
      return state.focus === "viewer" ? popSession(state) : state;
    case "search-enter":
      return state.focus === "viewer" ? searchEnter(state) : state;
    case "global-search-enter":
      return globalSearchEnter(state);
    case "search-next":
      return searchNext(state, 1);
    case "search-prev":
      return searchNext(state, -1);
    case "search-exit":
      if (state.search.mode !== "off") return searchExit(state);
      return { ...state, statusMessage: "(press q to quit)" };
    case "search-key":
      return reduceSearchTyping(state, action.press);
    case "suspend":
    case "quit":
    case "none":
      return state;
  }
}

function reduceSearchTyping(state: AppState, press: KeyEvent): AppState {
  switch (keyName(press)) {
    case "enter":
      return searchSubmit(state);
    case "escape":
      return searchExit(state);
    case "backspace":
      return searchBackspace(state);
  }
  // A key that types a character types it into the query; any other is ignored.
  return press.ctrl || press.meta || press.character === "" ? state : searchType(state, press.character);
}

/** The viewer, running: `done` settles as `App.run` does. */
export interface Running {
  readonly done: Promise<void>;
  stop(): void;
}

export function run(host: TerminalHost, fs: FileSystem, options: { sample?: boolean; publish?: (text: string) => void; save?: (text: string) => string } = {}): Running {
  if (!host.isTTY) {
    throw new Error("claude-sessions requires an interactive TTY");
  }

  let state = initialState(fs);
  // Open the scrubbed example on the web. Local readers choose their own session.
  if (options.sample) state = openSelectedSession(state);
  const view = sessionsView();
  let playback: (() => void) | undefined;
  let speed = 1;
  let handoff: number | undefined;
  let saved = "";
  let blocks = state.blocks;
  let analysis = review(blocks, state.rawLines);
  const inSession = () => state.blocks.length > 0 && state.search.mode !== "results-global";
  const draw = () => {
    const { cols, rows } = host.size();
    if (handoff !== undefined) {
      return new Group(new RichText(" SESSION HANDOFF ", { style: "bold white on #6541c9" }),
        new RichText(saved || ` ↑↓ scroll   x return${options.save ? "   w save report" : ""}`),
        ...analysis.summary.slice(handoff, handoff + Math.max(1, rows - 2)).map(s => new RichText(s, { noWrap: true, overflow: "ellipsis" })));
    }
    return buildShell(state, view, inSession() && rows >= 16 ?
      timeline(state, analysis.stats, cols, playback ? speed : 0, !!options.sample) : undefined);
  };
  const app = new App({ host, surface: "alternate", autoRefresh: false, view: draw });

  function update(next: AppState) {
    state = next;
    if (state.blocks !== blocks) {
      blocks = state.blocks;
      analysis = review(blocks, state.rawLines);
    }
    app.refresh();
  }
  function pause() {
    playback?.();
    playback = undefined;
  }
  // Replay advances through recorded blocks only. No command is re-executed.
  function play() {
    if (state.selectedBlockIndex === blocks.length - 1) update(moveViewer(state, -Infinity));
    playback = app.clock.every(frameRate(speed), () => {
      update(moveViewer(state, 1));
      if (state.selectedBlockIndex === blocks.length - 1) pause();
    });
    app.refresh();
  }

  app.onMouse(event => {
    const { cols, rows } = host.size();
    if (event.type !== "mouse_down" || event.y !== 2 || rows < 16 || !inSession() || handoff !== undefined || isTyping(state)) return;
    const cells = stripWidth(cols, blocks.length);
    const x = event.x - 2;
    if (x < 0 || x >= cells) return;
    pause();
    const { start, end } = timelineCell(x, blocks.length, cells);
    const index = analysis.failures.find(i => i >= start && i < end) ?? start;
    update({ ...searchExit(state), focus: "viewer", selectedBlockIndex: index });
  });
  app.onKey(press => {
    const key = keyName(press);
    const action = (isTyping(state) ? lookupTyping : lookup)(press);
    const playing = !!playback;
    pause();
    if (playing) app.refresh();
    if (action.type === "suspend") return void app.suspend();
    if (handoff !== undefined) {
      if (key === "q") return app.stop();
      if (key === "x" || key === "escape") handoff = undefined;
      else if (key === "w" && options.save) {
        try { saved = ` Saved ${options.save(analysis.summary.join("\n") + "\n")}    x return`; }
        catch (error) { saved = String(error); }
      } else if (["down", "j", "up", "k"].includes(key)) {
        handoff = Math.max(0, Math.min(analysis.summary.length - 1, handoff + (key === "down" || key === "j" ? 1 : -1)));
      }
      return app.refresh();
    }
    if (state.focus === "viewer" && !isTyping(state) && inSession()) {
      if (key === "[" || key === "]") {
        view.viewer.of(state.loadedSessionPath!).scrollBy(key === "]" ? 4 : -4);
        return app.refresh();
      }
      if (key === "space" || key === "+") {
        if (key === "+") speed = speed === 4 ? 1 : speed * 2;
        if (!playing || key === "+") play();
        return;
      }
      if (key === "f") {
        const index = analysis.failures.find(i => i > state.selectedBlockIndex) ?? analysis.failures[0];
        if (index === undefined) return update({ ...state, statusMessage: "No failures recorded" });
        const failure = blocks[index]!;
        const event = failure.kind === "error" ? "API error" : "Failed result";
        return update({ ...searchExit(state), selectedBlockIndex: index,
          statusMessage: `${event} at line ${failure.source.at(-1)!.lineNumber}` });
      }
      if (key === "x") {
        saved = "";
        handoff = 0;
        options.publish?.(analysis.summary.join("\n") + "\n");
        return app.refresh();
      }
    }
    if (action.type === "quit") return app.stop();
    const next = reduce(state, action);
    if (next !== state) update(next);
  });

  // A paste types into the query, on one line, as typing it would.
  app.onPaste((text) => {
    const next = searchType(state, text.replace(/\r?\n$/, "").replace(/[\x00-\x1f\x7f-\x9f]+/g, " "));
    if (next === state) return;
    state = next;
    app.refresh();
  });

  return { done: app.run().finally(pause), stop: () => app.stop() };
}
