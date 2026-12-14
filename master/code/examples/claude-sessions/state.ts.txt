/**
 * Immutable AppState for the claude-sessions browser.
 *
 * Reducers produce new states; views are pure functions of state.
 *
 * [LAW:effects-at-boundaries] The `FileSystem` capability is part of
 * AppState — it is an injected dependency, fixed at construction time, and
 * the reducers that touch I/O read it from state rather than from ambient
 * `node:fs` imports. Spreading `...state` carries it forward unchanged.
 *
 * Extension points:
 * - SearchMode: add more variants for alternate search scopes
 * - Mode: add a top-level mode for filter expressions / REPL
 */

import { moveSelection } from "@promptctl/rich-js";
import type { FileSystem } from "../_capabilities/file-system.js";
import type { Block, ProjectMeta, SessionMeta } from "./data/types.js";
import { scanProjects } from "./data/scanner.js";
import { loadSession, type RawLine } from "./data/loader.js";
import { parseBlocks } from "./data/parser.js";
import { localSearch } from "./data/search.js";
import { searchGlobal, type GlobalHit } from "./data/global-search.js";

export type Focus = "sidebar" | "viewer";
export type ViewMode = "pretty" | "raw";

/** Search modes form a state machine:
 *    off
 *     └── (/) → typing-local  → (enter)  → results-local
 *     └── (S) → typing-global → (enter)  → results-global
 *    (esc from any non-off → off)
 */
export type SearchMode =
  | "off"
  | "typing-local"
  | "results-local"
  | "typing-global"
  | "results-global";

export interface SearchState {
  readonly mode: SearchMode;
  readonly query: string;
  readonly matches: ReadonlyArray<number>;   // block indices (local)
  readonly cursor: number;                   // cursor into matches (local)
  readonly globalHits: ReadonlyArray<GlobalHit>;
  readonly globalCursor: number;
}

const EMPTY_SEARCH: SearchState = {
  mode: "off",
  query: "",
  matches: [],
  cursor: 0,
  globalHits: [],
  globalCursor: 0,
};

export interface StackFrame {
  readonly path: string;
  readonly selectedBlockIndex: number;
  readonly showHidden: boolean;
  readonly viewMode: ViewMode;
  readonly expanded: ReadonlySet<number>;
}

export interface AppState {
  // Injected capability — read by reducers that touch I/O.
  readonly fs: FileSystem;

  // Sidebar
  readonly projects: ReadonlyArray<ProjectMeta>;
  readonly selectedProjectIndex: number;
  readonly selectedSessionIndex: number;
  readonly sidebarVisible: boolean;
  readonly sidebarLevel: "project" | "session";

  // Viewer — current session
  readonly loadedSessionPath: string | null;
  readonly rawLines: ReadonlyArray<RawLine>;
  readonly blocks: ReadonlyArray<Block>;
  readonly selectedBlockIndex: number;
  readonly viewMode: ViewMode;
  readonly expanded: ReadonlySet<number>;
  readonly showHidden: boolean;

  // Drill-down stack (parent session frames to pop back to)
  readonly sessionStack: ReadonlyArray<StackFrame>;

  // Focus
  readonly focus: Focus;

  // Search
  readonly search: SearchState;

  // Status
  readonly statusMessage: string | null;
  readonly errorMessage: string | null;
}

export function initialState(fs: FileSystem): AppState {
  const projects = scanProjects(fs);
  const projectsPath = fs.join(fs.homeDir(), ".claude", "projects");
  return {
    fs,
    projects,
    selectedProjectIndex: 0,
    selectedSessionIndex: 0,
    sidebarVisible: true,
    sidebarLevel: "project",
    loadedSessionPath: null,
    rawLines: [],
    blocks: [],
    selectedBlockIndex: 0,
    viewMode: "pretty",
    expanded: new Set(),
    showHidden: false,
    sessionStack: [],
    focus: "sidebar",
    search: EMPTY_SEARCH,
    statusMessage: projects.length === 0
      ? `No projects found in ${projectsPath}`
      : `${projects.length} projects loaded`,
    errorMessage: null,
  };
}

// --- Selectors ---

export function selectedProject(state: AppState): ProjectMeta | undefined {
  return state.projects[state.selectedProjectIndex];
}

export function selectedSession(state: AppState): SessionMeta | undefined {
  return selectedProject(state)?.sessions[state.selectedSessionIndex];
}

export function selectedBlock(state: AppState): Block | undefined {
  return state.blocks[state.selectedBlockIndex];
}

export function selectedGlobalHit(state: AppState): GlobalHit | undefined {
  return state.search.globalHits[state.search.globalCursor];
}

// --- Sidebar ---

export function moveSidebar(state: AppState, delta: number): AppState {
  if (state.sidebarLevel === "project") {
    const next = moveSelection(state.selectedProjectIndex, delta, state.projects.length);
    return next === state.selectedProjectIndex ? state : { ...state, selectedProjectIndex: next, selectedSessionIndex: 0 };
  }
  const sessions = selectedProject(state)?.sessions ?? [];
  const next = moveSelection(state.selectedSessionIndex, delta, sessions.length);
  return next === state.selectedSessionIndex ? state : { ...state, selectedSessionIndex: next };
}

export function descendSidebar(state: AppState): AppState {
  if (state.sidebarLevel === "project") {
    const sessions = selectedProject(state)?.sessions ?? [];
    if (sessions.length === 0) return state;
    return { ...state, sidebarLevel: "session", selectedSessionIndex: 0 };
  }
  return openSelectedSession(state);
}

export function ascendSidebar(state: AppState): AppState {
  if (state.sidebarLevel === "session") {
    return { ...state, sidebarLevel: "project" };
  }
  return state;
}

// --- Session loading (shared between sidebar-open and drill/pop) ---

function loadPath(state: AppState, path: string, opts: {
  selectedBlockIndex?: number;
  showHidden?: boolean;
  viewMode?: ViewMode;
  expanded?: ReadonlySet<number>;
  statusPrefix?: string;
}): AppState {
  try {
    const result = loadSession(state.fs, path);
    const showHidden = opts.showHidden ?? false;
    const blocks = parseBlocks(result.lines, { showHidden });
    const blockCount = blocks.length;
    const selectedBlockIndex = Math.min(
      opts.selectedBlockIndex ?? 0,
      Math.max(0, blockCount - 1),
    );
    return {
      ...state,
      loadedSessionPath: path,
      rawLines: result.lines,
      blocks,
      selectedBlockIndex,
      viewMode: opts.viewMode ?? "pretty",
      expanded: opts.expanded ?? new Set(),
      showHidden,
      focus: "viewer",
      search: EMPTY_SEARCH,
      statusMessage: `${opts.statusPrefix ?? "Loaded"} ${blockCount} block${blockCount === 1 ? "" : "s"}${result.skipped > 0 ? ` (${result.skipped} line${result.skipped === 1 ? "" : "s"} skipped)` : ""}`,
      errorMessage: null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ...state, errorMessage: `Load failed: ${msg}` };
  }
}

export function openSelectedSession(state: AppState): AppState {
  const session = selectedSession(state);
  if (!session) return state;
  if (session.path === state.loadedSessionPath) {
    return { ...state, focus: "viewer" };
  }
  // Opening a new session clears any drill stack — we're starting fresh
  return loadPath({ ...state, sessionStack: [] }, session.path, {});
}

// --- Viewer movement ---

/** `delta` blocks on; `-Infinity` and `Infinity` are the first and the last. */
export function moveViewer(state: AppState, delta: number): AppState {
  const next = moveSelection(state.selectedBlockIndex, delta, state.blocks.length);
  return next === state.selectedBlockIndex ? state : { ...state, selectedBlockIndex: next };
}

// --- Layout / mode toggles ---

export function toggleSidebar(state: AppState): AppState {
  return {
    ...state,
    sidebarVisible: !state.sidebarVisible,
    focus: state.sidebarVisible ? "viewer" : state.focus,
  };
}

export function toggleFocus(state: AppState): AppState {
  if (!state.sidebarVisible) return state;
  return { ...state, focus: state.focus === "sidebar" ? "viewer" : "sidebar" };
}

export function toggleViewMode(state: AppState): AppState {
  return { ...state, viewMode: state.viewMode === "pretty" ? "raw" : "pretty" };
}

export function toggleExpand(state: AppState): AppState {
  const idx = state.selectedBlockIndex;
  if (state.blocks[idx] === undefined) return state;
  const next = new Set(state.expanded);
  if (next.has(idx)) next.delete(idx);
  else next.add(idx);
  return { ...state, expanded: next };
}

export function toggleHidden(state: AppState): AppState {
  if (state.rawLines.length === 0) return state;
  const showHidden = !state.showHidden;
  const current = selectedBlock(state)?.source.map(uuidOf).find((uuid) => uuid !== undefined);
  const blocks = parseBlocks(state.rawLines, { showHidden });
  // The selection stays on the block drawn from the same record.
  const nextIdx = current === undefined ? 0 : Math.max(0, blockIndexOf(blocks, current));
  // [LAW:one-source-of-truth] Search and expansion positions belong to
  // this list. Hidden records can move the index of every later block.
  const expanded = new Set<number>();
  for (const index of state.expanded) {
    const uuid = state.blocks[index]?.source.map(uuidOf).find(id => id !== undefined);
    if (uuid === undefined) continue;
    const next = blockIndexOf(blocks, uuid);
    if (next >= 0) expanded.add(next);
  }
  const { search } = state;
  const matches = search.mode === "results-local" ? localSearch(blocks, search.query) : undefined;
  return {
    ...state,
    showHidden,
    blocks,
    expanded,
    search: matches ? { ...search, matches, cursor: Math.max(0, matches.indexOf(nextIdx)) } : search,
    selectedBlockIndex: nextIdx,
    statusMessage: showHidden
      ? `Showing hidden blocks (${blocks.length} total)`
      : `Hidden blocks filtered (${blocks.length} shown)`,
  };
}

// --- Navigation ---

/** The uuid a JSONL record carries, or none. */
const uuidOf = (line: RawLine): string | undefined => {
  const uuid = line.parsed["uuid"];
  return typeof uuid === "string" ? uuid : undefined;
};

/** The first block drawn from the record `uuid`, or -1. [LAW:single-enforcer] Every lookup of a block by a record's uuid. */
export function blockIndexOf(blocks: ReadonlyArray<Block>, uuid: string): number {
  return blocks.findIndex((b) => b.source.some((line) => uuidOf(line) === uuid));
}

/**
 * The block the record `uuid` belongs under: the block drawn from it, or else
 * from its nearest ancestor that has one — a record no block shows (a hidden
 * type, a thinking-only part) passes the reference up its own parent.
 */
function ancestorBlockIndex(state: AppState, uuid: string | null): number {
  const parentOf = new Map(state.rawLines.flatMap((line) => {
    const id = uuidOf(line);
    const parent = line.parsed["parentUuid"];
    return id === undefined ? [] : [[id, typeof parent === "string" ? parent : null] as const];
  }));
  const seen = new Set<string>();
  for (let at = uuid; at !== null && !seen.has(at); at = parentOf.get(at) ?? null) {
    seen.add(at);
    const idx = blockIndexOf(state.blocks, at);
    if (idx >= 0) return idx;
  }
  return -1;
}

export function jumpToParent(state: AppState): AppState {
  const block = selectedBlock(state);
  if (!block) return state;
  const idx = ancestorBlockIndex(state, block.parentUuid);
  if (idx < 0) return state;
  return { ...state, selectedBlockIndex: idx };
}

// --- Drill-down ---

/** Compute the subagent file path for a SubagentBlock. Returns null if the
 *  current session path is unknown or the subagent file doesn't exist. */
function subagentPath(state: AppState, agentId: string): string | null {
  if (!state.loadedSessionPath) return null;
  const fs = state.fs;
  const sessionUuid = fs.basename(state.loadedSessionPath, ".jsonl");
  const projectDir = fs.dirname(state.loadedSessionPath);
  const path = fs.join(projectDir, sessionUuid, "subagents", `agent-${agentId}.jsonl`);
  if (!fs.exists(path)) return null;
  return path;
}

export function drillIntoSelected(state: AppState): AppState {
  const block = selectedBlock(state);
  if (!block || block.kind !== "subagent") return state;
  if (!block.agentId) {
    return { ...state, errorMessage: "This subagent has no agentId — cannot drill in" };
  }
  const path = subagentPath(state, block.agentId);
  if (!path) {
    return {
      ...state,
      errorMessage: `Subagent file not found: agent-${block.agentId}.jsonl`,
    };
  }
  const frame: StackFrame = {
    path: state.loadedSessionPath!,
    selectedBlockIndex: state.selectedBlockIndex,
    showHidden: state.showHidden,
    viewMode: state.viewMode,
    expanded: state.expanded,
  };
  const nextStack = [...state.sessionStack, frame];
  return loadPath(
    { ...state, sessionStack: nextStack },
    path,
    { statusPrefix: "Drilled into subagent —" },
  );
}

export function popSession(state: AppState): AppState {
  if (state.sessionStack.length === 0) return state;
  const frame = state.sessionStack[state.sessionStack.length - 1]!;
  const nextStack = state.sessionStack.slice(0, -1);
  return loadPath(
    { ...state, sessionStack: nextStack },
    frame.path,
    {
      selectedBlockIndex: frame.selectedBlockIndex,
      showHidden: frame.showHidden,
      viewMode: frame.viewMode,
      expanded: frame.expanded,
      statusPrefix: "Returned to parent —",
    },
  );
}

// --- Local search ---

export function searchEnter(state: AppState): AppState {
  return {
    ...state,
    search: { ...EMPTY_SEARCH, mode: "typing-local" },
    focus: "viewer",
  };
}

export function searchType(state: AppState, ch: string): AppState {
  if (state.search.mode !== "typing-local" && state.search.mode !== "typing-global") {
    return state;
  }
  return { ...state, search: { ...state.search, query: state.search.query + ch } };
}

export function searchBackspace(state: AppState): AppState {
  if (state.search.mode !== "typing-local" && state.search.mode !== "typing-global") {
    return state;
  }
  return {
    ...state,
    search: { ...state.search, query: state.search.query.slice(0, -1) },
  };
}

export function searchSubmit(state: AppState): AppState {
  if (state.search.mode === "typing-local") {
    return submitLocal(state);
  }
  if (state.search.mode === "typing-global") {
    return submitGlobal(state);
  }
  return state;
}

function submitLocal(state: AppState): AppState {
  const matches = localSearch(state.blocks, state.search.query);
  if (matches.length === 0) {
    return {
      ...state,
      search: { ...state.search, mode: "results-local", matches: [], cursor: 0 },
      statusMessage: `No matches for "${state.search.query}"`,
    };
  }
  const first = matches[0]!;
  return {
    ...state,
    search: { ...state.search, mode: "results-local", matches, cursor: 0 },
    selectedBlockIndex: first,
    statusMessage: `${matches.length} matches for "${state.search.query}"`,
  };
}

// A page movement can exceed the whole match list.
function wrap(cursor: number, delta: number, size: number) {
  return ((cursor + delta) % size + size) % size;
}

export function searchNext(state: AppState, delta: number): AppState {
  if (state.search.mode === "results-local") {
    if (state.search.matches.length === 0) return state;
    const next = wrap(state.search.cursor, delta, state.search.matches.length);
    const idx = state.search.matches[next]!;
    return {
      ...state,
      search: { ...state.search, cursor: next },
      selectedBlockIndex: idx,
    };
  }
  if (state.search.mode === "results-global") {
    if (state.search.globalHits.length === 0) return state;
    const next = wrap(state.search.globalCursor, delta, state.search.globalHits.length);
    return { ...state, search: { ...state.search, globalCursor: next } };
  }
  return state;
}

export function searchExit(state: AppState): AppState {
  if (state.search.mode === "off") return state;
  return { ...state, search: EMPTY_SEARCH };
}

// --- Global search ---

export function globalSearchEnter(state: AppState): AppState {
  return {
    ...state,
    search: { ...EMPTY_SEARCH, mode: "typing-global" },
    focus: "viewer",
  };
}

function submitGlobal(state: AppState): AppState {
  const query = state.search.query;
  let skipped = 0;
  const limit = 200;
  const hits = searchGlobal(state.fs, state.projects, query, { maxHits: limit, onSkipped: () => skipped++ });
  const scope = skipped ? `${skipped} sessions skipped · ` : "";
  return {
    ...state,
    search: {
      ...state.search,
      mode: "results-global",
      globalHits: hits,
      globalCursor: 0,
    },
    statusMessage: hits.length === 0
      ? `${scope}No global matches for "${query}"`
      : `${scope}${hits.length === limit ? "First " : ""}${hits.length} global matches for "${query}" (press ⏎ to open)`,
  };
}

export function openSelectedGlobalHit(state: AppState): AppState {
  const hit = selectedGlobalHit(state);
  if (!hit) return state;
  // Navigate sidebar to the containing project/session for context
  const withSidebar: AppState = {
    ...state,
    selectedProjectIndex: hit.projectIndex,
    selectedSessionIndex: hit.sessionIndex,
    sidebarLevel: "session",
    sessionStack: [],
    search: EMPTY_SEARCH,
  };
  const loaded = loadPath(withSidebar, hit.sessionPath, {
    statusPrefix: `Opened from search —`,
  });
  if (loaded.errorMessage) return loaded;
  const matching = (s: AppState) => s.blocks.findIndex(b => b.source.some(line => line.lineNumber === hit.lineNumber));
  const visible = matching(loaded);
  if (visible >= 0) return { ...loaded, selectedBlockIndex: visible };
  const shown = toggleHidden(loaded);
  const hidden = matching(shown);
  return hidden >= 0 ? { ...shown, selectedBlockIndex: hidden }
    : { ...loaded, statusMessage: `Line ${hit.lineNumber} has no displayed block` };
}
