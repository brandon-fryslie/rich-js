import { readFileSync } from "node:fs";
import { Console, Group, Panel, RichText, Table } from "@promptctl/rich-js";
import { App, keyName } from "@promptctl/rich-js/host";
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";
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
	return {
		line,
		route,
		status,
		ms
	};
}
function readLog(text) {
	const requests = [];
	let skipped = 0;
	for (const [i, line] of text.split("\n").entries()) {
		if (!line.trim()) continue;
		let value;
		try {
			value = JSON.parse(line);
		} catch {
			skipped++;
			continue;
		}
		const row = request(value, i + 1);
		if (row) requests.push(row);
		else skipped++;
	}
	if (!requests.length) throw new Error(`No valid requests (${skipped} skipped). Expected JSON lines with route, status and ms.`);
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
function analyze(text) {
	const { requests, skipped } = readLog(text);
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
//#region examples/request-inspector/report.ts
var aqua = "#16b8af";
var coral = "#f05d62";
var iris = "#9172ed";
var milliseconds = (ms) => `${Math.round(ms)} ms`;
function summary(report) {
	return RichText.assemble([
		[" REQUESTS ", "bold white on #6541c9"],
		[`  ${report.total} total   ${report.routes.length} ${report.routes.length === 1 ? "route" : "routes"}`, "bold"],
		[`   ${report.skipped} skipped`, report.skipped ? coral : "dim"]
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
function chart(row, width) {
	const colors = [
		aqua,
		"#329ee8",
		"#7063ed",
		"#b05be3",
		"#ed609e",
		"#ff8155"
	];
	const peak = row.slowest[0].ms;
	const columns = Math.min(width, row.rows.length);
	const peaks = Array(columns).fill(0);
	row.rows.forEach(({ ms }, i) => {
		const x = Math.floor(i * columns / row.rows.length);
		peaks[x] = Math.max(peaks[x], ms);
	});
	const lines = colors.map((color, y) => {
		const level = peaks.map((ms) => peak ? Math.round(ms / peak * colors.length * 8) - y * 8 : 0);
		return RichText.assemble([[milliseconds(peak * (y + 1) / colors.length).padStart(9) + "  ", "dim"], ...level.map((n) => new RichText(n <= 0 ? "·" : " ▁▂▃▄▅▆▇█"[Math.min(8, n)], { style: n <= 0 ? "dim" : color }))]);
	});
	return new Panel(new Group(...lines.reverse()), {
		title: "Peak latency  /  file order →",
		borderStyle: iris
	});
}
function inspect(report, index, errors, cols, rows) {
	const selected = report.routes[index];
	const count = Math.max(1, Math.min(6, rows - 17));
	const start = Math.floor(index / count) * count;
	const lines = (errors ? selected.failures : selected.slowest).slice(0, 3).map((r) => RichText.assemble([
		[`line ${r.line}  `, "dim"],
		[`${r.status}  `, r.status >= 500 ? coral : aqua],
		[milliseconds(r.ms), "bold"]
	]));
	return new Group(summary(report), ranking(report.routes.slice(start, start + count), selected), new RichText(` ${index + 1}/${report.routes.length}  ${selected.route}`, {
		style: "bold",
		noWrap: true,
		overflow: "ellipsis"
	}), ...rows >= 19 && cols >= 44 ? [chart(selected, cols - 16)] : [], new RichText(errors ? " Server errors · slowest first" : " Slowest requests", { style: "bold" }), ...lines.length ? lines : [new RichText(" No 5xx responses")], new RichText(" ↑ ↓ route   e toggle 5xx   q quit", { style: iris }));
}
//#endregion
//#region examples/request-inspector/app.ts
async function run(text) {
	const report = analyze(text);
	const host = new NodeTerminalHost();
	if (!host.isTTY) {
		new Console({ colorSystem: null }).print(new Group(summary(report), ranking(report.routes)));
		return;
	}
	let index = 0;
	let errors = false;
	const app = new App({
		host,
		surface: "alternate",
		quitKeys: ["q", "ctrl+c"],
		view: () => {
			const { cols, rows } = host.size();
			return inspect(report, index, errors, cols, rows);
		}
	});
	app.onKey((press) => {
		const key = keyName(press);
		if (key === "e") errors = !errors;
		else if (key === "down" || key === "j") index = (index + 1) % report.routes.length;
		else if (key === "up" || key === "k") index = (index + report.routes.length - 1) % report.routes.length;
		else return;
		app.refresh();
	});
	await app.run();
}
//#endregion
//#region examples/request-inspector/sample.ts
var routes = [
	"/checkout",
	"/search",
	"/products",
	"/auth/session",
	"/health"
];
var sample = Array.from({ length: 144 }, (_, i) => routes.map((route, j) => {
	const spike = j === 0 ? 820 * Math.exp(-(((i - 78) / 14) ** 2)) + 470 * Math.exp(-(((i - 33) / 7) ** 2)) : 0;
	const ms = Math.round(12 + (4 - j) * (26 + 14 * Math.sin(i / 3 + j) + 9 * Math.cos(i * 13)) + spike);
	return JSON.stringify({
		route,
		ms,
		status: ms > 650 && i % 3 === 0 ? 503 : 200
	});
}).join("\n")).join("\n");
//#endregion
//#region examples/request-inspector/node.ts
try {
	const path = process.argv[2];
	await run(path === void 0 ? sample : readFileSync(path === "-" ? 0 : path, "utf8"));
} catch (error) {
	process.stderr.write(`request-inspector: ${error instanceof Error ? error.message : String(error)}\n`);
	process.exitCode = 1;
}
//#endregion
