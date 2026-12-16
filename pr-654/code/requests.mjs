import { readFileSync } from "node:fs";
import { open, stat } from "node:fs/promises";
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";
import { once } from "node:events";
import { Console, Group, Panel, RichText, Table, frameRate, renderToString } from "@promptctl/rich-js";
import { App, keyName } from "@promptctl/rich-js/host";
//#region examples/request-inspector/log.ts
function request(value, line) {
	if (!value || typeof value !== "object" || !("status" in value)) return;
	const { status } = value;
	if (typeof status !== "number" || !Number.isInteger(status) || status < 100 || status > 599) return;
	const path = "route" in value ? value.route : "request" in value && value.request && typeof value.request === "object" && "uri" in value.request ? value.request.uri : void 0;
	const ms = "ms" in value ? value.ms : "duration" in value && typeof value.duration === "number" ? value.duration * 1e3 : void 0;
	if (typeof path !== "string" || typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return;
	const route = path.split(/[?#]/, 1)[0].trim();
	if (!route.startsWith("/") || route.startsWith("//") || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(route)) return;
	const tag = (v) => typeof v === "string" && /^[\w.:/-]{1,80}$/.test(v) ? v : void 0;
	return {
		line,
		route,
		status,
		ms,
		id: tag("requestId" in value ? value.requestId : void 0),
		service: tag("service" in value ? value.service : void 0),
		error: tag("error" in value ? value.error : void 0)
	};
}
function batch(lines, offset) {
	const requests = [];
	let skipped = 0;
	for (const [i, line] of lines.entries()) {
		if (!line.trim()) continue;
		let value;
		try {
			value = JSON.parse(line);
		} catch {
			skipped++;
			continue;
		}
		const row = request(value, offset + i + 1);
		if (row) requests.push(row);
		else skipped++;
	}
	return {
		requests,
		skipped
	};
}
function summarize(route, rows) {
	const slowest = [...rows].sort((a, b) => b.ms - a.ms);
	return {
		route,
		rows,
		slowest,
		failures: slowest.filter((row) => row.status >= 500),
		p95: slowest[rows.length - Math.ceil(rows.length * .95)].ms
	};
}
function groupRequests(requests, skipped) {
	const groups = /* @__PURE__ */ new Map();
	for (const row of requests) {
		const group = groups.get(row.route);
		if (group) group.push(row);
		else groups.set(row.route, [row]);
	}
	const routes = Array.from(groups, ([route, rows]) => summarize(route, rows));
	routes.sort((a, b) => b.p95 - a.p95);
	return {
		routes,
		skipped,
		total: requests.length
	};
}
//#endregion
//#region examples/request-inspector/stream.ts
var RequestWindow = class {
	capacity;
	lines = 0;
	current = {
		rows: [],
		received: 0,
		skipped: 0
	};
	constructor(capacity) {
		this.capacity = capacity;
	}
	get snapshot() {
		return this.current;
	}
	append(lines) {
		const { requests, skipped } = batch(lines, this.lines);
		this.lines += lines.length;
		this.current = {
			received: this.current.received + requests.length,
			skipped: this.current.skipped + skipped,
			rows: this.current.rows.concat(requests).slice(-this.capacity)
		};
		return this.current;
	}
};
function interval(data, range) {
	const { start, end } = range ?? {
		start: 0,
		end: data.rows.length
	};
	const rows = data.rows.slice(start, end);
	const prior = data.rows.slice(Math.max(0, start - rows.length), start);
	return {
		start,
		end,
		report: groupRequests(rows, data.skipped),
		before: groupRequests(prior, 0)
	};
}
function bin(index, size, columns) {
	return Math.floor(index * columns / size);
}
function span(a, b, size, columns) {
	return {
		start: Math.ceil(Math.min(a, b) * size / columns),
		end: Math.ceil((Math.max(a, b) + 1) * size / columns)
	};
}
function extend(anchor, cell) {
	return {
		start: Math.min(anchor.start, cell.start),
		end: Math.max(anchor.end, cell.end)
	};
}
function shift(data, range, direction) {
	const size = data.rows.length;
	const width = range ? range.end - range.start : Math.ceil(size / 6);
	const low = range ? range.start + direction * width : direction < 0 ? size - width : 0;
	const start = Math.max(0, Math.min(size - width, low));
	return {
		start,
		end: start + width
	};
}
var Investigation = class {
	latest;
	cursor = { mode: "live" };
	route;
	ranked;
	offset = 0;
	errors = false;
	constructor(latest) {
		this.latest = latest;
	}
	get data() {
		return this.cursor.mode === "live" ? this.latest() : this.cursor.data;
	}
	get range() {
		return this.cursor.mode === "paused" ? this.cursor.range : void 0;
	}
	get live() {
		return this.cursor.mode === "live";
	}
	selected() {
		const { data, range } = this;
		if (this.ranked?.data !== data || this.ranked.range !== range) this.ranked = {
			data,
			range,
			result: interval(data, range)
		};
		const { result } = this.ranked;
		const { routes } = result.report;
		const index = Math.max(0, routes.findIndex((r) => r.route === this.route));
		const active = routes[index];
		if (this.live && active) this.route = active.route;
		const details = active ? this.errors ? active.failures : active.slowest : [];
		return {
			...result,
			active,
			index,
			details,
			offset: this.offset
		};
	}
	select(range) {
		this.cursor = {
			mode: "paused",
			data: this.data,
			range
		};
		this.offset = 0;
	}
	key(key) {
		const { active, index, details, report } = this.selected();
		if (!active) return false;
		const delta = [
			"left",
			"up",
			"k",
			"["
		].includes(key) ? -1 : 1;
		switch (key) {
			case "space":
				this.cursor = this.live ? {
					mode: "paused",
					data: this.data
				} : { mode: "live" };
				break;
			case "a":
				this.cursor = {
					mode: "paused",
					data: this.data
				};
				break;
			case "[":
			case "]":
				this.select(shift(this.data, this.range, delta));
				break;
			case "p": {
				const peak = this.data.rows.reduce((a, b) => b.ms > a.ms ? b : a);
				const position = this.data.rows.indexOf(peak);
				this.select(span(bin(position, this.data.rows.length, 6), bin(position, this.data.rows.length, 6), this.data.rows.length, 6));
				this.route = peak.route;
				break;
			}
			case "k":
			case "up":
			case "j":
			case "down":
				this.route = report.routes[(index + report.routes.length + delta) % report.routes.length].route;
				break;
			case "e":
				this.errors = !this.errors;
				break;
			case "left":
			case "right":
				if (!details.length) return false;
				if (this.live) this.cursor = {
					mode: "paused",
					data: this.data
				};
				this.offset = (this.offset + details.length + delta) % details.length;
				return true;
			default: return false;
		}
		this.offset = 0;
		return true;
	}
};
//#endregion
//#region examples/request-inspector/report.ts
var aqua = "#16b8af";
var coral = "#f05d62";
var iris = "#9172ed";
var milliseconds = (ms) => `${Math.round(ms)} ms`;
function summary(report) {
	return RichText.assemble([
		[" REQUESTS ", "bold white on #6541c9"],
		[`  ${report.total} total   ${report.routes.length} ${report.routes.length === 1 ? "route" : "routes"}`, "bold"],
		[`   ${report.skipped} skipped in source`, report.skipped ? coral : "dim"]
	]);
}
function ranking(routes, selected) {
	const table = new Table({
		box: null,
		expand: true,
		headerStyle: "dim bold"
	});
	table.addColumn("Route", {
		ratio: 1,
		overflow: selected ? "ellipsis" : "fold",
		noWrap: !!selected
	});
	for (const name of [
		"Count",
		"5xx",
		"P95",
		"Peak"
	]) table.addColumn(name, {
		justify: "right",
		noWrap: true
	});
	for (const row of routes) {
		const active = selected === row;
		table.addRow(new RichText((active ? "▸ " : "  ") + row.route, { style: active ? `bold ${iris}` : "" }), String(row.rows.length), new RichText(String(row.failures.length), { style: row.failures.length ? `bold ${coral}` : "dim" }), milliseconds(row.p95), milliseconds(row.slowest[0].ms));
	}
	return table;
}
var line = (s, style = "") => new RichText(s, {
	style,
	noWrap: true,
	overflow: "ellipsis"
});
var colors = [
	aqua,
	"#329ee8",
	"#7063ed",
	"#b05be3",
	"#ed609e",
	"#ff8155"
];
function plot(cols, rows, size) {
	const limit = Math.max(1, Math.min(6, rows - 21));
	return {
		x: 13,
		y: 4,
		width: Math.max(1, Math.min(cols - 16, size)),
		height: colors.length,
		limit,
		visible: cols >= 44 && rows >= 22
	};
}
function chart(data, columns, range) {
	const peaks = Array(columns).fill(0);
	let peak = 0;
	data.rows.forEach(({ ms }, i) => {
		const x = bin(i, data.rows.length, columns);
		peaks[x] = Math.max(peaks[x], ms);
		peak = Math.max(peak, ms);
	});
	const lines = colors.map((color, y) => RichText.assemble([[milliseconds(peak * ((y + 1) / colors.length)).padStart(9) + "  ", "dim"], ...peaks.map((ms, x) => {
		const n = peak ? Math.round(ms / peak * colors.length * 8) - y * 8 : 0;
		const on = !range || x >= bin(range.start, data.rows.length, columns) && x <= bin(range.end - 1, data.rows.length, columns);
		return new RichText(n <= 0 ? "·" : " ▁▂▃▄▅▆▇█"[Math.min(8, n)], { style: !on ? "dim #848398" : n <= 0 ? "dim" : color });
	})]));
	return new Panel(new Group(...lines.reverse()), {
		title: "Peak latency · arrival order →",
		borderStyle: iris
	});
}
function groups(row) {
	const counts = /* @__PURE__ */ new Map();
	for (const issue of row.failures) {
		const name = issue.error ?? String(issue.status);
		counts.set(name, (counts.get(name) ?? 0) + 1);
	}
	return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, n]) => `${n}× ${name}`).join("   ");
}
function inspect(view, source, cols, rows) {
	const data = view.data;
	const { report, active, index, before, start, end, details, offset } = view.selected();
	const lamps = RichText.assemble([[view.live ? " ● " + source + " " : " Ⅱ PAUSED · " + source.replace(" LIVE", "") + " ", "bold white on #6541c9"], [`  ${data.received} received   ${data.skipped} skipped`, "bold"]]);
	if (!active) return new Group(lamps, line(" Waiting for JSONL requests…    q quit", iris));
	const geom = plot(cols, rows, data.rows.length);
	const newest = data.rows[data.rows.length - 1];
	const first = Math.floor(index / geom.limit) * geom.limit;
	const previous = before.routes.find((r) => r.route === active.route);
	const selected = details[offset];
	const related = selected?.id ? data.rows.filter((r) => r.id === selected.id && r !== selected) : [];
	const compare = previous ? `previous ${milliseconds(previous.p95)} · ${previous.failures.length}/${previous.rows.length} failed` : "no preceding sample";
	const header = view.range ? ` P95 ${milliseconds(active.p95)}  /  ${compare}` : " Drag over a spike or press p to compare with earlier traffic";
	return new Group(lamps, line(` Lines ${data.rows[start].line}–${data.rows[end - 1].line}   ·   ${report.total} requests   ·   ${report.routes.length} routes`, "dim"), line(header, view.range ? "bold" : iris), ...geom.visible ? [chart(data, geom.width, view.range)] : [], ...rows >= 26 ? [line(` Latest   #${newest.line}    ${newest.status}   ${milliseconds(newest.ms)}    ${newest.route}   ${newest.service ?? ""}`, newest.status >= 500 ? coral : aqua)] : [], ranking(report.routes.slice(first, first + geom.limit), active), line(` ${index + 1}/${report.routes.length}  ${active.route}    ${groups(active)}`, "bold"), line(view.errors ? " Server errors · slowest first" : " Slowest requests", "bold"), ...selected ? details.slice(offset, offset + 3).map((r) => RichText.assemble([
		[r === selected ? " ▸ " : "   ", iris],
		[`line ${r.line}  `, "dim"],
		[`${r.status}  `, r.status >= 500 ? coral : aqua],
		[milliseconds(r.ms), "bold"],
		[`  ${r.service ?? ""}  ${r.error ?? ""}`, "dim"]
	])) : [line(" No 5xx responses")], line(selected?.id ? ` ${selected.id}  ${related.map((r) => `→ ${r.route} #${r.line}  ${r.status} ${r.error ?? ""}`).join(" ")}` : " No request ID in this record", aqua), line(" ↑↓ route   ←→ request   e 5xx   p peak   [ ] interval", iris), line(" Space pause/resume   a all   x print report   q quit", iris));
}
function handoff(view, source = "FILE") {
	const { report, active, start, end, details, offset, before } = view.selected();
	if (!active) throw new Error(`No valid requests (${report.skipped} skipped). Expected JSON lines with route, status and ms.`);
	const selected = details[offset];
	const evidence = selected?.id ? view.data.rows.filter((r) => r.id === selected.id) : selected ? [selected] : [];
	return new Group(summary(report), line(`${source} · Lines ${view.data.rows[start].line}–${view.data.rows[end - 1].line} · arrival order`), ranking(report.routes), ...before.total ? [line("Preceding requests", "bold"), ranking(before.routes)] : [], ...evidence.map((r) => new RichText(`#${r.line}  ${r.route}  ${r.status}  ${milliseconds(r.ms)}  ${r.id ?? ""} ${r.service ?? ""} ${r.error ?? ""}`)));
}
var endpoints = [
	["/checkout", "orders"],
	["/search", "catalog"],
	["/products", "catalog"],
	["/auth/session", "identity"]
];
var incidents = [
	0,
	1,
	0,
	3
];
function traffic(tick, injectTimeout = false) {
	const i = tick % 144;
	const failing = incidents[Math.floor(tick / 144) % incidents.length];
	const id = `req-${tick}`;
	const calls = endpoints.map(([route, service], j) => {
		const spike = j === failing ? 820 * Math.exp(-(((i - 78) / 14) ** 2)) + 470 * Math.exp(-(((i - 33) / 7) ** 2)) : 0;
		const timeout = injectTimeout && j === 1 && i % 9 === 0;
		const ms = timeout ? 2500 : Math.round(12 + (4 - j) * (26 + 14 * Math.sin(i / 3 + j) + 9 * Math.cos(i * 13)) + spike);
		const status = timeout ? 504 : ms > 650 && i % 3 === 0 ? 503 : 200;
		return {
			route,
			service,
			ms,
			status,
			requestId: j === failing ? id : `${id}-${j}`,
			error: status === 504 ? "Timeout" : status === 503 ? "Unavailable" : void 0
		};
	});
	const response = calls[failing];
	const pool = {
		route: "/pool/acquire",
		service: "db",
		requestId: id,
		ms: response.status === 200 ? 5 + i % 15 : 40,
		status: response.status,
		error: response.status === 503 ? "PoolFull" : response.error
	};
	const batch = [...calls, pool].map((row) => JSON.stringify(row));
	const first = tick < 144 ? 0 : tick % batch.length;
	return batch.slice(first).concat(batch.slice(0, first));
}
var sample = Array.from({ length: 144 }, (_, i) => traffic(i).join("\n")).join("\n");
//#endregion
//#region examples/request-inspector/app.ts
var capacity = 1440;
async function run(host, feed, source, pull, publish) {
	let shown = feed.snapshot;
	const view = new Investigation(() => shown);
	if (!host.isTTY) {
		host.write(renderToString(handoff(view, source), {
			width: host.size().cols,
			colorSystem: null
		}) + "\n");
		return;
	}
	let print = false;
	const app = new App({
		host,
		surface: "alternate",
		quitKeys: ["q", "ctrl+c"],
		autoRefresh: false,
		view: () => {
			const { cols, rows } = host.size();
			shown = feed.snapshot;
			return inspect(view, source, cols, rows);
		}
	});
	let anchor;
	app.onKey((press) => {
		anchor = void 0;
		const key = keyName(press);
		if (key === "x" && view.data.rows.length) {
			if (publish) return publish(renderToString(handoff(view, source), {
				width: 96,
				colorSystem: null
			}));
			print = true;
			app.stop();
		} else if (view.key(key)) app.refresh();
	});
	app.onMouse((event) => {
		const size = view.data.rows.length;
		const { cols, rows } = host.size();
		const chart = plot(cols, rows, size);
		if (!size || !chart.visible || event.type === "mouse_down") anchor = void 0;
		if (!size || !chart.visible) return;
		const col = event.x - chart.x;
		if (event.type === "mouse_down" && event.button === 0 && col >= 0 && col < chart.width && event.y >= chart.y && event.y < chart.y + chart.height) anchor = span(col, col, size, chart.width);
		if (anchor === void 0) return;
		const end = Math.max(0, Math.min(col, chart.width - 1));
		view.select(extend(anchor, span(end, end, size, chart.width)));
		if (event.type === "mouse_up") anchor = void 0;
		app.refresh();
	});
	const done = app.run();
	const controller = new AbortController();
	let reading;
	const stop = pull && app.clock.every(frameRate(3), () => {
		if (!reading) reading = pull(controller.signal).catch((error) => app.fail(error)).finally(() => {
			reading = void 0;
		});
		if (view.live && shown !== feed.snapshot) app.refresh();
	});
	try {
		await done;
	} finally {
		stop?.();
		controller.abort();
		await reading;
	}
	if (print) host.write(renderToString(handoff(view, source), { width: host.size().cols }) + "\n");
}
function watchSample(host, injectTimeout, publish) {
	const feed = new RequestWindow(capacity);
	feed.append(sample.split("\n"));
	let tick = 144;
	return run(host, feed, "SAMPLE LIVE", async () => {
		feed.append(traffic(tick++, injectTimeout));
	}, publish);
}
//#endregion
//#region examples/request-inspector/input.ts
var Lines = class {
	parts = [];
	length = 0;
	add(bytes) {
		if (!bytes.length) return;
		this.length += bytes.length;
		if (this.length > 1048576) throw new Error("JSONL record exceeds 1 MiB");
		this.parts.push(Buffer.from(bytes));
	}
	take() {
		const row = Buffer.concat(this.parts, this.length).toString("utf8");
		this.parts = [];
		this.length = 0;
		return row;
	}
	read(bytes) {
		const lines = [];
		let start = 0;
		for (let i = bytes.indexOf(10); i !== -1; i = bytes.indexOf(10, start)) {
			this.add(bytes.subarray(start, i));
			lines.push(this.take());
			start = i + 1;
		}
		this.add(bytes.subarray(start));
		return lines;
	}
	end() {
		return this.length ? [this.take()] : [];
	}
};
//#endregion
//#region examples/request-inspector/node.ts
async function follow(path) {
	const feed = new RequestWindow(capacity);
	const input = new Lines();
	if (path === "-") {
		const report = new Investigation(() => feed.snapshot);
		const publish = async (lines) => {
			if (!lines.length) return;
			const data = feed.append(lines);
			const text = data.rows.length ? renderToString(handoff(report, "STREAM"), {
				colorSystem: null,
				width: 96
			}) : `Waiting for requests (${data.skipped} skipped)`;
			if (!process.stdout.write(`${data.received} received\n${text}\n`)) await once(process.stdout, "drain");
		};
		for await (const bytes of process.stdin) await publish(input.read(bytes));
		await publish(input.end());
		if (!feed.snapshot.received) throw new Error("No valid requests in stream");
		return;
	}
	if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Use --follow - for a pipe. Following a file needs a terminal.");
	const fd = await open(path, "r");
	try {
		const opened = await fd.stat();
		if (!opened.isFile()) throw new Error("Expected an append-only file");
		const buffer = Buffer.alloc(131072);
		let position = 0;
		await run(new NodeTerminalHost(), feed, "FILE LIVE", async (signal) => {
			const file = await stat(path);
			if (file.ino !== opened.ino || file.dev !== opened.dev || file.size < position) throw new Error("File was rotated or truncated. Reopen it to start a new investigation.");
			while (position < file.size && !signal.aborted) {
				const { bytesRead } = await fd.read(buffer, 0, Math.min(buffer.length, file.size - position), position);
				if (!bytesRead) throw new Error("Unexpected end of request log. Reopen the file.");
				position += bytesRead;
				const lines = input.read(buffer.subarray(0, bytesRead));
				if (lines.length) feed.append(lines);
			}
		});
	} finally {
		await fd.close();
	}
}
try {
	const [option, file] = process.argv.slice(2);
	if (!option) await watchSample(new NodeTerminalHost(), false);
	else if (option === "--follow") await follow(file ?? "-");
	else {
		const path = option === "--html" ? file : option;
		if (!path) throw new Error("Supply a JSONL file or - for stdin");
		const feed = new RequestWindow(Infinity);
		feed.append(readFileSync(path === "-" ? 0 : path, "utf8").split("\n"));
		if (!feed.snapshot.received) throw new Error(`No valid requests (${feed.snapshot.skipped} skipped)`);
		if (option === "--html") {
			const view = new Investigation(() => feed.snapshot);
			const output = new Console({
				record: true,
				forceTerminal: true,
				file: { write() {} },
				width: 100
			});
			output.print(handoff(view));
			process.stdout.write(output.exportHtml());
		} else await run(new NodeTerminalHost(), feed, "FILE");
	}
} catch (error) {
	process.stderr.write(`request-inspector: ${error instanceof Error ? error.message : String(error)}\n`);
	process.exitCode = 1;
}
//#endregion
