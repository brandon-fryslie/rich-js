import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";
import { installTraceback } from "@promptctl/rich-js/node/traceback";
import { basename, dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { Align, Group, ISO8601Highlighter, Layout, ListView, Markdown, Measurement, Padding, Panel, Pretty, RegexHighlighter, RichText, Rule, Style, Syntax, Traceback, Tree, ViewportPerKey, caretMark, decodeAnsi, emojiReplace, escapeMarkup, frameRate, moveSelection, render, renderMarkup, withCellWidth } from "@promptctl/rich-js";
import { App, keyName } from "@promptctl/rich-js/host";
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
//#region examples/claude-sessions/data/usage.ts
var number = (n) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : void 0;
function usage(lines) {
	const messages = /* @__PURE__ */ new Map();
	for (const { parsed, lineNumber } of lines) {
		const message = parsed["message"];
		if (parsed["type"] !== "assistant" || !message || typeof message !== "object" || !("usage" in message)) continue;
		const u = message.usage;
		if (!u || typeof u !== "object") continue;
		const key = "id" in message && typeof message.id === "string" && message.id ? message.id : lineNumber;
		const last = messages.get(key);
		messages.set(key, {
			input: ("input_tokens" in u ? number(u.input_tokens) : void 0) ?? last?.input,
			output: ("output_tokens" in u ? number(u.output_tokens) : void 0) ?? last?.output,
			cache: ("cache_read_input_tokens" in u ? number(u.cache_read_input_tokens) : void 0) ?? last?.cache
		});
	}
	const sum = (key) => {
		const counts = [...messages.values()].flatMap((m) => m[key] === void 0 ? [] : [m[key]]);
		return counts.length ? counts.reduce((n, value) => n + value, 0) : void 0;
	};
	return {
		input: sum("input"),
		output: sum("output"),
		cache: sum("cache")
	};
}
//#endregion
//#region examples/claude-sessions/review.ts
function failed(b) {
	if (b.kind === "tool-call" || b.kind === "subagent") return b.isError;
	return b.kind === "error" && b.source.some((s) => s.parsed["isApiErrorMessage"] === true);
}
var clean = (s) => s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "");
function description(b) {
	if (b.kind === "subagent") return clean(b.subagentType);
	if (b.kind !== "tool-call") return b.kind;
	const path = b.input && typeof b.input === "object" && "file_path" in b.input ? b.input.file_path : void 0;
	return clean(typeof path === "string" ? `${b.toolName} · ${path.split(/[\\/]/).pop()}` : b.toolName);
}
function review(blocks, lines) {
	const failures = [];
	const calls = [];
	const files = [];
	const tokens = usage(lines);
	blocks.forEach((b, i) => {
		if (failed(b)) failures.push(i);
		if (b.kind === "tool-call" || b.kind === "subagent") calls.push(i);
		if (b.kind === "tool-call" && b.hasResult && !b.isError && [
			"Write",
			"Edit",
			"MultiEdit"
		].includes(b.toolName)) files.push(i);
	});
	const apiErrors = failures.filter((i) => blocks[i].kind === "error").length;
	const stats = `${calls.length} ${calls.length === 1 ? "call" : "calls"}   ${failures.length - apiErrors} failed${apiErrors ? `   API errors ${apiErrors}` : ""}   ·   tokens in ${tokens.input ?? "—"}  out ${tokens.output ?? "—"}  cache read ${tokens.cache ?? "—"}`;
	const describe = (i) => {
		const b = blocks[i];
		const result = failed(b) ? "FAILED" : b.kind === "tool-call" || b.kind === "subagent" ? b.hasResult ? "OK" : "no result" : b.kind;
		return clean(`  #${i + 1}   lines ${b.source.map((s) => s.lineNumber).join(", ")}   ${description(b)}   ${result}`);
	};
	function nextCall(outcome) {
		let lo = 0, hi = calls.length;
		while (lo < hi) {
			const mid = lo + hi >>> 1;
			if (blocks[calls[mid]].source[0].lineNumber <= outcome) lo = mid + 1;
			else hi = mid;
		}
		return calls[lo];
	}
	return {
		failures,
		stats,
		summary: [
			stats,
			"",
			"Failures and the next recorded tool call",
			...failures.length ? failures.flatMap((i) => {
				const outcome = blocks[i].source.at(-1).lineNumber;
				const next = nextCall(outcome);
				return next === void 0 ? [describe(i)] : [describe(i), describe(next)];
			}) : ["  No recorded failures"],
			"",
			"Successful file operations",
			...files.length ? files.map(describe) : ["  None recorded"],
			"",
			"Last three tool calls",
			...calls.slice(-3).map(describe)
		]
	};
}
var stripWidth = (cols, count) => Math.max(1, Math.min(cols - 4, count));
var ink = {
	human: "#509af8",
	assistant: "#a17cef",
	"tool-call": "#15b39d",
	subagent: "#e19443",
	system: "#938fa2",
	error: "#b0a195",
	record: "#858796"
};
var line = (text, style = "") => new RichText(text, {
	style,
	noWrap: true,
	overflow: "ellipsis"
});
function timelineCell(i, count, cells) {
	return {
		start: Math.floor(i * count / cells),
		end: Math.floor((i + 1) * count / cells)
	};
}
function timeline(state, stats, width, playing, sample) {
	const { blocks, selectedBlockIndex: index } = state;
	const cells = stripWidth(width, blocks.length);
	const strip = Array.from({ length: cells }, (_, i) => {
		const { start, end } = timelineCell(i, blocks.length, cells);
		const chunk = blocks.slice(start, end);
		const at = index >= start && index < start + chunk.length;
		const failure = chunk.some(failed);
		return new RichText(at ? "▼" : failure ? "×" : "▰", { style: at ? "bold white on #6541c9" : failure ? "bold #f05d62" : ink[chunk[0].kind] });
	});
	const block = blocks[index];
	const time = Date.parse(block.timestamp);
	const when = Number.isFinite(time) ? new Date(time).toISOString().slice(11, 19) + " UTC" : "time unavailable";
	return new Group(line(`  ${sample ? "SAMPLE" : "LOCAL"}   ${stats}`, "bold"), RichText.assemble(["  ", ...strip]), line(`  ${playing ? `PLAY ${playing}×` : "STEP"}  ${index + 1}/${blocks.length}   ${when}   ${failed(block) ? "FAILED  " : ""}${description(block)}`, failed(block) ? "bold #ee6b66" : "bold"), line("  Space replay   + speed   f next failure   x handoff   Click to seek   [ ] scroll", "#9776e7"));
}
//#endregion
//#region examples/claude-sessions/data/loader.ts
/**
* One JSONL line read as a record: the JSON object it holds, or undefined when
* it holds none — malformed JSON, or JSON that is not an object (`null`, `42`,
* `[]`). The one reading of a line as a record that the loader and the
* scanner's title window share.
*/
function jsonlRecord(line) {
	let value;
	try {
		value = JSON.parse(line);
	} catch {
		return;
	}
	return typeof value === "object" && value !== null && !Array.isArray(value) ? value : void 0;
}
function loadSession(fs, path) {
	const rawLines = fs.readFile(path).split("\n");
	const lines = [];
	let skipped = 0;
	for (let i = 0; i < rawLines.length; i++) {
		const raw = rawLines[i];
		if (raw.trim() === "") continue;
		const parsed = jsonlRecord(raw);
		if (parsed === void 0) skipped++;
		else lines.push({
			lineNumber: i + 1,
			raw,
			parsed
		});
	}
	return {
		path,
		lines,
		skipped
	};
}
//#endregion
//#region examples/claude-sessions/data/scanner.ts
function projectsRoot(fs) {
	return fs.join(fs.homeDir(), ".claude", "projects");
}
/**
* How much of a session's end is read for its title: Claude Code re-appends
* a session's title records as it writes, so the newest sits near the end
* and this is the window Claude Code itself reads its metadata from.
*/
var TITLE_WINDOW_BYTES = 65536;
/**
* A session's title as Claude Code shows it: the newest name a person gave it
* (`custom-title`), else the newest it was given (`ai-title`), else its
* `slug`. A line the window's cut ends inside holds no record, and is passed
* over like any other.
*/
function extractTitle(tail) {
	const records = tail.map(jsonlRecord).filter((r) => r !== void 0);
	const newest = (name) => records.map((r) => r[name]).filter((v) => typeof v === "string").at(-1) ?? null;
	return newest("customTitle") ?? newest("aiTitle") ?? newest("slug");
}
function prettifyDirName(name) {
	return name.startsWith("-") ? name.slice(1) : name;
}
function scanSessions(fs, projectDir) {
	const out = [];
	for (const name of fs.readDir(projectDir)) {
		if (!name.endsWith(".jsonl")) continue;
		const full = fs.join(projectDir, name);
		const s = fs.stat(full);
		if (s === null || !s.isFile) continue;
		const title = extractTitle((fs.readLastBytes(full, TITLE_WINDOW_BYTES) ?? "").split("\n"));
		out.push({
			path: full,
			fileName: name.replace(/\.jsonl$/, ""),
			size: s.size,
			mtime: s.mtime,
			title
		});
	}
	out.sort((a, b) => b.mtime.getTime() - a.mtime.getTime());
	return out;
}
function scanProjects(fs) {
	const root = projectsRoot(fs);
	const dirs = fs.readDir(root);
	const projects = [];
	for (const dirName of dirs) {
		const projectPath = fs.join(root, dirName);
		const s = fs.stat(projectPath);
		if (s === null || !s.isDirectory) continue;
		const sessions = scanSessions(fs, projectPath);
		if (sessions.length === 0) continue;
		projects.push({
			dirName,
			displayName: prettifyDirName(dirName),
			path: projectPath,
			sessions
		});
	}
	projects.sort((a, b) => {
		const aT = a.sessions[0]?.mtime.getTime() ?? 0;
		return (b.sessions[0]?.mtime.getTime() ?? 0) - aT;
	});
	return projects;
}
//#endregion
//#region examples/claude-sessions/data/parser.ts
/**
* parser.ts — turns raw JSONL records into a clean Block[] for the viewer.
*
* Pipeline (each step is a pure data transformation):
*   raw lines → join a message's chunks, and a command's records
*              → drop hidden types → consume tool_use+tool_result pairs → emit Blocks
*
* The parser is intentionally lenient: a record of a type `RECORD_TYPES` keeps
* out of the conversation is dropped, or drawn as a RecordBlock when hidden
* records are shown, and one of a type it does not name is drawn as a synthetic
* ErrorBlock so the user can still inspect it via raw view.
*/
var RECORD_TYPES = new Map(Object.entries({
	user: "drawn",
	assistant: "drawn",
	system: "drawn",
	"agent-name": "hidden",
	"ai-title": "hidden",
	"artifact-autoreact-ledger": "hidden",
	"artifact-comment-monitor": "hidden",
	"atis-latch": "hidden",
	attachment: "hidden",
	"bridge-session": "hidden",
	"continued-in": "hidden",
	"cost-state": "hidden",
	"custom-title": "hidden",
	"file-history-delta": "hidden",
	"file-history-snapshot": "hidden",
	"fork-context-ref": "hidden",
	"frame-link": "hidden",
	"history-suppression": "hidden",
	"last-prompt": "hidden",
	mode: "hidden",
	"permission-mode": "hidden",
	"pr-link": "hidden",
	progress: "hidden",
	"queue-operation": "hidden",
	relocated: "hidden",
	summary: "hidden",
	"worktree-state": "hidden"
}));
[...RECORD_TYPES].flatMap(([type, use]) => use === "hidden" ? [type] : []);
function isDrawn(type) {
	return RECORD_TYPES.get(type) === "drawn";
}
/**
* The tool that runs a subagent: `Agent`, called `Task` before Claude Code
* renamed it. A call to any other tool ran one too when its result names the
* agent — a skill run forked, for one — so that is a subagent call as well.
*/
var SUBAGENT_TOOLS = /* @__PURE__ */ new Set(["Agent", "Task"]);
/** Extract agentId for a subagent tool_use. Prefer the structured
*  toolUseResult.agentId field on the wrapping user record; fall back to
*  the tool_result content (sometimes echoed there). Null if none found. */
function extractAgentId(userRecord, resolvedContent) {
	if (userRecord && typeof userRecord.toolUseResult === "object" && userRecord.toolUseResult) {
		const id = userRecord.toolUseResult.agentId;
		if (typeof id === "string" && id.length > 0) return id;
	}
	if (resolvedContent && typeof resolvedContent.content === "object" && resolvedContent.content) {
		const id = resolvedContent.content.agentId;
		if (typeof id === "string" && id.length > 0) return id;
	}
	return null;
}
function asString(v) {
	if (typeof v === "string") return v;
	if (v === null || v === void 0) return "";
	return JSON.stringify(v);
}
function extractTextFromContent(content) {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	const parts = [];
	for (const c of content) if (c.type === "text" && typeof c.text === "string") parts.push(c.text);
	return parts.join("\n");
}
function flattenToolResultText(c) {
	if (typeof c.content === "string") return c.content;
	if (Array.isArray(c.content)) {
		const parts = [];
		for (const item of c.content) if (item && typeof item.text === "string") parts.push(item.text);
		return parts.join("\n");
	}
	return "";
}
/**
* The text inside the first `<name>…</name>` in `content`, trimmed; "" when it
* has none. One whose closing tag is gone runs to the end of `content`: the
* stager cuts a long record short, and the cut keeps what it says it lost.
*/
function tagged(content, name) {
	return content.match(new RegExp(`<${name}>([\\s\\S]*?)(?:</${name}>|$)`))?.[1]?.trim() ?? "";
}
/** A record that runs a slash command is these tags and nothing else. */
var COMMAND = /^(?:\s*<command-(name|message|args)>[\s\S]*?<\/command-\1>)+\s*$/;
/** What a command record says besides its command line: its content, command tags gone and output tags unwrapped. */
function commandOutput(content) {
	return content.replace(/<command-(name|message|args)>[\s\S]*?<\/command-\1>/g, "").replace(/<local-command-std(?:out|err)>|<\/local-command-std(?:out|err)>/g, (tag) => tag.startsWith("</") ? "\n" : "").trim();
}
/** The command line `content`'s command tags spell — "/btw How are docs built?" — or "" when it has none. */
function commandTags(content) {
	return `${tagged(content, "command-name")} ${tagged(content, "command-args")}`.trim();
}
/** The command line of a record that runs a slash command; "" for any other text. */
function commandLine(content) {
	return COMMAND.test(content) ? commandTags(content) : "";
}
/** The text a user or system record carries; "" for any other. */
function contentOf(r) {
	return r.type === "user" ? extractTextFromContent(r.message?.content) : r.type === "system" ? asString(r.content) : "";
}
/** The command line an output record names in `commandRun`; "" when it names none. */
function ranCommand(run) {
	if (typeof run !== "object" || run === null) return "";
	const { command, args } = run;
	return `/${asString(command)} ${asString(args)}`.trim();
}
/** `values` as lines of text, the empty ones left out; a value that is not a list is a list of one. */
function linesOf(...values) {
	return values.flatMap((v) => Array.isArray(v) ? v : [v]).map(asString).filter((s) => s !== "").join("\n");
}
/**
* What a system record says. Claude Code writes one for a turn's duration, a
* slash command and its output, the stop hooks that ran, and notices that are
* their `content` — an away summary, a compaction, a usage limit. A subtype not
* named here is drawn by its name and content, so one nobody has seen still
* reaches the reader.
*/
function systemEvent(r) {
	const subtype = typeof r.subtype === "string" ? r.subtype : "system";
	const content = asString(r.content);
	const durationMs = typeof r.durationMs === "number" ? r.durationMs : null;
	switch (subtype) {
		case "turn_duration": return {
			subtype,
			label: "turn",
			text: "",
			durationMs
		};
		case "local_command": return {
			subtype,
			label: commandTags(content) || ranCommand(r.commandRun) || "local command",
			text: commandOutput(content),
			durationMs
		};
		case "stop_hook_summary": {
			const n = r.hookCount;
			return {
				subtype,
				label: (typeof n === "number" ? `${n} stop hook${n === 1 ? "" : "s"}` : "stop hooks") + (r.preventedContinuation === true ? " · prevented continuation" : ""),
				text: linesOf(r.hookErrors, r.stopReason),
				durationMs
			};
		}
		default: return {
			subtype,
			label: subtype.replaceAll("_", " "),
			text: content,
			durationMs
		};
	}
}
/**
* A record as what it is. Claude Code files a prompt the user sent while a
* turn ran as an `attachment` of type `queued_command`, with no user record of
* its own, so that one is read as the user record it stands for.
*/
function readRecord(r) {
	const a = r.attachment;
	if (r.type !== "attachment" || a?.type !== "queued_command") return r;
	return {
		...r,
		type: "user",
		isMeta: a.isMeta,
		message: {
			role: "user",
			content: a.prompt
		}
	};
}
/**
* Step 1: read each line as its record. Lines without a `type` are dropped —
* they're not renderable. Hidden records are kept: they are read and joined
* past like any other, and dropped only after the joins, so showing them
* changes what is drawn and never how the rest is joined.
*/
function readRecords(lines) {
	const out = [];
	for (const line of lines) {
		if (typeof line.parsed["type"] !== "string") continue;
		const written = line;
		const parsed = readRecord(written.parsed);
		const content = parsed.message?.content;
		if (Array.isArray(content) && content.some((part) => !part || typeof part.type !== "string" || part.type === "tool_use" && (typeof part.id !== "string" || typeof part.name !== "string") || part.type === "tool_result" && typeof part.tool_use_id !== "string")) throw new Error(`Invalid message content at line ${line.lineNumber}`);
		out.push({
			line: {
				...written,
				parsed
			},
			parts: [written]
		});
	}
	return out;
}
function isHidden(j) {
	return RECORD_TYPES.get(j.line.parsed.type) === "hidden";
}
/**
* Step 2: join one assistant message's records. Claude Code writes each
* content block of a message — its thinking, its text, each tool call — as a
* record of its own, every one carrying the message's id, so consecutive
* assistant records sharing an id are one message, where its first record
* stood: its content is theirs in order, its uuid and parent are the first
* one's, and the rest of it (stop_reason, usage) is the last one's. A hidden
* record written between them is passed over and lands after the message, so
* showing it splits nothing. A drawn one parts them: Claude Code runs a tool
* while the message is still streaming, so a call's result can land between
* two of its records, and the conversation is drawn in the order it was
* written.
*/
function joinMessageRecords(records) {
	const messageOf = (j) => j.line.parsed.type === "assistant" ? j.line.parsed.message?.id : void 0;
	const out = [];
	let last;
	for (const next of records) {
		if (isHidden(next)) {
			out.push(next);
			continue;
		}
		const id = messageOf(next);
		const prev = last === void 0 ? void 0 : out[last];
		if (last === void 0 || prev === void 0 || id === void 0 || messageOf(prev) !== id) {
			last = out.length;
			out.push(next);
			continue;
		}
		const r = next.line.parsed;
		const first = prev.line.parsed;
		const blocks = (record) => Array.isArray(record.message?.content) ? record.message.content : [];
		out[last] = {
			line: {
				...prev.line,
				parsed: {
					...r,
					uuid: first.uuid,
					parentUuid: first.parentUuid,
					message: {
						...r.message,
						content: [...blocks(first), ...blocks(r)]
					}
				}
			},
			parts: [...prev.parts, ...next.parts]
		};
	}
	return out;
}
/**
* Step 2b: join a slash command's records. Claude Code writes the command line
* — as a user record, or a `local_command` one when it ran mid-turn — and then
* a `local_command` record of the command's output whose parent it is, so the
* two are one command: the output record, holding the line's tags ahead of its
* own, under the line's uuid and parent, where the line stood. They are found
* by that parent link, not by sitting together, so a hidden record written
* between them joins or splits nothing whether hidden records are shown or not.
*/
function joinCommandRecords(records) {
	const out = [];
	const at = /* @__PURE__ */ new Map();
	for (const next of records) {
		const r = next.line.parsed;
		const i = r.type === "system" && r.subtype === "local_command" && typeof r.parentUuid === "string" ? at.get(r.parentUuid) : void 0;
		const prev = i === void 0 ? void 0 : out[i];
		if (i === void 0 || prev === void 0 || commandLine(contentOf(prev.line.parsed)) === "") {
			if (typeof r.uuid === "string") at.set(r.uuid, out.length);
			out.push(next);
			continue;
		}
		const ran = prev.line.parsed;
		out[i] = {
			line: {
				...prev.line,
				parsed: {
					...r,
					uuid: ran.uuid,
					parentUuid: ran.parentUuid,
					content: `${contentOf(ran)}\n${asString(r.content)}`
				}
			},
			parts: [...prev.parts, ...next.parts]
		};
	}
	return out;
}
function pairCalls(lines) {
	const pending = /* @__PURE__ */ new Map();
	const pairs = /* @__PURE__ */ new Map();
	const consumed = /* @__PURE__ */ new Set();
	for (const [lineIndex, { parsed }] of lines.entries()) {
		const parts = parsed.message?.content;
		if (!Array.isArray(parts)) continue;
		for (const content of parts) if (parsed.type === "assistant" && content.type === "tool_use") {
			const calls = pending.get(content.id) ?? [];
			calls.push(content);
			pending.set(content.id, calls);
		} else if (parsed.type === "user" && content.type === "tool_result") {
			const call = pending.get(content.tool_use_id)?.shift();
			if (call) {
				pairs.set(call, {
					lineIndex,
					content
				});
				consumed.add(content);
			}
		}
	}
	return {
		pairs,
		consumed
	};
}
function emitBlocks(joined) {
	const lines = joined.map((j) => j.line);
	const out = [];
	const { pairs, consumed } = pairCalls(lines);
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const parts = joined[i].parts;
		const r = line.parsed;
		const uuid = r.uuid ?? `line-${line.lineNumber}`;
		const parentUuid = r.parentUuid ?? null;
		const timestamp = r.timestamp ?? "";
		const error = (errorType, text) => ({
			kind: "error",
			uuid,
			parentUuid,
			timestamp,
			source: parts,
			errorType,
			text
		});
		const recordType = r.type;
		if (!isDrawn(recordType)) {
			out.push(RECORD_TYPES.has(recordType) ? {
				kind: "record",
				uuid,
				parentUuid,
				timestamp,
				source: parts,
				recordType
			} : error(recordType, `(unknown record type: ${recordType})`));
			continue;
		}
		if (recordType === "system") {
			out.push({
				kind: "system",
				uuid,
				parentUuid,
				timestamp,
				source: parts,
				...systemEvent(r)
			});
			continue;
		}
		if (recordType === "assistant" && r.isApiErrorMessage) {
			const text = extractTextFromContent(r.message?.content);
			out.push(error(r.error ?? "error", text || asString(r.error) || "(unknown error)"));
			continue;
		}
		if (!r.message) {
			out.push(error(recordType, `(${recordType} record without a message)`));
			continue;
		}
		if (recordType === "assistant") {
			const content = r.message.content;
			const text = extractTextFromContent(content);
			const toolUses = Array.isArray(content) ? content.filter((c) => c.type === "tool_use") : [];
			if (text.trim().length > 0) {
				const tokens = usage(parts);
				const block = {
					kind: "assistant",
					uuid,
					parentUuid,
					timestamp,
					source: parts.filter((part) => {
						const value = part.parsed.message?.content;
						return !Array.isArray(value) || value.some((c) => c.type !== "tool_use");
					}),
					text,
					model: r.message.model ?? "(unknown)",
					inputTokens: tokens.input,
					outputTokens: tokens.output
				};
				out.push(block);
			}
			for (const tu of toolUses) {
				const toolUseId = tu.id ?? "";
				const toolName = tu.name ?? "(unknown)";
				const resolved = pairs.get(tu);
				const resultText = resolved ? flattenToolResultText(resolved.content) : "";
				const isError = resolved?.content.is_error === true;
				const madeBy = parts.find((part) => {
					const items = part.parsed.message?.content;
					return Array.isArray(items) && items.includes(tu);
				}) ?? line;
				const source = resolved ? [madeBy, ...joined[resolved.lineIndex].parts] : [madeBy];
				const parentOf = madeBy.parsed.parentUuid ?? null;
				const agentId = extractAgentId(resolved ? lines[resolved.lineIndex].parsed : void 0, resolved?.content);
				if (SUBAGENT_TOOLS.has(toolName) || agentId !== null) {
					const input = tu.input ?? {};
					const text = (...keys) => keys.map((key) => input[key]).find((v) => typeof v === "string");
					const block = {
						kind: "subagent",
						uuid: `${uuid}#${toolUseId}`,
						parentUuid: parentOf,
						timestamp: madeBy.parsed.timestamp ?? "",
						source,
						toolUseId,
						subagentType: text("subagent_type", "skill") ?? "task",
						description: text("description") ?? "",
						prompt: text("prompt", "args") ?? "",
						resultText,
						isError,
						hasResult: resolved !== void 0,
						agentId
					};
					out.push(block);
				} else {
					const block = {
						kind: "tool-call",
						uuid: `${uuid}#${toolUseId}`,
						parentUuid: parentOf,
						timestamp: madeBy.parsed.timestamp ?? "",
						source,
						toolName,
						toolUseId,
						input: tu.input ?? null,
						result: resultText,
						resultRaw: resolved?.content ?? null,
						isError,
						hasResult: resolved !== void 0
					};
					out.push(block);
				}
			}
			continue;
		}
		if (recordType === "user") {
			const content = r.message.content;
			const orphan = Array.isArray(content) && content.some((c) => c.type === "tool_result" && !consumed.has(c));
			const said = extractTextFromContent(content);
			const text = (commandLine(said) || said) + (orphan ? " (unpaired result — see raw view)" : "");
			if (text.trim().length === 0) continue;
			const block = {
				kind: "human",
				uuid,
				parentUuid,
				timestamp,
				source: parts,
				text,
				promptId: typeof r.promptId === "string" ? r.promptId : null,
				isMeta: r.isMeta === true
			};
			out.push(block);
			continue;
		}
	}
	return out;
}
function parseBlocks(lines, opts) {
	const joined = joinCommandRecords(joinMessageRecords(readRecords(lines)));
	return emitBlocks(opts?.showHidden === true ? joined : joined.filter((j) => !isHidden(j)));
}
//#endregion
//#region examples/claude-sessions/data/search.ts
function matchableText(block) {
	switch (block.kind) {
		case "human": return block.text;
		case "assistant": return `${block.text}\n${block.model}`;
		case "tool-call": return `${block.toolName}\n${JSON.stringify(block.input)}\n${block.result}`;
		case "subagent": return `${block.subagentType}\n${block.description}\n${block.prompt}\n${block.resultText}`;
		case "system": return `${block.subtype}\n${block.label}\n${block.text}`;
		case "record": return block.recordType;
		case "error": return `${block.errorType}\n${block.text}`;
	}
}
function localSearch(blocks, query) {
	if (query.length === 0) return [];
	const needle = query.toLowerCase();
	const out = [];
	for (let i = 0; i < blocks.length; i++) if (matchableText(blocks[i]).toLowerCase().includes(needle)) out.push(i);
	return out;
}
//#endregion
//#region examples/claude-sessions/data/global-search.ts
function makeSnippet(line, matchStart, radius = 60) {
	const lo = Math.max(0, matchStart - radius);
	const hi = Math.min(line.length, matchStart + radius);
	const leading = lo > 0 ? "…" : "";
	const trailing = hi < line.length ? "…" : "";
	return leading + line.slice(lo, hi).replace(/\s+/g, " ") + trailing;
}
function extractUuid(line) {
	const id = jsonlRecord(line)?.["uuid"];
	return typeof id === "string" ? id : null;
}
function searchGlobal(fs, projects, query, opts) {
	if (query.length === 0) return [];
	const needle = query.toLowerCase();
	const maxHits = opts?.maxHits ?? 200;
	const maxBytes = (opts?.maxFileSizeMB ?? 25) * 1024 * 1024;
	const hits = [];
	outer: for (let pi = 0; pi < projects.length; pi++) {
		const project = projects[pi];
		for (let si = 0; si < project.sessions.length; si++) {
			const session = project.sessions[si];
			if (session.size > maxBytes) {
				opts?.onSkipped?.();
				continue;
			}
			let text;
			try {
				text = fs.readFile(session.path);
			} catch {
				opts?.onSkipped?.();
				continue;
			}
			if (text.toLowerCase().indexOf(needle) < 0) continue;
			const lines = text.split("\n");
			for (let li = 0; li < lines.length; li++) {
				const line = lines[li];
				if (line.length === 0) continue;
				const pos = line.toLowerCase().indexOf(needle);
				if (pos < 0) continue;
				hits.push({
					projectIndex: pi,
					sessionIndex: si,
					sessionPath: session.path,
					projectDisplayName: project.displayName,
					sessionLabel: session.title ?? session.fileName.slice(0, 8),
					lineNumber: li + 1,
					snippet: makeSnippet(line, pos),
					uuid: extractUuid(line)
				});
				if (hits.length >= maxHits) break outer;
			}
		}
	}
	return hits;
}
//#endregion
//#region examples/claude-sessions/state.ts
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
var EMPTY_SEARCH = {
	mode: "off",
	query: "",
	matches: [],
	cursor: 0,
	globalHits: [],
	globalCursor: 0
};
function initialState(fs) {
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
		expanded: /* @__PURE__ */ new Set(),
		showHidden: false,
		sessionStack: [],
		focus: "sidebar",
		search: EMPTY_SEARCH,
		statusMessage: projects.length === 0 ? `No projects found in ${projectsPath}` : `${projects.length} projects loaded`,
		errorMessage: null
	};
}
function selectedProject(state) {
	return state.projects[state.selectedProjectIndex];
}
function selectedSession(state) {
	return selectedProject(state)?.sessions[state.selectedSessionIndex];
}
function selectedBlock(state) {
	return state.blocks[state.selectedBlockIndex];
}
function selectedGlobalHit(state) {
	return state.search.globalHits[state.search.globalCursor];
}
function moveSidebar(state, delta) {
	if (state.sidebarLevel === "project") {
		const next = moveSelection(state.selectedProjectIndex, delta, state.projects.length);
		return next === state.selectedProjectIndex ? state : {
			...state,
			selectedProjectIndex: next,
			selectedSessionIndex: 0
		};
	}
	const sessions = selectedProject(state)?.sessions ?? [];
	const next = moveSelection(state.selectedSessionIndex, delta, sessions.length);
	return next === state.selectedSessionIndex ? state : {
		...state,
		selectedSessionIndex: next
	};
}
function descendSidebar(state) {
	if (state.sidebarLevel === "project") {
		if ((selectedProject(state)?.sessions ?? []).length === 0) return state;
		return {
			...state,
			sidebarLevel: "session",
			selectedSessionIndex: 0
		};
	}
	return openSelectedSession(state);
}
function ascendSidebar(state) {
	if (state.sidebarLevel === "session") return {
		...state,
		sidebarLevel: "project"
	};
	return state;
}
function loadPath(state, path, opts) {
	try {
		const result = loadSession(state.fs, path);
		const showHidden = opts.showHidden ?? false;
		const blocks = parseBlocks(result.lines, { showHidden });
		const blockCount = blocks.length;
		const selectedBlockIndex = Math.min(opts.selectedBlockIndex ?? 0, Math.max(0, blockCount - 1));
		return {
			...state,
			loadedSessionPath: path,
			rawLines: result.lines,
			blocks,
			selectedBlockIndex,
			viewMode: opts.viewMode ?? "pretty",
			expanded: opts.expanded ?? /* @__PURE__ */ new Set(),
			showHidden,
			focus: "viewer",
			search: EMPTY_SEARCH,
			statusMessage: `${opts.statusPrefix ?? "Loaded"} ${blockCount} block${blockCount === 1 ? "" : "s"}${result.skipped > 0 ? ` (${result.skipped} line${result.skipped === 1 ? "" : "s"} skipped)` : ""}`,
			errorMessage: null
		};
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		return {
			...state,
			errorMessage: `Load failed: ${msg}`
		};
	}
}
function openSelectedSession(state) {
	const session = selectedSession(state);
	if (!session) return state;
	if (session.path === state.loadedSessionPath) return {
		...state,
		focus: "viewer"
	};
	return loadPath({
		...state,
		sessionStack: []
	}, session.path, {});
}
/** `delta` blocks on; `-Infinity` and `Infinity` are the first and the last. */
function moveViewer(state, delta) {
	const next = moveSelection(state.selectedBlockIndex, delta, state.blocks.length);
	return next === state.selectedBlockIndex ? state : {
		...state,
		selectedBlockIndex: next
	};
}
function toggleSidebar(state) {
	return {
		...state,
		sidebarVisible: !state.sidebarVisible,
		focus: state.sidebarVisible ? "viewer" : state.focus
	};
}
function toggleFocus(state) {
	if (!state.sidebarVisible) return state;
	return {
		...state,
		focus: state.focus === "sidebar" ? "viewer" : "sidebar"
	};
}
function toggleViewMode(state) {
	return {
		...state,
		viewMode: state.viewMode === "pretty" ? "raw" : "pretty"
	};
}
function toggleExpand(state) {
	const idx = state.selectedBlockIndex;
	if (state.blocks[idx] === void 0) return state;
	const next = new Set(state.expanded);
	if (next.has(idx)) next.delete(idx);
	else next.add(idx);
	return {
		...state,
		expanded: next
	};
}
function toggleHidden(state) {
	if (state.rawLines.length === 0) return state;
	const showHidden = !state.showHidden;
	const current = selectedBlock(state)?.source.map(uuidOf).find((uuid) => uuid !== void 0);
	const blocks = parseBlocks(state.rawLines, { showHidden });
	const nextIdx = current === void 0 ? 0 : Math.max(0, blockIndexOf(blocks, current));
	const expanded = /* @__PURE__ */ new Set();
	for (const index of state.expanded) {
		const uuid = state.blocks[index]?.source.map(uuidOf).find((id) => id !== void 0);
		if (uuid === void 0) continue;
		const next = blockIndexOf(blocks, uuid);
		if (next >= 0) expanded.add(next);
	}
	const { search } = state;
	const matches = search.mode === "results-local" ? localSearch(blocks, search.query) : void 0;
	return {
		...state,
		showHidden,
		blocks,
		expanded,
		search: matches ? {
			...search,
			matches,
			cursor: Math.max(0, matches.indexOf(nextIdx))
		} : search,
		selectedBlockIndex: nextIdx,
		statusMessage: showHidden ? `Showing hidden blocks (${blocks.length} total)` : `Hidden blocks filtered (${blocks.length} shown)`
	};
}
/** The uuid a JSONL record carries, or none. */
var uuidOf = (line) => {
	const uuid = line.parsed["uuid"];
	return typeof uuid === "string" ? uuid : void 0;
};
/** The first block drawn from the record `uuid`, or -1. [LAW:single-enforcer] Every lookup of a block by a record's uuid. */
function blockIndexOf(blocks, uuid) {
	return blocks.findIndex((b) => b.source.some((line) => uuidOf(line) === uuid));
}
/**
* The block the record `uuid` belongs under: the block drawn from it, or else
* from its nearest ancestor that has one — a record no block shows (a hidden
* type, a thinking-only part) passes the reference up its own parent.
*/
function ancestorBlockIndex(state, uuid) {
	const parentOf = new Map(state.rawLines.flatMap((line) => {
		const id = uuidOf(line);
		const parent = line.parsed["parentUuid"];
		return id === void 0 ? [] : [[id, typeof parent === "string" ? parent : null]];
	}));
	const seen = /* @__PURE__ */ new Set();
	for (let at = uuid; at !== null && !seen.has(at); at = parentOf.get(at) ?? null) {
		seen.add(at);
		const idx = blockIndexOf(state.blocks, at);
		if (idx >= 0) return idx;
	}
	return -1;
}
function jumpToParent(state) {
	const block = selectedBlock(state);
	if (!block) return state;
	const idx = ancestorBlockIndex(state, block.parentUuid);
	if (idx < 0) return state;
	return {
		...state,
		selectedBlockIndex: idx
	};
}
/** Compute the subagent file path for a SubagentBlock. Returns null if the
*  current session path is unknown or the subagent file doesn't exist. */
function subagentPath(state, agentId) {
	if (!state.loadedSessionPath) return null;
	const fs = state.fs;
	const sessionUuid = fs.basename(state.loadedSessionPath, ".jsonl");
	const projectDir = fs.dirname(state.loadedSessionPath);
	const path = fs.join(projectDir, sessionUuid, "subagents", `agent-${agentId}.jsonl`);
	if (!fs.exists(path)) return null;
	return path;
}
function drillIntoSelected(state) {
	const block = selectedBlock(state);
	if (!block || block.kind !== "subagent") return state;
	if (!block.agentId) return {
		...state,
		errorMessage: "This subagent has no agentId — cannot drill in"
	};
	const path = subagentPath(state, block.agentId);
	if (!path) return {
		...state,
		errorMessage: `Subagent file not found: agent-${block.agentId}.jsonl`
	};
	const frame = {
		path: state.loadedSessionPath,
		selectedBlockIndex: state.selectedBlockIndex,
		showHidden: state.showHidden,
		viewMode: state.viewMode,
		expanded: state.expanded
	};
	const nextStack = [...state.sessionStack, frame];
	return loadPath({
		...state,
		sessionStack: nextStack
	}, path, { statusPrefix: "Drilled into subagent —" });
}
function popSession(state) {
	if (state.sessionStack.length === 0) return state;
	const frame = state.sessionStack[state.sessionStack.length - 1];
	const nextStack = state.sessionStack.slice(0, -1);
	return loadPath({
		...state,
		sessionStack: nextStack
	}, frame.path, {
		selectedBlockIndex: frame.selectedBlockIndex,
		showHidden: frame.showHidden,
		viewMode: frame.viewMode,
		expanded: frame.expanded,
		statusPrefix: "Returned to parent —"
	});
}
function searchEnter(state) {
	return {
		...state,
		search: {
			...EMPTY_SEARCH,
			mode: "typing-local"
		},
		focus: "viewer"
	};
}
function searchType(state, ch) {
	if (state.search.mode !== "typing-local" && state.search.mode !== "typing-global") return state;
	return {
		...state,
		search: {
			...state.search,
			query: state.search.query + ch
		}
	};
}
function searchBackspace(state) {
	if (state.search.mode !== "typing-local" && state.search.mode !== "typing-global") return state;
	return {
		...state,
		search: {
			...state.search,
			query: state.search.query.slice(0, -1)
		}
	};
}
function searchSubmit(state) {
	if (state.search.mode === "typing-local") return submitLocal(state);
	if (state.search.mode === "typing-global") return submitGlobal(state);
	return state;
}
function submitLocal(state) {
	const matches = localSearch(state.blocks, state.search.query);
	if (matches.length === 0) return {
		...state,
		search: {
			...state.search,
			mode: "results-local",
			matches: [],
			cursor: 0
		},
		statusMessage: `No matches for "${state.search.query}"`
	};
	const first = matches[0];
	return {
		...state,
		search: {
			...state.search,
			mode: "results-local",
			matches,
			cursor: 0
		},
		selectedBlockIndex: first,
		statusMessage: `${matches.length} matches for "${state.search.query}"`
	};
}
function wrap(cursor, delta, size) {
	return ((cursor + delta) % size + size) % size;
}
function searchNext(state, delta) {
	if (state.search.mode === "results-local") {
		if (state.search.matches.length === 0) return state;
		const next = wrap(state.search.cursor, delta, state.search.matches.length);
		const idx = state.search.matches[next];
		return {
			...state,
			search: {
				...state.search,
				cursor: next
			},
			selectedBlockIndex: idx
		};
	}
	if (state.search.mode === "results-global") {
		if (state.search.globalHits.length === 0) return state;
		const next = wrap(state.search.globalCursor, delta, state.search.globalHits.length);
		return {
			...state,
			search: {
				...state.search,
				globalCursor: next
			}
		};
	}
	return state;
}
function searchExit(state) {
	if (state.search.mode === "off") return state;
	return {
		...state,
		search: EMPTY_SEARCH
	};
}
function globalSearchEnter(state) {
	return {
		...state,
		search: {
			...EMPTY_SEARCH,
			mode: "typing-global"
		},
		focus: "viewer"
	};
}
function submitGlobal(state) {
	const query = state.search.query;
	let skipped = 0;
	const limit = 200;
	const hits = searchGlobal(state.fs, state.projects, query, {
		maxHits: limit,
		onSkipped: () => skipped++
	});
	const scope = skipped ? `${skipped} sessions skipped · ` : "";
	return {
		...state,
		search: {
			...state.search,
			mode: "results-global",
			globalHits: hits,
			globalCursor: 0
		},
		statusMessage: hits.length === 0 ? `${scope}No global matches for "${query}"` : `${scope}${hits.length === limit ? "First " : ""}${hits.length} global matches for "${query}" (press ⏎ to open)`
	};
}
function openSelectedGlobalHit(state) {
	const hit = selectedGlobalHit(state);
	if (!hit) return state;
	const loaded = loadPath({
		...state,
		selectedProjectIndex: hit.projectIndex,
		selectedSessionIndex: hit.sessionIndex,
		sidebarLevel: "session",
		sessionStack: [],
		search: EMPTY_SEARCH
	}, hit.sessionPath, { statusPrefix: `Opened from search —` });
	if (loaded.errorMessage) return loaded;
	const matching = (s) => s.blocks.findIndex((b) => b.source.some((line) => line.lineNumber === hit.lineNumber));
	const visible = matching(loaded);
	if (visible >= 0) return {
		...loaded,
		selectedBlockIndex: visible
	};
	const shown = toggleHidden(loaded);
	const hidden = matching(shown);
	return hidden >= 0 ? {
		...shown,
		selectedBlockIndex: hidden
	} : {
		...loaded,
		statusMessage: `Line ${hit.lineNumber} has no displayed block`
	};
}
//#endregion
//#region examples/claude-sessions/keymap.ts
/**
* Data-driven key → action tables, keyed by `keyName`: one for browsing, one
* for typing a search query, which reads every key as text but the lifecycle
* ones. Ctrl+C is the app's own quit key and never reaches either.
*/
var LIFECYCLE = { "ctrl+z": { type: "suspend" } };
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
	"g": { type: "first" },
	"G": { type: "last" },
	"right": { type: "open" },
	"enter": { type: "open" },
	"l": { type: "open" },
	"left": { type: "back" },
	"\\": { type: "toggle-sidebar" },
	"tab": { type: "toggle-focus" },
	"shift+tab": { type: "toggle-focus" },
	"v": { type: "toggle-view-mode" },
	"e": { type: "toggle-expand" },
	"H": { type: "toggle-hidden" },
	"p": { type: "jump-parent" },
	"u": { type: "pop-session" },
	"/": { type: "search-enter" },
	"S": { type: "global-search-enter" },
	"n": { type: "search-next" },
	"N": { type: "search-prev" },
	"escape": { type: "search-exit" },
	"q": { type: "quit" },
	...LIFECYCLE
};
function lookup(press) {
	return KEYMAP[keyName(press)] ?? { type: "none" };
}
function lookupTyping(press) {
	return LIFECYCLE[keyName(press)] ?? {
		type: "search-key",
		press
	};
}
//#endregion
//#region examples/claude-sessions/views/sidebar.ts
function fmtSize(n) {
	if (n < 1024) return `${n}B`;
	if (n < 1048576) return `${(n / 1024).toFixed(0)}K`;
	return `${(n / 1024 / 1024).toFixed(1)}M`;
}
function fmtMtime(d) {
	const min = (Date.now() - d.getTime()) / 1e3 / 60;
	if (min < 60) return `${Math.round(min)}m ago`;
	const h = min / 60;
	if (h < 24) return `${Math.round(h)}h ago`;
	const days = h / 24;
	if (days < 30) return `${Math.round(days)}d ago`;
	return d.toISOString().slice(0, 10);
}
function buildSidebar(state, viewport, focused) {
	const project = state.projects[state.selectedProjectIndex];
	let rootLabel = new RichText(state.sidebarLevel === "project" ? "Projects" : project?.displayName ?? "?", {
		end: "",
		noWrap: true,
		overflow: "ellipsis"
	});
	rootLabel = rootLabel.stylize("bold white");
	const tree = new Tree(rootLabel, { guideStyle: "dim" });
	if (state.sidebarLevel === "project") state.projects.forEach((p, i) => {
		const isSel = i === state.selectedProjectIndex;
		let label = new RichText(`${p.displayName}  (${p.sessions.length})`, {
			end: "",
			noWrap: true,
			overflow: "ellipsis"
		});
		if (isSel) label = label.stylize("reverse bold");
		else label = label.stylize("white");
		tree.add(label);
	});
	else (project?.sessions ?? []).forEach((s, i) => {
		const isSel = i === state.selectedSessionIndex;
		const titleText = s.title ?? s.fileName.slice(0, 8);
		const meta = `${fmtSize(s.size)} · ${fmtMtime(s.mtime)}`;
		let label = new RichText(`${titleText}  `, {
			end: "",
			noWrap: true,
			overflow: "ellipsis"
		});
		label = label.append(meta, "dim");
		if (isSel) label = label.stylize("reverse bold", 0, titleText.length);
		tree.add(label);
	});
	const selectedLine = 1 + (state.sidebarLevel === "project" ? state.selectedProjectIndex : state.selectedSessionIndex);
	const shown = viewport.showing(tree, {
		start: selectedLine - 1,
		end: selectedLine + 2
	});
	const titlePrefix = focused ? "▸ " : "";
	const title = state.sidebarLevel === "project" ? `${titlePrefix}Projects (${state.projects.length})` : `${titlePrefix}Sessions (${project?.sessions.length ?? 0})`;
	return new Panel(shown, {
		title,
		borderStyle: focused ? "bold cyan" : "dim cyan",
		padding: [0, 1]
	});
}
//#endregion
//#region examples/claude-sessions/views/block-renderers/_common.ts
/**
* Shared helpers for block renderers: timestamp formatting, selection
* border-style helpers, text truncation, emoji, markup, highlighting.
*/
var iso8601 = new ISO8601Highlighter();
/**
* Render a timestamp's `HH:MM:SS` — or, for a string too short to hold one,
* its first 19 characters — as a highlighted RichText. Exercises
* ISO8601Highlighter, which colors a string only when the whole of it is one
* ISO 8601 value.
*/
function styledTimestamp(iso) {
	if (!iso) return new RichText("", { end: "" });
	let text = new RichText(iso.slice(11, 19) || iso.slice(0, 19), { end: "" });
	text = iso8601.highlight(text);
	return text;
}
function truncate(text, maxLines) {
	const lines = text.split("\n");
	if (lines.length <= maxLines) return text;
	return lines.slice(0, maxLines).join("\n") + `\n… (${lines.length - maxLines} more lines, press 'e' to expand)`;
}
function borderFor(baseColor, isSelected) {
	return isSelected ? `bold ${baseColor}` : baseColor;
}
/** Process emoji shortcodes in a string. Exercises emojiReplace + EMOJI table. */
function emoji(text) {
	return emojiReplace(text);
}
/** Build styled text via markup syntax. Exercises renderMarkup + Tag parser. */
function markup(src) {
	return renderMarkup(src);
}
/**
* Highlight search query matches in a RichText via RegexHighlighter with a
* literal (non-namespace) baseStyle. This exercises the fix where baseStyle
* without a trailing "." is applied directly instead of being concatenated
* with the named group.
*/
function highlightSearch(text, query) {
	if (!query) return text;
	const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	class SearchHighlighter extends RegexHighlighter {
		static baseStyle = "bold on yellow";
		static highlights = [new RegExp(`(?<match>${escaped})`, "gi")];
	}
	return new SearchHighlighter().highlight(text);
}
//#endregion
//#region examples/claude-sessions/views/block-renderers/human.ts
var PREVIEW_LINES$2 = 12;
function renderHuman(block, opts) {
	const text = opts.isExpanded ? block.text : truncate(block.text, PREVIEW_LINES$2);
	let body = new RichText(text, { end: "" });
	if (block.isMeta) body = body.stylize("dim italic");
	body = highlightSearch(body, opts.searchQuery);
	const kind = block.isMeta ? emoji(":gear: meta") : emoji(":person: user");
	let title = new RichText(`${kind}  `, { end: "" });
	title = title.append(styledTimestamp(block.timestamp));
	return new Panel(body, {
		title,
		borderStyle: borderFor("cyan", opts.isSelected),
		padding: [0, 1]
	});
}
//#endregion
//#region examples/claude-sessions/views/block-renderers/assistant.ts
var PREVIEW_LINES$1 = 25;
function renderAssistant(block, opts) {
	const text = opts.isExpanded ? block.text : truncate(block.text, PREVIEW_LINES$1);
	let body;
	try {
		body = new Markdown(text);
	} catch {
		let rt = new RichText(text, { end: "" });
		rt = highlightSearch(rt, opts.searchQuery);
		body = rt;
	}
	body = new Padding(body, [1, 0]);
	const tokenCounts = `${block.inputTokens ?? "—"}↑ ${block.outputTokens ?? "—"}↓`;
	let title = new RichText(`${emoji(":sparkles:")} ${block.model}  `, { end: "" });
	title = title.append(styledTimestamp(block.timestamp));
	title = title.append(`  ·  ${tokenCounts}`);
	return new Panel(body, {
		title,
		borderStyle: borderFor("blue", opts.isSelected),
		padding: [0, 1]
	});
}
//#endregion
//#region examples/claude-sessions/views/block-renderers/tool-call.ts
var RESULT_PREVIEW_LINES = 12;
var INPUT_PREVIEW_LINES = 8;
function summarizeInput(toolName, input) {
	if (input === null || input === void 0) return "";
	if (typeof input !== "object") return String(input);
	const obj = input;
	switch (toolName) {
		case "Bash": return `$ ${String(obj["command"] ?? "")}`;
		case "Read": return `${emoji(":book:")} ${String(obj["file_path"] ?? "")}`;
		case "Write": return `${emoji(":memo:")} ${String(obj["file_path"] ?? "")}`;
		case "Edit": return `${emoji(":memo:")} ${String(obj["file_path"] ?? "")}`;
		case "Glob": return `${emoji(":magnifying_glass:")} ${String(obj["pattern"] ?? "")}`;
		case "Grep": return `${emoji(":magnifying_glass:")} ${String(obj["pattern"] ?? "")}` + (obj["path"] ? `  in ${String(obj["path"])}` : "");
		case "WebFetch": return `${emoji(":globe:")} ${String(obj["url"] ?? "")}`;
		case "WebSearch": return `${emoji(":magnifying_glass:")} ${String(obj["query"] ?? "")}`;
		default: return JSON.stringify(input, null, 2);
	}
}
function renderToolCall(block, opts) {
	const baseColor = block.isError ? "red" : "yellow";
	const inputSummary = summarizeInput(block.toolName, block.input);
	const inputDisplay = opts.isExpanded ? inputSummary : truncate(inputSummary, INPUT_PREVIEW_LINES);
	let inputRenderable;
	if (block.toolName === "Bash") inputRenderable = new Syntax(inputDisplay, "bash");
	else {
		let rt = new RichText(inputDisplay, { end: "" });
		rt = highlightSearch(rt, opts.searchQuery);
		inputRenderable = rt;
	}
	const items = [inputRenderable];
	if (opts.isExpanded && block.input && typeof block.input === "object") {
		const input = block.input;
		if (block.toolName === "Edit" && "old_string" in input && "new_string" in input) {
			for (const [prefix, change, style] of [[
				"−",
				input.old_string,
				"red"
			], [
				"+",
				input.new_string,
				"green"
			]]) if (typeof change === "string") items.push(highlightSearch(new RichText(change.split("\n").map((s) => `${prefix} ${s}`).join("\n"), { style }), opts.searchQuery));
		} else if (block.toolName === "Write" && "content" in input && typeof input.content === "string") items.push(highlightSearch(new RichText(input.content), opts.searchQuery));
	}
	if (block.hasResult) {
		items.push(new Rule("[dim]result", { style: "dim" }));
		const resultDisplay = opts.isExpanded ? block.result : truncate(block.result, RESULT_PREVIEW_LINES);
		let resultText = new RichText(resultDisplay || "(empty)", { end: "" });
		if (block.isError) resultText = resultText.stylize("red");
		resultText = highlightSearch(resultText, opts.searchQuery);
		items.push(resultText);
	} else items.push(new Rule("[dim red]no result", { style: "dim red" }));
	const body = new Group(...items);
	const errorTag = block.isError ? `  ${emoji(":warning:")} ERROR` : "";
	let title = new RichText(`${emoji(":gear:")} ${block.toolName}  `, { end: "" });
	title = title.append(styledTimestamp(block.timestamp));
	title = title.append(errorTag);
	return new Panel(body, {
		title,
		borderStyle: borderFor(baseColor, opts.isSelected),
		padding: [0, 1]
	});
}
//#endregion
//#region examples/claude-sessions/views/block-renderers/subagent.ts
var PREVIEW_LINES = 6;
function renderSubagent(block, opts) {
	const items = [];
	if (block.description) {
		let desc = new RichText(block.description, { end: "" });
		desc = desc.stylize("italic");
		desc = highlightSearch(desc, opts.searchQuery);
		items.push(desc);
	}
	const promptDisplay = opts.isExpanded ? block.prompt : truncate(block.prompt, PREVIEW_LINES);
	let promptText = new RichText(promptDisplay, { end: "" });
	promptText = highlightSearch(promptText, opts.searchQuery);
	items.push(promptText);
	if (block.hasResult) {
		items.push(new Rule("[dim magenta]result", { style: "dim magenta" }));
		const resultDisplay = opts.isExpanded ? block.resultText : truncate(block.resultText, PREVIEW_LINES);
		let resultText = new RichText(resultDisplay || "(empty)", { end: "" });
		resultText = highlightSearch(resultText, opts.searchQuery);
		items.push(resultText);
	} else items.push(new Rule("[dim red]no result", { style: "dim red" }));
	const body = new Group(...items);
	let title = new RichText(`${emoji(":robot:")} subagent: ${block.subagentType}  `, { end: "" });
	title = title.append(styledTimestamp(block.timestamp));
	return new Panel(body, {
		title,
		borderStyle: borderFor("magenta", opts.isSelected),
		padding: [0, 1]
	});
}
//#endregion
//#region examples/claude-sessions/views/block-renderers/system-event.ts
var TEXT_PREVIEW_LINES = 3;
function formatDuration(ms) {
	const s = Math.round(ms / 1e3);
	if (s < 60) return `${s}s`;
	const m = Math.floor(s / 60);
	const rs = s % 60;
	if (m < 60) return `${m}m ${rs}s`;
	return `${Math.floor(m / 60)}h ${m % 60}m`;
}
/** A rule naming what happened and how long it took, over the text the record carries. */
function renderSystem(block, opts) {
	const icon = block.subtype === "turn_duration" ? emoji(":hourglass:") : emoji(":black_circle:");
	const style = opts.isSelected ? "bold white" : "dim white";
	const duration = block.durationMs === null ? "" : ` · ${formatDuration(block.durationMs)}`;
	let title = new RichText(`${icon} ${block.label}${duration}`, { style });
	title = highlightSearch(title, opts.searchQuery);
	const rule = new Align(new Rule(title, {
		style,
		characters: "─"
	}), "center");
	let text = decodeAnsi(opts.isExpanded ? block.text : truncate(block.text, TEXT_PREVIEW_LINES), {
		style,
		end: ""
	});
	text = highlightSearch(text, opts.searchQuery);
	return new Group(rule, ...block.text === "" ? [] : [text]);
}
//#endregion
//#region examples/claude-sessions/views/block-renderers/record.ts
/** A hidden record, out of the conversation's way: a rule naming its type. Its raw view has the rest. */
function renderRecord(block, opts) {
	const style = opts.isSelected ? "bold white" : "dim white";
	return new Rule(new RichText(block.recordType, { style }), {
		style,
		characters: "┄"
	});
}
//#endregion
//#region examples/claude-sessions/views/block-renderers/error.ts
function renderError(block, opts) {
	let body;
	if (block.text.includes("\n    at ")) {
		const err = new Error(block.text.split("\n")[0]);
		err.stack = block.text;
		body = new Traceback(err);
	} else {
		let text = new RichText(block.text, { end: "" });
		text = text.stylize("red");
		body = text;
	}
	let title = new RichText(`${emoji(":cross_mark:")} ${block.errorType}  `, { end: "" });
	title = title.append(styledTimestamp(block.timestamp));
	return new Panel(body, {
		title,
		borderStyle: borderFor("red", opts.isSelected),
		padding: [0, 1]
	});
}
//#endregion
//#region examples/claude-sessions/views/block-renderers/raw.ts
function renderRaw(block, opts) {
	const pretty = new Pretty(block.source.length === 1 ? block.source[0].parsed : block.source.map((line) => line.parsed), {
		indent: 2,
		expandAll: true,
		maxString: 500
	});
	let title = new RichText(`{ } ${block.kind}  `, { end: "" });
	title = title.append(styledTimestamp(block.timestamp));
	title = title.append("  [raw]");
	return new Panel(pretty, {
		title,
		borderStyle: borderFor("white", opts.isSelected),
		padding: [0, 1]
	});
}
//#endregion
//#region examples/claude-sessions/views/block-renderers/index.ts
function renderBlock(block, opts) {
	if (opts.viewMode === "raw") return renderRaw(block, opts);
	switch (block.kind) {
		case "human": return renderHuman(block, opts);
		case "assistant": return renderAssistant(block, opts);
		case "tool-call": return renderToolCall(block, opts);
		case "subagent": return renderSubagent(block, opts);
		case "system": return renderSystem(block, opts);
		case "record": return renderRecord(block, opts);
		case "error": return renderError(block, opts);
	}
}
//#endregion
//#region examples/claude-sessions/views/global-results.ts
/**
* Global search results pane. Replaces the viewer when search.mode is
* "results-global". Renders hits as a scrollable list with selection
* highlight, scroll-to-cursor, and a summary header.
*/
function buildHitLine(hit, isSelected, query) {
	let header = new RichText("", {
		end: "",
		noWrap: true,
		overflow: "ellipsis"
	});
	const prefix = isSelected ? "▶ " : "  ";
	header = header.append(prefix, isSelected ? "bold yellow" : "dim");
	const loc = `${hit.projectDisplayName} · ${hit.sessionLabel}:${hit.lineNumber}`;
	header = header.append(loc, isSelected ? "bold cyan" : "cyan");
	header = header.append("\n    ", "dim");
	let snippetText = new RichText(hit.snippet, { end: "" });
	if (!isSelected) snippetText = snippetText.stylize("dim");
	snippetText = highlightSearch(snippetText, query);
	header = header.append(snippetText);
	return header;
}
function hitItems(state) {
	const { globalHits, globalCursor, query } = state.search;
	if (globalHits.length === 0) {
		let empty = new RichText(`No results for "${query}"`, { end: "" });
		empty = empty.stylize("dim italic");
		return [empty];
	}
	return globalHits.map((hit, i) => buildHitLine(hit, i === globalCursor, query));
}
function buildGlobalResults(state, viewport, focused) {
	const total = state.search.globalHits.length;
	const cursor = total > 0 ? state.search.globalCursor + 1 : 0;
	const title = `${focused ? "▸ " : ""}Global Results: "${state.search.query}"  ${cursor}/${total}`;
	return new Panel(new ListView(viewport, hitItems(state), state.search.globalCursor, { gap: 1 }), {
		title: new RichText(title),
		borderStyle: focused ? "bold yellow" : "dim yellow",
		padding: [0, 1]
	});
}
//#endregion
//#region examples/claude-sessions/views/viewer.ts
/**
* Viewer pane: renders Block[] vertically, scrolled to keep the selected
* block in view.
*/
function blockItems(state) {
	if (state.blocks.length === 0) {
		let empty = new RichText("(no session loaded — pick one in the sidebar)", { end: "" });
		empty = empty.stylize("dim italic");
		return [empty];
	}
	const searchQuery = state.search.mode === "results-local" ? state.search.query : void 0;
	return state.blocks.map((block, i) => renderBlock(block, {
		isSelected: i === state.selectedBlockIndex,
		isExpanded: state.expanded.has(i),
		viewMode: state.viewMode,
		searchQuery
	}));
}
function buildViewer(state, view, focused) {
	if (state.search.mode === "results-global") return buildGlobalResults(state, view.results.of(state.search.query), focused);
	const focusPrefix = focused ? "▸ " : "";
	const stackDepth = state.sessionStack.length;
	const depthTag = stackDepth > 0 ? ` (depth ${stackDepth})` : "";
	const sessionName = state.loadedSessionPath ? state.loadedSessionPath.split("/").pop() ?? "session" : "Viewer";
	const blockInfo = state.blocks.length > 0 ? `  ${state.selectedBlockIndex + 1}/${state.blocks.length}` : "";
	const modeTag = state.viewMode === "raw" ? "  [raw]" : "";
	const hiddenTag = state.showHidden ? "  [+hidden]" : "";
	return new Panel(new ListView(view.viewer.of(state.loadedSessionPath ?? ""), blockItems(state), state.selectedBlockIndex, { gap: 1 }), {
		title: new RichText(`${focusPrefix}${sessionName}${blockInfo}${depthTag}${modeTag}${hiddenTag}`),
		borderStyle: focused ? "bold green" : "dim green",
		padding: [0, 1]
	});
}
//#endregion
//#region examples/claude-sessions/views/search-bar.ts
/**
* Renders the active search status as a single line. Always returns a
* renderable (even an empty spacer) so the layout doesn't branch on visibility.
*/
function buildSearchBar(state) {
	let text = new RichText("", { end: "" });
	const s = state.search;
	const scopePrefix = (mode) => {
		if (mode === "typing-local" || mode === "results-local") return [" /", "local"];
		if (mode === "typing-global" || mode === "results-global") return [" S", "global"];
		return [" ", ""];
	};
	switch (s.mode) {
		case "off":
			text = text.append(" ");
			return text;
		case "typing-local":
		case "typing-global": {
			const [sigil, label] = scopePrefix(s.mode);
			const query = s.query;
			const line = (marked) => {
				let out = new RichText("", { end: "" });
				out = out.append(`${sigil} `, "bold yellow on black");
				out = out.append(`${label}: `, "dim yellow on black");
				out = out.append(query, "white on black");
				if (marked) out = out.append(" ", Style.parse("on black").asTextEnd.withCaret(caretMark("bar")));
				else out = out.append("█", Style.parse("bold yellow on black").asTextEnd);
				out = out.append("    [⏎] search  [esc] cancel", "dim");
				return out;
			};
			const marked = line(true);
			const drawn = line(false);
			return {
				render: (options) => render(options.caret === true ? marked : drawn, options),
				measure: (options) => Measurement.get(options, options.caret === true ? marked : drawn)
			};
		}
		case "results-local": {
			const total = s.matches.length;
			const cur = total > 0 ? s.cursor + 1 : 0;
			text = text.append(" / ", "bold yellow on black");
			text = text.append("local: ", "dim yellow on black");
			text = text.append(s.query, "white on black");
			text = text.append(`  ${cur}/${total}`, "yellow");
			text = text.append("    [n] next  [N] prev  [esc] exit", "dim");
			return text;
		}
		case "results-global": {
			const total = s.globalHits.length;
			const cur = total > 0 ? s.globalCursor + 1 : 0;
			text = text.append(" S ", "bold yellow on black");
			text = text.append("global: ", "dim yellow on black");
			text = text.append(s.query, "white on black");
			text = text.append(`  ${cur}/${total}`, "yellow");
			text = text.append("    [⏎] open  [↑↓] move  [esc] exit", "dim");
			return text;
		}
	}
}
//#endregion
//#region examples/claude-sessions/views/status-bar.ts
var SIDEBAR_HINTS = [
	{
		key: "↑↓/jk",
		label: "move"
	},
	{
		key: "→/⏎",
		label: "open"
	},
	{
		key: "←",
		label: "back"
	},
	{
		key: "tab",
		label: "focus"
	},
	{
		key: "q",
		label: "quit"
	},
	{
		key: "\\",
		label: "hide"
	},
	{
		key: "S",
		label: "search all"
	},
	{
		key: "^z",
		label: "suspend"
	}
];
var VIEWER_HINTS = [
	{
		key: "↑↓/jk",
		label: "block"
	},
	{
		key: "⏎",
		label: "drill"
	},
	{
		key: "u",
		label: "back"
	},
	{
		key: "tab",
		label: "focus"
	},
	{
		key: "q",
		label: "quit"
	},
	{
		key: "/",
		label: "find"
	},
	{
		key: "n/N",
		label: "next/prev"
	},
	{
		key: "g/G",
		label: "top/bot"
	},
	{
		key: "e",
		label: "expand"
	},
	{
		key: "v",
		label: "raw"
	},
	{
		key: "H",
		label: "hidden"
	},
	{
		key: "p",
		label: "parent"
	},
	{
		key: "S",
		label: "find all"
	},
	{
		key: "^z",
		label: "suspend"
	}
];
var GLOBAL_RESULTS_HINTS = [
	{
		key: "↑↓/jk",
		label: "hit"
	},
	{
		key: "⏎",
		label: "open"
	},
	{
		key: "esc",
		label: "exit"
	},
	{
		key: "q",
		label: "quit"
	}
];
/**
* One row of hints, as many as fit the width it is drawn at. The hints that
* do not fit are counted at its end (`+5 more`), so a narrow terminal shows
* that the bar is cut rather than losing hints without a trace.
*
* [LAW:one-source-of-truth] A bar's width is read off the bar itself, so the
* markup is the only description of its geometry.
* [LAW:dataflow-not-control-flow] Every width takes the same path: the
* longest leading run of hints that fits beside the count of the rest, drawn
* on one row that is cut with an ellipsis when not even the count fits.
*/
var StatusBar = class {
	hints;
	constructor(hints) {
		this.hints = hints;
	}
	render(rawOptions) {
		const options = withCellWidth(rawOptions);
		const shown = Array.from({ length: this.hints.length + 1 }, (_, n) => n).filter((n) => this.bar(n).cellLength <= options.maxWidth).pop() ?? 0;
		let bar = this.bar(shown);
		bar = bar.withFormat({ noWrap: true });
		bar = bar.withFormat({ overflow: "ellipsis" });
		return bar.render(options);
	}
	/** The bar showing the first `shown` hints, and the count of the rest when any are left. */
	bar(shown) {
		const parts = this.hints.slice(0, shown).map((h) => `[bold white on blue]${escapeMarkup(h.key)}[/bold white on blue] [white on blue]${escapeMarkup(h.label)}[/white on blue]`);
		const rest = this.hints.length - shown;
		return markup(`[on blue] ${(rest > 0 ? [...parts, `[italic white on blue]+${rest} more[/italic white on blue]`] : parts).join("  ")} [/on blue]`);
	}
};
/** The status bar for the current focus. */
function buildStatusBar(state) {
	let hints;
	if (state.search.mode === "results-global") hints = GLOBAL_RESULTS_HINTS;
	else if (state.focus === "sidebar") hints = SIDEBAR_HINTS;
	else hints = VIEWER_HINTS;
	return new StatusBar(hints);
}
//#endregion
//#region examples/claude-sessions/views/shell.ts
function buildHeader(state) {
	let src = "[bold white on blue] claude-sessions [/bold white on blue]";
	if (state.sessionStack.length > 0) {
		const parts = [];
		for (const frame of state.sessionStack) parts.push(frame.path.split("/").pop() ?? frame.path);
		if (state.loadedSessionPath) parts.push(state.loadedSessionPath.split("/").pop() ?? state.loadedSessionPath);
		src += `[white on blue] ${escapeMarkup(parts.join("  →  "))} [/white on blue]`;
		src += `[yellow on blue] (depth ${state.sessionStack.length}) [/yellow on blue]`;
	}
	const sub = state.errorMessage ?? state.statusMessage ?? "";
	const subStyle = state.errorMessage ? "white on red" : "white on blue";
	src += `[${subStyle}]${escapeMarkup(sub)}[/${subStyle}]`;
	return markup(src);
}
function sessionsView() {
	return {
		sidebar: new ViewportPerKey(),
		viewer: new ViewportPerKey(),
		results: new ViewportPerKey()
	};
}
function buildShell(state, view, activity) {
	const root = new Layout();
	const header = new Layout(buildHeader(state), {
		size: 1,
		name: "header"
	});
	const body = new Layout(void 0, {
		name: "body",
		ratio: 1
	});
	const searchBar = new Layout(buildSearchBar(state), {
		size: 1,
		name: "search"
	});
	const footer = new Layout(buildStatusBar(state), {
		size: 1,
		name: "footer"
	});
	const viewerPane = new Layout(buildViewer(state, view, state.focus === "viewer"), {
		name: "viewer",
		ratio: 3
	});
	if (state.sidebarVisible) {
		const browserPane = new Layout(buildSidebar(state, view.sidebar.of(sidebarKey(state)), state.focus === "sidebar"), {
			name: "browser",
			ratio: 1,
			minimumSize: 5
		});
		body.splitColumn(browserPane, viewerPane);
	} else body.splitColumn(viewerPane);
	root.splitColumn(header, ...activity ? [new Layout(activity, { size: 4 })] : [], body, searchBar, footer);
	return root;
}
function sidebarKey(state) {
	return state.sidebarLevel === "project" ? "projects" : `sessions:${state.selectedProjectIndex}`;
}
//#endregion
//#region examples/claude-sessions/app.ts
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
function isTyping(state) {
	return state.search.mode === "typing-local" || state.search.mode === "typing-global";
}
/** `open` is polymorphic by focus/context:
*   - sidebar: descend into project/session tree
*   - viewer + global-results: open the selected hit's session
*   - viewer + selected block is subagent: drill into subagent file
*   - viewer otherwise: no-op */
function handleOpen(state) {
	if (state.focus === "sidebar") return descendSidebar(state);
	if (state.search.mode === "results-global") return openSelectedGlobalHit(state);
	if (selectedBlock(state)?.kind === "subagent") return drillIntoSelected(state);
	return state;
}
function reduce(state, action) {
	switch (action.type) {
		case "move":
			if (state.search.mode === "results-global") return searchNext(state, action.delta);
			return state.focus === "sidebar" ? moveSidebar(state, action.delta) : moveViewer(state, action.delta);
		case "first": return state.focus === "sidebar" ? state : moveViewer(state, -Infinity);
		case "last": return state.focus === "sidebar" ? state : moveViewer(state, Infinity);
		case "open": return handleOpen(state);
		case "back": return state.focus === "sidebar" ? ascendSidebar(state) : state;
		case "toggle-sidebar": return toggleSidebar(state);
		case "toggle-focus": return toggleFocus(state);
		case "toggle-view-mode": return state.focus === "viewer" ? toggleViewMode(state) : state;
		case "toggle-expand": return state.focus === "viewer" ? toggleExpand(state) : state;
		case "toggle-hidden": return state.focus === "viewer" ? toggleHidden(state) : state;
		case "jump-parent": return state.focus === "viewer" ? jumpToParent(state) : state;
		case "pop-session": return state.focus === "viewer" ? popSession(state) : state;
		case "search-enter": return state.focus === "viewer" ? searchEnter(state) : state;
		case "global-search-enter": return globalSearchEnter(state);
		case "search-next": return searchNext(state, 1);
		case "search-prev": return searchNext(state, -1);
		case "search-exit":
			if (state.search.mode !== "off") return searchExit(state);
			return {
				...state,
				statusMessage: "(press q to quit)"
			};
		case "search-key": return reduceSearchTyping(state, action.press);
		case "suspend":
		case "quit":
		case "none": return state;
	}
}
function reduceSearchTyping(state, press) {
	switch (keyName(press)) {
		case "enter": return searchSubmit(state);
		case "escape": return searchExit(state);
		case "backspace": return searchBackspace(state);
	}
	return press.ctrl || press.meta || press.character === "" ? state : searchType(state, press.character);
}
function run(host, fs, options = {}) {
	if (!host.isTTY) throw new Error("claude-sessions requires an interactive TTY");
	let state = initialState(fs);
	if (options.sample) state = openSelectedSession(state);
	const view = sessionsView();
	let playback;
	let speed = 1;
	let handoff;
	let saved = "";
	let blocks = state.blocks;
	let analysis = review(blocks, state.rawLines);
	const inSession = () => state.blocks.length > 0 && state.search.mode !== "results-global";
	const draw = () => {
		const { cols, rows } = host.size();
		if (handoff !== void 0) return new Group(new RichText(" SESSION HANDOFF ", { style: "bold white on #6541c9" }), new RichText(saved || ` ↑↓ scroll   x return${options.save ? "   w save report" : ""}`), ...analysis.summary.slice(handoff, handoff + Math.max(1, rows - 2)).map((s) => new RichText(s, {
			noWrap: true,
			overflow: "ellipsis"
		})));
		return buildShell(state, view, inSession() && rows >= 16 ? timeline(state, analysis.stats, cols, playback ? speed : 0, !!options.sample) : void 0);
	};
	const app = new App({
		host,
		surface: "alternate",
		autoRefresh: false,
		view: draw
	});
	function update(next) {
		state = next;
		if (state.blocks !== blocks) {
			blocks = state.blocks;
			analysis = review(blocks, state.rawLines);
		}
		app.refresh();
	}
	function pause() {
		playback?.();
		playback = void 0;
	}
	function play() {
		if (state.selectedBlockIndex === blocks.length - 1) update(moveViewer(state, -Infinity));
		playback = app.clock.every(frameRate(speed), () => {
			update(moveViewer(state, 1));
			if (state.selectedBlockIndex === blocks.length - 1) pause();
		});
		app.refresh();
	}
	app.onMouse((event) => {
		const { cols, rows } = host.size();
		if (event.type !== "mouse_down" || event.y !== 2 || rows < 16 || !inSession() || handoff !== void 0 || isTyping(state)) return;
		const cells = stripWidth(cols, blocks.length);
		const x = event.x - 2;
		if (x < 0 || x >= cells) return;
		pause();
		const { start, end } = timelineCell(x, blocks.length, cells);
		const index = analysis.failures.find((i) => i >= start && i < end) ?? start;
		update({
			...searchExit(state),
			focus: "viewer",
			selectedBlockIndex: index
		});
	});
	app.onKey((press) => {
		const key = keyName(press);
		const action = (isTyping(state) ? lookupTyping : lookup)(press);
		const playing = !!playback;
		pause();
		if (playing) app.refresh();
		if (action.type === "suspend") return void app.suspend();
		if (handoff !== void 0) {
			if (key === "q") return app.stop();
			if (key === "x" || key === "escape") handoff = void 0;
			else if (key === "w" && options.save) try {
				saved = ` Saved ${options.save(analysis.summary.join("\n") + "\n")}    x return`;
			} catch (error) {
				saved = String(error);
			}
			else if ([
				"down",
				"j",
				"up",
				"k"
			].includes(key)) handoff = Math.max(0, Math.min(analysis.summary.length - 1, handoff + (key === "down" || key === "j" ? 1 : -1)));
			return app.refresh();
		}
		if (state.focus === "viewer" && !isTyping(state) && inSession()) {
			if (key === "[" || key === "]") {
				view.viewer.of(state.loadedSessionPath).scrollBy(key === "]" ? 4 : -4);
				return app.refresh();
			}
			if (key === "space" || key === "+") {
				if (key === "+") speed = speed === 4 ? 1 : speed * 2;
				if (!playing || key === "+") play();
				return;
			}
			if (key === "f") {
				const index = analysis.failures.find((i) => i > state.selectedBlockIndex) ?? analysis.failures[0];
				if (index === void 0) return update({
					...state,
					statusMessage: "No failures recorded"
				});
				const failure = blocks[index];
				const event = failure.kind === "error" ? "API error" : "Failed result";
				return update({
					...searchExit(state),
					selectedBlockIndex: index,
					statusMessage: `${event} at line ${failure.source.at(-1).lineNumber}`
				});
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
	app.onPaste((text) => {
		const next = searchType(state, text.replace(/\r?\n$/, "").replace(/[\x00-\x1f\x7f-\x9f]+/g, " "));
		if (next === state) return;
		state = next;
		app.refresh();
	});
	return {
		done: app.run().finally(pause),
		stop: () => app.stop()
	};
}
//#endregion
//#region examples/claude-sessions/node.ts
installTraceback();
var fs = new NodeFileSystem();
var file = process.argv[2];
if (file) {
	const { lines, skipped } = loadSession(fs, file);
	const blocks = parseBlocks(lines);
	if (!blocks.some((block) => block.kind !== "error" || failed(block))) throw new Error("No Claude conversation records found");
	process.stdout.write([`${skipped} malformed lines skipped`, ...review(blocks, lines).summary].join("\n") + "\n");
} else await run(new NodeTerminalHost(), fs, { save(summary) {
	const path = `handoff-${Date.now()}.txt`;
	writeFileSync(path, summary, {
		flag: "wx",
		mode: 384
	});
	return path;
} }).done;
//#endregion
