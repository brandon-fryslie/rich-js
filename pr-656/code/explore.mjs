import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { App, keyName } from "@promptctl/rich-js/host";
import { ALL_UNDERLINES, ASCII, ASCII2, ASCII_DOUBLE_HEAD, Align, AnsiDecoder, BarColumn, Box, ColorDepth, ColorParseError, ColorSpec, Columns, Confirm, Constrain, ControlType, DEFAULT_SPINNER, DEFAULT_STYLES, DOUBLE, DOUBLE_EDGE, EMOJI, Emoji, FloatPrompt, Group, HEAVY, HEAVY_EDGE, HEAVY_HEAD, HORIZONTALS, Highlighter, IntPrompt, JSONHighlighter, JSONRenderable, Layout, MARKDOWN, MINIMAL, MINIMAL_DOUBLE_HEAD, MINIMAL_HEAVY_HEAD, Markdown, MarkupError, MarkupSyntaxError, Measurement, MofNCompleteColumn, NULL_STYLE, NoEmoji, NullHighlighter, OSC8, Padding, Panel, Progress, ProgressBar, Prompt, ReprHighlighter, RichText, RichTextBuilder, Rule, SIMPLE, SIMPLE_HEAD, SIMPLE_HEAVY, SPINNERS, SQUARE, SQUARE_DOUBLE_HEAD, STANDARD_TABLE, Segment, Span, Spinner, SpinnerColumn, Status, Style, StyleStack, StyleSyntaxError, Syntax, Table, TaskProgressColumn, TextColumn, Theme, TimeElapsedColumn, TimeRemainingColumn, Tree, Viewport, ViewportPerKey, WINDOWS_TABLE, asCellCol, cellLen, chopCells, decodeAnsi, emojiReplace, isMeasurable, isRenderable, measureRenderables, moveSelection, osc8Sequences, parseRgbHex, render, renderMarkup, renderToString, segmentToString, segmentsToString, setCellSize, splitText, track } from "@promptctl/rich-js";
//#region examples/_capabilities/node-file-system.ts
/**
* NodeFileSystem — the production `FileSystem` implementation backed by
* `node:fs` / `node:path` / `node:os`.
*
* [LAW:single-enforcer] This module is the only place demo code touches
* those node-only imports. Every other demo file consumes a `FileSystem`
* value and stays environment-agnostic. The browser bundle pipeline only
* pulls in `MemoryFileSystem`, so a stray `node:fs` reference reaching the
* bundler would fail loud at build time — which is exactly what we want.
*
* [LAW:no-shared-mutable-globals] Constructors take no shared state; each
* instance is a thin wrapper around stateless node primitives.
*/
var NodeFileSystem = class {
	homeDir() {
		return homedir();
	}
	join(...parts) {
		return join(...parts);
	}
	resolve(...parts) {
		return resolve(...parts);
	}
	basename(path, ext) {
		return ext === void 0 ? basename(path) : basename(path, ext);
	}
	dirname(path) {
		return dirname(path);
	}
	exists(path) {
		return existsSync(path);
	}
	readDir(path) {
		try {
			return readdirSync(path);
		} catch {
			return [];
		}
	}
	stat(path) {
		try {
			const s = statSync(path);
			return {
				isFile: s.isFile(),
				isDirectory: s.isDirectory(),
				size: s.size,
				mtime: s.mtime
			};
		} catch {
			return null;
		}
	}
	readFile(path) {
		return readFileSync(path, "utf-8");
	}
	readLastBytes(path, maxBytes) {
		let fd = -1;
		try {
			fd = openSync(path, "r");
			const size = fstatSync(fd).size;
			const buf = Buffer.alloc(Math.min(maxBytes, size));
			const n = readSync(fd, buf, 0, buf.length, size - buf.length);
			if (n === 0) return null;
			return buf.toString("utf-8", 0, n);
		} catch {
			return null;
		} finally {
			if (fd >= 0) try {
				closeSync(fd);
			} catch {}
		}
	}
};
//#endregion
//#region examples/rich-explore/fs/kinds.ts
var EXT_TO_KIND = {
	".md": "markdown",
	".markdown": "markdown",
	".mdx": "markdown",
	".json": "json",
	".jsonl": "json",
	".ts": "source",
	".tsx": "source",
	".js": "source",
	".jsx": "source",
	".mjs": "source",
	".cjs": "source",
	".py": "source",
	".rs": "source",
	".go": "source",
	".c": "source",
	".h": "source",
	".cpp": "source",
	".hpp": "source",
	".java": "source",
	".rb": "source",
	".sh": "source",
	".bash": "source",
	".zsh": "source",
	".yml": "source",
	".yaml": "source",
	".toml": "source",
	".css": "source",
	".scss": "source",
	".html": "source",
	".xml": "source",
	".sql": "source"
};
var BINARY_EXTS = /* @__PURE__ */ new Set([
	".png",
	".jpg",
	".jpeg",
	".gif",
	".webp",
	".ico",
	".bmp",
	".pdf",
	".zip",
	".tar",
	".gz",
	".bz2",
	".xz",
	".7z",
	".exe",
	".dll",
	".so",
	".dylib",
	".bin",
	".o",
	".a",
	".woff",
	".woff2",
	".ttf",
	".otf",
	".eot",
	".mp3",
	".mp4",
	".wav",
	".ogg",
	".mov",
	".avi"
]);
function kindForPath(name, isDir) {
	if (isDir) return "directory";
	const dot = name.lastIndexOf(".");
	if (dot < 0) return "fallback";
	const ext = name.slice(dot).toLowerCase();
	const mapped = EXT_TO_KIND[ext];
	if (mapped) return mapped;
	if (BINARY_EXTS.has(ext)) return "binary";
	return "fallback";
}
//#endregion
//#region examples/rich-explore/fs/walk.ts
function listDir(fs, path) {
	const result = fs.readDir(path).map((name) => {
		const full = fs.join(path, name);
		const s = fs.stat(full);
		if (s === null) return {
			name,
			path: full,
			kind: kindForPath(name, false),
			size: 0,
			mtime: /* @__PURE__ */ new Date(0),
			error: `stat failed: ${full}`
		};
		return {
			name,
			path: full,
			kind: kindForPath(name, s.isDirectory),
			size: s.size,
			mtime: s.mtime,
			error: null
		};
	});
	result.sort((a, b) => {
		if (a.kind === "directory" && b.kind !== "directory") return -1;
		if (a.kind !== "directory" && b.kind === "directory") return 1;
		return a.name.localeCompare(b.name);
	});
	return result;
}
function formatSize(n) {
	if (n < 1024) return `${n} B`;
	if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
	if (n < 1073741824) return `${(n / 1024 / 1024).toFixed(1)} MB`;
	return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`;
}
//#endregion
//#region examples/rich-explore/state.ts
function rootEntry(fs, path) {
	return {
		name: fs.basename(path) || path,
		path,
		kind: "directory",
		size: 0,
		mtime: /* @__PURE__ */ new Date(0),
		error: null
	};
}
function initialState(fs, rootPath) {
	const root = {
		entry: rootEntry(fs, rootPath),
		depth: 0,
		expanded: true,
		children: null
	};
	const loaded = loadChildren({
		fs,
		rootPath,
		nodes: /* @__PURE__ */ new Map([[rootPath, root]]),
		selectedPath: rootPath,
		focus: "tree",
		mode: "browse"
	}, rootPath);
	const firstPath = visibleNodes(loaded)[0]?.entry.path ?? rootPath;
	return {
		...loaded,
		selectedPath: firstPath
	};
}
/**
* Ensure children of `path` are loaded. Idempotent: if already loaded,
* returns state unchanged.
*/
function loadChildren(state, path) {
	const existing = state.nodes.get(path);
	if (!existing) return state;
	if (existing.children !== null) return state;
	if (existing.entry.kind !== "directory" || existing.entry.error) {
		const nodes = new Map(state.nodes);
		nodes.set(path, {
			...existing,
			children: []
		});
		return {
			...state,
			nodes
		};
	}
	const entries = listDir(state.fs, path);
	const nodes = new Map(state.nodes);
	const childPaths = [];
	for (const e of entries) {
		childPaths.push(e.path);
		if (!nodes.has(e.path)) nodes.set(e.path, {
			entry: e,
			depth: existing.depth + 1,
			expanded: false,
			children: null
		});
	}
	nodes.set(path, {
		...existing,
		children: childPaths
	});
	return {
		...state,
		nodes
	};
}
function toggleExpand(state, path) {
	const node = state.nodes.get(path);
	if (!node || node.entry.kind !== "directory" || node.entry.error) return state;
	const loaded = loadChildren(state, path);
	const current = loaded.nodes.get(path);
	const nodes = new Map(loaded.nodes);
	nodes.set(path, {
		...current,
		expanded: !current.expanded
	});
	return {
		...loaded,
		nodes
	};
}
function collapse(state, path) {
	const node = state.nodes.get(path);
	if (!node || !node.expanded) return state;
	const nodes = new Map(state.nodes);
	nodes.set(path, {
		...node,
		expanded: false
	});
	return {
		...state,
		nodes
	};
}
function visibleNodes(state) {
	const out = [];
	const root = state.nodes.get(state.rootPath);
	if (!root) return out;
	const walk = (node) => {
		if (node.entry.path !== state.rootPath) out.push(node);
		if (node.expanded && node.children) for (const childPath of node.children) {
			const child = state.nodes.get(childPath);
			if (child) walk(child);
		}
	};
	walk(root);
	return out;
}
function selectedNode(state) {
	return state.nodes.get(state.selectedPath);
}
function parentPath(state, path) {
	for (const [parent, node] of state.nodes) if (node.children?.includes(path)) return parent;
}
//#endregion
//#region examples/rich-explore/keymap.ts
/**
* Data-driven key → action table, keyed by `keyName`. To bind a new key, add
* a row; no edits to the main loop required. Actions are a discriminated
* union consumed by the reducer in app.ts. Ctrl+C is the app's own quit key
* and never reaches the table.
*/
var KEYMAP = {
	"up": {
		type: "move",
		delta: -1
	},
	"down": {
		type: "move",
		delta: 1
	},
	"k": {
		type: "move",
		delta: -1
	},
	"j": {
		type: "move",
		delta: 1
	},
	"pageup": {
		type: "move",
		delta: -10
	},
	"pagedown": {
		type: "move",
		delta: 10
	},
	"right": { type: "open" },
	"enter": { type: "open" },
	"l": { type: "open" },
	"left": { type: "up" },
	"h": { type: "up" },
	"g": { type: "move-first" },
	"G": { type: "move-last" },
	"tab": { type: "focus-toggle" },
	"shift+tab": { type: "focus-toggle" },
	"c": { type: "coverage" },
	"ctrl+z": { type: "suspend" },
	"q": { type: "quit" }
};
function lookup(press) {
	return KEYMAP[keyName(press)] ?? { type: "none" };
}
//#endregion
//#region examples/rich-explore/views/tree-pane.ts
var KIND_STYLE = {
	directory: "bold blue",
	markdown: "white",
	source: "cyan",
	json: "yellow",
	binary: "magenta",
	fallback: "dim"
};
function expansionIndicator(node) {
	if (node.entry.kind !== "directory") return "  ";
	return node.expanded ? "▾ " : "▸ ";
}
function buildLabel(node, state) {
	let label = new RichText(`${expansionIndicator(node)}${node.entry.name}`, {
		end: "",
		noWrap: true,
		overflow: "ellipsis"
	});
	if (node.entry.path === state.selectedPath) label = label.stylize("reverse bold");
	else label = label.stylize(KIND_STYLE[node.entry.kind]);
	if (node.entry.error) label = label.append(" ✗", "red");
	return label;
}
function addNodeToTree(parentTree, node, state) {
	const childTree = parentTree.add(buildLabel(node, state));
	if (!node.expanded || !node.children) return;
	for (const childPath of node.children) {
		const child = state.nodes.get(childPath);
		if (child) addNodeToTree(childTree, child, state);
	}
}
function buildTreePane(state, viewport, focused) {
	const root = state.nodes.get(state.rootPath);
	let rootLabel = new RichText(root?.entry.path ?? state.rootPath, {
		end: "",
		noWrap: true,
		overflow: "ellipsis"
	});
	rootLabel = rootLabel.stylize("bold white");
	const tree = new Tree(rootLabel, { guideStyle: "dim" });
	if (root?.expanded && root.children) for (const childPath of root.children) {
		const child = state.nodes.get(childPath);
		if (child) addNodeToTree(tree, child, state);
	}
	const visible = visibleNodes(state);
	const idx = visible.findIndex((n) => n.entry.path === state.selectedPath);
	const selectedLine = 1 + (idx < 0 ? 0 : idx);
	const shown = viewport.showing(tree, {
		start: selectedLine - 1,
		end: selectedLine + 2
	});
	return new Panel(shown, {
		title: focused ? `▸ Tree (${visible.length})` : `Tree (${visible.length})`,
		borderStyle: focused ? "bold cyan" : "dim cyan",
		padding: [0, 1]
	});
}
//#endregion
//#region examples/rich-explore/renderers/markdown.ts
var MAX_BYTES$3 = 262144;
function renderMarkdown(fs, entry) {
	const content = fs.readFile(entry.path).slice(0, MAX_BYTES$3);
	return new Markdown(content);
}
//#endregion
//#region examples/rich-explore/renderers/syntax.ts
var EXT_TO_LANG = {
	".ts": "typescript",
	".tsx": "typescript",
	".js": "javascript",
	".jsx": "javascript",
	".mjs": "javascript",
	".cjs": "javascript",
	".py": "python",
	".sh": "bash",
	".bash": "bash",
	".zsh": "bash"
};
var MAX_BYTES$2 = 262144;
function renderSyntax(fs, entry) {
	const code = fs.readFile(entry.path).slice(0, MAX_BYTES$2);
	const dot = entry.name.lastIndexOf(".");
	const lang = EXT_TO_LANG[dot >= 0 ? entry.name.slice(dot).toLowerCase() : ""] ?? "text";
	return new Syntax(code, lang, { lineNumbers: true });
}
//#endregion
//#region examples/rich-explore/renderers/json.ts
var MAX_BYTES$1 = 262144;
function renderJson(fs, entry) {
	const content = fs.readFile(entry.path).slice(0, MAX_BYTES$1);
	return JSONRenderable.fromString(content);
}
//#endregion
//#region examples/rich-explore/renderers/directory.ts
function renderDirectory(fs, entry) {
	const children = listDir(fs, entry.path);
	const table = new Table({
		expand: true,
		showLines: false
	});
	table.addColumn("Name", { style: "bold" });
	table.addColumn("Kind", { style: "dim" });
	table.addColumn("Size", { justify: "right" });
	table.addColumn("Modified", { style: "dim" });
	for (const c of children) {
		const mtime = c.mtime.getTime() === 0 ? "—" : c.mtime.toISOString().slice(0, 16).replace("T", " ");
		table.addRow(c.name, c.kind, formatSize(c.size), mtime);
	}
	if (children.length === 0) table.addRow("(empty)", "", "", "");
	return table;
}
//#endregion
//#region examples/rich-explore/renderers/binary.ts
function renderBinary(entry) {
	const table = new Table({
		box: null,
		showHeader: false,
		padding: [0, 1]
	});
	table.addColumn("key", { style: "bold cyan" });
	table.addColumn("value");
	table.addRow("Name", entry.name);
	table.addRow("Kind", "binary");
	table.addRow("Size", formatSize(entry.size));
	table.addRow("Modified", entry.mtime.getTime() === 0 ? "—" : entry.mtime.toISOString());
	table.addRow("Path", entry.path);
	return table;
}
//#endregion
//#region examples/rich-explore/renderers/fallback.ts
var MAX_BYTES = 65536;
function renderFallback(fs, entry) {
	const raw = fs.readFile(entry.path);
	const truncated = raw.length > MAX_BYTES;
	const content = raw.slice(0, MAX_BYTES) + (truncated ? "\n\n… (truncated)" : "");
	return new RichText(content, { end: "" });
}
//#endregion
//#region examples/rich-explore/renderers/coverage.ts
/**
* coverage.ts — a "kitchen sink" renderer that exercises every remaining
* unused rich-js export. Displayed when the user presses 'c' in rich-explore.
*
* Intentionally contrived — the sole purpose is to force every code path
* through the rendering pipeline so bugs surface.
*/
var CoverageRenderable = class {
	*render(options) {
		yield* render(new Group(...this.items(options)), options);
	}
	/** What the view shows, one Group item per row block, in order. */
	items(options) {
		const items = [];
		items.push(new Rule("[bold cyan]Box Variants (18) + a custom Box", { style: "bold cyan" }));
		const boxPanels = [
			{
				name: "ASCII",
				box: ASCII
			},
			{
				name: "ASCII2",
				box: ASCII2
			},
			{
				name: "ASCII_DBL",
				box: ASCII_DOUBLE_HEAD
			},
			{
				name: "SQUARE",
				box: SQUARE
			},
			{
				name: "SQ_DBL",
				box: SQUARE_DOUBLE_HEAD
			},
			{
				name: "MINIMAL",
				box: MINIMAL
			},
			{
				name: "MIN_HVY",
				box: MINIMAL_HEAVY_HEAD
			},
			{
				name: "MIN_DBL",
				box: MINIMAL_DOUBLE_HEAD
			},
			{
				name: "SIMPLE",
				box: SIMPLE
			},
			{
				name: "SIM_HD",
				box: SIMPLE_HEAD
			},
			{
				name: "SIM_HVY",
				box: SIMPLE_HEAVY
			},
			{
				name: "HORIZ",
				box: HORIZONTALS
			},
			{
				name: "HEAVY",
				box: HEAVY
			},
			{
				name: "HVY_EDGE",
				box: HEAVY_EDGE
			},
			{
				name: "HVY_HEAD",
				box: HEAVY_HEAD
			},
			{
				name: "DOUBLE",
				box: DOUBLE
			},
			{
				name: "DBL_EDGE",
				box: DOUBLE_EDGE
			},
			{
				name: "MARKDOWN",
				box: MARKDOWN
			},
			{
				name: "CUSTOM",
				box: new Box("▛▀▀▜\n▌ │▐\n▌─│▐\n▌ │▐\n▌─│▐\n▌─│▐\n▌ │▐\n▙▄▄▟")
			}
		].map(({ name, box }) => new Panel(new RichText(name), {
			box,
			title: name,
			expand: false
		}));
		items.push(new Columns(boxPanels, {
			equal: true,
			expand: true
		}));
		items.push(new Rule("[bold cyan]ProgressBar", { style: "bold cyan" }));
		const bars = Table.grid().addColumn().addColumn();
		for (const pct of [
			25,
			50,
			75,
			100
		]) bars.addRow(`${pct}%:`, new ProgressBar({
			total: 100,
			completed: pct,
			width: 30
		}));
		items.push(bars);
		items.push(new Rule("[bold cyan]Columns", { style: "bold cyan" }));
		items.push(new Columns([
			"apple",
			"banana",
			"cherry",
			"date",
			"elderberry",
			"fig",
			"grape",
			"honeydew",
			"kiwi",
			"lemon",
			"mango",
			"nectarine"
		].map((f) => new RichText(f)), { expand: true }));
		items.push(new Rule("[bold cyan]Highlighters", { style: "bold cyan" }));
		const nh = new NullHighlighter();
		let nhText = new RichText("NullHighlighter applied: no styles changed");
		nhText = nh.highlight(nhText);
		items.push(nhText);
		const called = nh.call("NullHighlighter.call() works");
		items.push(called);
		items.push(new ReprHighlighter().call(`ReprHighlighter: {"n": 42, "path": "/tmp/x.log", "at": None, "ok": True}`));
		items.push(new JSONHighlighter().call(`JSONHighlighter: {"id": 7, "tags": ["a", "b"], "live": false, "note": null}`));
		class ShoutHighlighter extends Highlighter {
			applyTo(text) {
				for (const match of text.plain.matchAll(/\b[A-Z]{2,}\b/g)) text.stylize(Style.parse("bold magenta"), match.index, match.index + match[0].length);
			}
		}
		items.push(new ShoutHighlighter().call("A custom Highlighter SHOUTS the LOUD words."));
		items.push(new Rule("[bold cyan]Emoji + NoEmoji", { style: "bold cyan" }));
		items.push(Table.grid().addColumn().addColumn().addRow(`Emoji("star"):`, new Emoji("star")));
		try {
			new Emoji("definitely_not_a_real_emoji_xyz");
		} catch (e) {
			const isNoEmoji = e instanceof NoEmoji;
			items.push(new RichText(`NoEmoji caught: ${isNoEmoji} — ${e.message}`));
		}
		const sampleKeys = Object.keys(EMOJI).slice(0, 15);
		items.push(new RichText(`EMOJI dict: ${Object.keys(EMOJI).length} entries. Sample: ${emojiReplace(sampleKeys.map((k) => `:${k}:`).join(" "))}`));
		items.push(new Rule("[bold cyan]StyleStack + Theme", { style: "bold cyan" }));
		const stack = new StyleStack(Style.parse("white"));
		stack.push(Style.parse("bold"));
		stack.push(Style.parse("italic red"));
		const stackResult = stack.current;
		const stackText = new RichTextBuilder(`StyleStack: bold=${String(stackResult.bold)} italic=${String(stackResult.italic)}`);
		stackText.stylize(stackResult);
		stack.pop();
		stack.pop();
		items.push(stackText.finish());
		const theme = new Theme({ "custom.test": "bold green" });
		items.push(new RichText(`Theme: ${Object.keys(DEFAULT_STYLES).length} default styles + 1 custom`));
		const customStyle = theme.get("custom.test");
		let themeText = new RichText("Custom theme style: bold green");
		if (customStyle) themeText = themeText.stylize(customStyle);
		items.push(themeText);
		items.push(new RichText(`NULL_STYLE.isNull: ${String(NULL_STYLE.isNull)}`));
		items.push(new Rule("[bold cyan]Color / Palette", { style: "bold cyan" }));
		const rgb = parseRgbHex("ff6600");
		items.push(new RichText(`parseRgbHex("ff6600") = ${rgb.hex} (r=${rgb.red} g=${rgb.green} b=${rgb.blue})`));
		items.push(new RichText(`STANDARD_TABLE: ${STANDARD_TABLE.size} colors, WINDOWS_TABLE: ${WINDOWS_TABLE.size} colors`));
		try {
			ColorSpec.parse("not_a_color_xyz");
		} catch (e) {
			items.push(new RichText(`ColorParseError: ${e instanceof ColorParseError} — ${e.message.slice(0, 60)}`));
		}
		items.push(new RichText(`ColorDepth: DEFAULT=${ColorDepth.DEFAULT} STANDARD=${ColorDepth.STANDARD} EIGHT_BIT=${ColorDepth.EIGHT_BIT} TRUECOLOR=${ColorDepth.TRUECOLOR}`));
		items.push(new Rule("[bold cyan]Cell Functions", { style: "bold cyan" }));
		items.push(new RichText(`cellLen("hello") = ${cellLen("hello")}`));
		items.push(new RichText(`splitText("abcdef", 3) = ${JSON.stringify(splitText("abcdef", asCellCol(3)))}`));
		items.push(new RichText(`chopCells("hello world", 7) = ${JSON.stringify(chopCells("hello world", asCellCol(7)))}`));
		items.push(new RichText(`setCellSize("ab", 5) = ${JSON.stringify(setCellSize("ab", asCellCol(5)))}`));
		items.push(new Rule("[bold cyan]Measurement", { style: "bold cyan" }));
		const measurable = new RichText("measure this text");
		const m = Measurement.get(options, measurable);
		items.push(new RichText(`Measurement.get: min=${m.minimum}, max=${m.maximum}`));
		const multi = measureRenderables(options, [measurable, new RichText("short")]);
		items.push(new RichText(`measureRenderables: min=${multi.minimum}, max=${multi.maximum}`));
		items.push(new Rule("[bold cyan]Protocol", { style: "bold cyan" }));
		items.push(new RichText(`isRenderable(RichText)=${isRenderable(measurable)} isMeasurable(RichText)=${isMeasurable(measurable)} isRenderable("str")=${isRenderable("str")}`));
		items.push(new Rule("[bold cyan]Error Types", { style: "bold cyan" }));
		try {
			Style.parse("zzzz_invalid");
		} catch (e) {
			items.push(new RichText(`StyleSyntaxError: ${e instanceof StyleSyntaxError}`));
		}
		try {
			renderMarkup("[bold]hello\n[red]world[/italic]");
		} catch (e) {
			items.push(new RichText(`MarkupError: ${e instanceof MarkupError}`));
			if (e instanceof MarkupSyntaxError) {
				items.push(new RichText(`line ${e.line}, column ${e.column}; open: ${e.openTags.join(" ")}`));
				items.push(new RichText(e.message));
			}
		}
		items.push(new Rule("[bold cyan]Spinner Data", { style: "bold cyan" }));
		items.push(new RichText(`${Object.keys(SPINNERS).length} spinners. DEFAULT="${DEFAULT_SPINNER}". Sample: ${Object.keys(SPINNERS).slice(0, 8).join(", ")}`));
		items.push(new Rule("[bold cyan]Align", { style: "bold cyan" }));
		items.push(new Align(new RichText("← left"), "left"));
		items.push(new Align(new RichText("center →"), "center"));
		items.push(new Align(new RichText("right →"), "right"));
		items.push(new Rule("[bold cyan]Padding (standalone)", { style: "bold cyan" }));
		items.push(new Padding(new RichText("Padded [1,2,1,2]"), [
			1,
			2,
			1,
			2
		]));
		items.push(new Rule("[bold cyan]Progress (static render)", { style: "bold cyan" }));
		const still = { frameNow: () => ({
			time: 0,
			host: still
		}) };
		const progress = new Progress(new TextColumn("[progress.description]{task.description}"), new BarColumn(30), new TaskProgressColumn(), new MofNCompleteColumn(), new SpinnerColumn(), new TimeElapsedColumn(), new TimeRemainingColumn(), { drawnBy: still });
		const t1 = progress.addTask("Downloading", { total: 100 });
		progress.updateTask(t1, { completed: 42 });
		const t2 = progress.addTask("Processing", { total: 200 });
		progress.updateTask(t2, { completed: 200 });
		items.push(decodeAnsi(renderToString(progress, {
			width: options.maxWidth,
			frame: still.frameNow(),
			asciiOnly: options.asciiOnly,
			theme: options.theme,
			reducedMotion: options.reducedMotion,
			colorSystem: options.colorSystem
		})));
		items.push(new Rule("[bold cyan]Status (construction)", { style: "bold cyan" }));
		const status = new Status("Loading session...", { spinner: "dots" });
		items.push(new RichText(`Status constructed: spinner=dots message="${status.message}"`));
		items.push(new Rule("[bold cyan]Prompt classes", { style: "bold cyan" }));
		items.push(new RichText(`Prompt: ${typeof Prompt.ask === "function"} IntPrompt: ${typeof IntPrompt.ask === "function"} FloatPrompt: ${typeof FloatPrompt.ask === "function"} Confirm: ${typeof Confirm.ask === "function"}`));
		items.push(new Rule("[bold cyan]track()", { style: "bold cyan" }));
		items.push(new RichText(`track: generator function exists = ${typeof track === "function"}`));
		items.push(new Rule("[bold cyan]Span", { style: "bold cyan" }));
		let spanned = new RichText("Spans annotate a range, not the whole string.");
		spanned = new ShoutHighlighter().highlight(spanned);
		spanned = spanned.stylize(Style.parse("bold yellow"), 0, 5);
		items.push(spanned);
		items.push(new RichText(`plain text unchanged; ${spanned.spans.length} spans, all Span instances = ${spanned.spans.every((s) => s instanceof Span)}: ` + spanned.spans.map((s) => `[${s.start},${s.end})`).join(" ")));
		items.push(new Rule("[bold cyan]renderToString / segmentsToString", { style: "bold cyan" }));
		const sample = new Panel(new RichText("rendered off-console"), { box: SQUARE });
		const plain = renderToString(sample, {
			width: 40,
			colorSystem: null
		});
		items.push(new RichText(`renderToString(width 40, no color): ${plain.split("\n").length} lines, ${plain.length} chars, no ESC = ${!plain.includes("\x1B")}`));
		const colored = renderToString(sample, {
			width: 40,
			colorSystem: ColorDepth.TRUECOLOR
		});
		items.push(new RichText(`same panel at truecolor: ${colored.length} chars`));
		const styled = new Segment("segment", Style.parse("bold green"));
		items.push(new RichText(`segmentToString: ${JSON.stringify(segmentToString(styled, {
			colorSystem: ColorDepth.STANDARD,
			hyperlinks: true,
			isTerminal: false,
			reducedMotion: false,
			textOrder: "plain",
			underlines: ALL_UNDERLINES
		}))}`));
		items.push(new RichText(`segmentsToString(2 segs, no color): ` + JSON.stringify(segmentsToString([styled, new Segment("!")], {
			colorSystem: null,
			hyperlinks: true,
			isTerminal: false,
			reducedMotion: false,
			textOrder: "plain",
			underlines: ALL_UNDERLINES
		}))));
		const url = "https://example.com";
		const split = segmentsToString([new Segment("▸", new Style({
			bold: true,
			link: url
		})), new Segment(" open", new Style({ link: url }))], {
			colorSystem: ColorDepth.TRUECOLOR,
			hyperlinks: true,
			isTerminal: false,
			reducedMotion: false,
			textOrder: "plain",
			underlines: ALL_UNDERLINES
		});
		const opens = osc8Sequences(split).filter((s) => s.uri !== "");
		const ZERO_WIDTH = new RegExp(`\\x1b\\[[0-9;]*m|${OSC8.source}`, "g");
		items.push(new RichText(`split link: ${opens.length} OSC 8 opens, ids ${opens.map((s) => s.params).join(" ")}; visible ${JSON.stringify(split.replace(ZERO_WIDTH, ""))}`));
		items.push(new RichText("decoded: ").append(decodeAnsi(split)));
		const [first, second] = new AnsiDecoder().decode("\x1B[1;35mline one\nline two\x1B[0m");
		items.push(new RichText("streamed: ").append(first).append(" / ").append(second));
		const bell = new Segment("", void 0, [[ControlType.BELL]]);
		items.push(new RichText(`control segment: type=${ControlType.BELL} text=${JSON.stringify(bell.text)} isControl=${bell.isControl}`));
		items.push(new Rule("[bold cyan]Spinner", { style: "bold cyan" }));
		items.push(new Spinner("dots", "the frame at t = 0.5 s, with no Live").at(.5));
		items.push(new Rule("[bold cyan]Table + Column", { style: "bold cyan" }));
		const table = new Table({
			box: HEAVY_HEAD,
			title: "Columns configured directly",
			showFooter: true
		});
		table.addColumn("left", {
			justify: "left",
			minWidth: 10
		});
		table.addColumn("centered", {
			justify: "center",
			minWidth: 12
		});
		table.addColumn("right", {
			justify: "right",
			minWidth: 10
		});
		table.addRow("alpha", "beta", "gamma");
		table.addRow("delta", "epsilon", "zeta");
		table.columns[2].footer = `${table.rowCount} rows`;
		items.push(table);
		return items;
	}
};
//#endregion
//#region examples/rich-explore/views/preview-pane.ts
var RENDERERS = {
	markdown: renderMarkdown,
	source: renderSyntax,
	json: renderJson,
	directory: renderDirectory,
	binary: (_fs, entry) => renderBinary(entry),
	fallback: renderFallback
};
function buildPreviewPane(fs, entry, viewport, focused, mode = "browse") {
	const focusPrefix = focused ? "▸ " : "";
	const baseBorder = focused ? "bold " : "dim ";
	const MAX_CONTENT_WIDTH = 120;
	const wrap = (inner, title, color) => {
		return new Panel(viewport.showing(new Constrain(inner, MAX_CONTENT_WIDTH)), {
			title: `${focusPrefix}${title}`,
			borderStyle: baseBorder + color,
			padding: [0, 1]
		});
	};
	if (mode === "coverage") return wrap(new CoverageRenderable(), "Coverage — all rich-js exports", "yellow");
	if (!entry) {
		let empty = new RichText("(nothing selected)", { end: "" });
		empty = empty.stylize("dim italic");
		return wrap(empty, "Preview", "white");
	}
	if (entry.error) {
		let text = new RichText(`Cannot read: ${entry.error}`, { end: "" });
		text = text.stylize("red");
		return wrap(text, entry.name, "red");
	}
	try {
		return wrap(RENDERERS[entry.kind](fs, entry), `${entry.name}  [${entry.kind}]`, "green");
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		let text = new RichText(msg, { end: "" });
		text = text.stylize("red");
		return wrap(text, `Error: ${entry.name}`, "red");
	}
}
//#endregion
//#region examples/rich-explore/views/status-bar.ts
var HINTS = [
	["↑↓/jk", "move"],
	["→/enter", "open"],
	["←/h", "up"],
	["tab", "focus"],
	["g/G", "top/bot"],
	["PgUp/Dn", "page"],
	["^z", "suspend"],
	["q", "quit"]
];
function buildStatusBar() {
	let text = new RichText("", { end: "" });
	text = text.append(" ", "on blue");
	HINTS.forEach(([key, label], i) => {
		if (i > 0) text = text.append("  ", "on blue");
		text = text.append(key, "bold white on blue");
		text = text.append(" ", "on blue");
		text = text.append(label, "white on blue");
	});
	text = text.append(" ", "on blue");
	return text;
}
//#endregion
//#region examples/rich-explore/views/shell.ts
/**
* The viewports a frame is drawn through. They outlive the frame, which is
* rebuilt on every key: a scroll position is a viewport's, and a fresh one
* would start from the top.
*/
var ExploreView = class {
	tree = new Viewport();
	preview = new ViewportPerKey();
	/** The preview's viewport for what `state` shows in it. */
	previewOf(state) {
		return this.preview.of(`${state.mode}:${state.selectedPath}`);
	}
};
function buildShell(state, view) {
	const selected = selectedNode(state);
	const headerText = ` rich-explore  ${selected?.entry.path ?? state.rootPath}`;
	let header = new RichText(headerText, { end: "" });
	header = header.stylize("bold white on blue");
	const root = new Layout();
	const headerLayout = new Layout(header, {
		size: 1,
		name: "header"
	});
	const body = new Layout(void 0, {
		name: "body",
		ratio: 1
	});
	const footer = new Layout(buildStatusBar(), {
		size: 1,
		name: "footer"
	});
	const treeLayout = new Layout(buildTreePane(state, view.tree, state.focus === "tree"), {
		name: "tree",
		ratio: 2
	});
	const previewLayout = new Layout(buildPreviewPane(state.fs, selected?.entry, view.previewOf(state), state.focus === "preview", state.mode), {
		name: "preview",
		ratio: 3
	});
	body.splitRow(treeLayout, previewLayout);
	root.splitColumn(headerLayout, body, footer);
	return root;
}
//#endregion
//#region examples/rich-explore/app.ts
/**
* Main loop: data → reducer → render, in an `App` on the alternate screen.
*
* [LAW:effects-at-boundaries] `run` is parameterised on a `TerminalHost`
* (where I/O goes) and a `FileSystem` (where files come from). The demo
* body never branches on environment; `main.ts` and `node.ts` differ only in
* the `FileSystem` they pass.
*/
/** `delta` entries on; `-Infinity` and `Infinity` are the first and the last. */
function selectByDelta(state, delta) {
	const visible = visibleNodes(state);
	const index = visible.findIndex((n) => n.entry.path === state.selectedPath);
	const next = visible[moveSelection(index, delta, visible.length)];
	return next === void 0 || next.entry.path === state.selectedPath ? state : {
		...state,
		selectedPath: next.entry.path
	};
}
function scrolled(state, move) {
	move();
	return state;
}
function openSelected(state) {
	const node = state.nodes.get(state.selectedPath);
	if (!node || node.entry.kind !== "directory" || node.entry.error) return state;
	return toggleExpand(state, state.selectedPath);
}
function goUp(state) {
	const node = state.nodes.get(state.selectedPath);
	if (!node) return state;
	if (node.expanded && node.entry.kind === "directory") return collapse(state, state.selectedPath);
	const parent = parentPath(state, state.selectedPath);
	if (!parent || parent === state.rootPath) return state;
	return {
		...state,
		selectedPath: parent
	};
}
function reduce(state, action, preview) {
	switch (action.type) {
		case "move": return state.focus === "preview" ? scrolled(state, () => preview.scrollBy(action.delta)) : selectByDelta(state, action.delta);
		case "move-first": return state.focus === "preview" ? scrolled(state, () => preview.scrollTo(0)) : selectByDelta(state, -Infinity);
		case "move-last": return state.focus === "preview" ? scrolled(state, () => preview.scrollTo(Infinity)) : selectByDelta(state, Infinity);
		case "open": return state.focus === "preview" ? state : openSelected(state);
		case "up": return state.focus === "preview" ? state : goUp(state);
		case "focus-toggle": return {
			...state,
			focus: state.focus === "tree" ? "preview" : "tree"
		};
		case "coverage": return {
			...state,
			mode: state.mode === "coverage" ? "browse" : "coverage",
			focus: "preview"
		};
		case "suspend":
		case "quit":
		case "none": return state;
	}
}
function run(host, fs, startPath) {
	if (!host.isTTY) throw new Error("rich-explore requires an interactive TTY");
	let state = initialState(fs, startPath);
	const view = new ExploreView();
	const app = new App({
		host,
		surface: "alternate",
		view: () => buildShell(state, view)
	});
	app.onKey((press) => {
		const action = lookup(press);
		switch (action.type) {
			case "quit":
				app.stop();
				return;
			case "suspend":
				app.suspend();
				return;
		}
		state = reduce(state, action, view.previewOf(state));
		app.refresh();
	});
	return {
		done: app.run(),
		stop: () => app.stop()
	};
}
//#endregion
//#region examples/rich-explore/node.ts
/**
* rich-explore in Node: the explorer `main.ts` runs, over the real file system,
* from the directory given (`npm run demo -- <path>`) or the current one.
*
* Reading files is what a page cannot do, so it lives here and not in `main.ts`.
*/
var fs = new NodeFileSystem();
await run(new NodeTerminalHost(), fs, fs.resolve(process.argv[2] ?? process.cwd())).done;
//#endregion
