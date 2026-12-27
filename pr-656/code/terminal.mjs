import { Console, Group, Panel, Pretty, RichText } from "@promptctl/rich-js";
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";
import { App, BrowserTerminalHost, askTerminalIdentity, keyName } from "@promptctl/rich-js/host";
//#region examples/terminal-debugger/trace.ts
function routes(features) {
	const path = (layers) => layers.map((l) => l.kind).join(" → ") || "direct";
	return [
		{
			label: `Observed · ${path(features.layers)}`,
			layers: features.layers
		},
		{
			label: "Direct",
			layers: []
		},
		{
			label: "tmux ?",
			layers: [{
				kind: "tmux",
				passthrough: "unknown"
			}]
		},
		{
			label: "tmux on",
			layers: [{
				kind: "tmux",
				passthrough: "declared"
			}]
		}
	];
}
function trace(features, policy) {
	return routes(features).map(({ label, layers }) => {
		const sends = [];
		const probe = new Console({
			environment: { env: {} },
			forceTerminal: true,
			file: { write() {} },
			terminalFeatures: {
				capabilities: features.capabilities,
				policy,
				layers,
				onSend: (s) => sends.push(s)
			}
		});
		probe.notify("Build failed");
		probe.copyToClipboard("report");
		probe.setPointerShape("text");
		probe.requestAttention("bounce");
		probe.mark("prompt");
		probe.setWindowTitle("Build 42");
		return {
			label,
			layers,
			sends
		};
	});
}
function escaped(bytes) {
	return new Pretty(bytes).toText({ maxWidth: 120 }).plain.slice(1, -1).replaceAll("\\u001b", "␛");
}
function layerEvidence(features) {
	return features.layers.map((l) => `${l.kind} ${l.evidence} · passthrough ${l.passthrough}`).join(" → ") || "direct";
}
function report(features, policy, measurements = trace(features, policy)) {
	const terminal = features.capabilities.terminal;
	return [
		`${terminal.name} · ${terminal.evidence} · ${escaped(terminal.source)} · ${policy}`,
		layerEvidence(features),
		...measurements.flatMap(({ label, sends }) => [label, ...sends.map((s) => `  ${s.feature}: ${s.bytes ? escaped(s.bytes) : "skipped"}  ${escaped(s.reason)}`)])
	].join("\n");
}
//#endregion
//#region examples/terminal-debugger/app.ts
var mint = "#16b69e";
var iris = "#9374ed";
var amber = "#ed8157";
var label = (s, style = "") => new RichText(s, {
	style,
	overflow: "ellipsis",
	noWrap: true
});
var status = (send, layered) => send.bytes === void 0 ? "skip" : send.wrapped ? "wrapped" : layered ? "native" : "direct";
async function run(host, samples, target) {
	let profile = 0, route = 0, row = 0;
	let policy = "strict";
	let answered = true, hex = false, print = false;
	const scenarios = [...samples];
	const chosen = () => scenarios[profile];
	const evidence = () => answered ? chosen().after : chosen().before;
	const local = target.kind === "local";
	const stage = () => !answered ? "environment" : chosen().reply === void 0 ? "probing" : "after probe";
	const reply = () => !answered ? "not applied" : chosen().reply ?? "pending";
	let matrix;
	const measure = () => {
		matrix = trace(evidence(), policy);
	};
	const draw = () => {
		const current = matrix[route];
		const detail = current.sends[row];
		const terminal = evidence().capabilities.terminal;
		const bytes = detail.bytes;
		const wire = new TextEncoder().encode(bytes ?? "");
		const payload = hex ? [...wire].map((b) => b.toString(16).padStart(2, "0")).join(" ") : escaped(bytes ?? "");
		const unknown = current.layers.some((l) => l.kind === "tmux" && l.passthrough === "unknown");
		const advice = !bytes && unknown && matrix[3].sends[row].wrapped ? "Check tmux show -gv allow-passthrough. Compare with tmux on." : !bytes ? "Check the version answer and policy. Use a text fallback if unavailable." : detail.wrapped ? "Compare tmux wrapping with Direct. Notification IDs may differ." : "Delivery still depends on terminal settings. Check the receiving application.";
		return new Group(RichText.assemble([
			[" WIRE ", "bold white on #6541c9"],
			[`  ${chosen().name}  /  ${terminal.name}`, "bold"],
			[`   ${profile + 1}/${scenarios.length}    ${policy}   ·   ${stage()}`, iris]
		]), label(""), label(`  SOURCE   ${terminal.evidence}  ·  ${escaped(terminal.source)}`), label(`  PROBE    XTVERSION → ${reply()}`, "dim"), label(`  LAYERS   ${layerEvidence(evidence())}`), label(`  PATH     App → ${current.layers.map((l) => l.kind + " → ").join("")}${terminal.name}    ${current.label}`, iris), label(""), RichText.assemble([["   Request          ", "dim"], ...matrix.map(({ label: name }, i) => new RichText((i === 0 ? "Observed" : name).padEnd(13), { style: i === route ? "bold underline" : "dim" }))]), ...current.sends.map((send, y) => RichText.assemble([[` ${row === y ? "▸" : " "} ${send.feature.padEnd(17)}`, row === y ? `bold ${iris}` : ""], ...matrix.map((m, x) => {
			const state = status(m.sends[y], m.layers.length > 0);
			const at = x === route && y === row;
			return new RichText((at ? "▸ " : "  ") + state.padEnd(11), { style: at ? "bold white on #6541c9" : state === "skip" ? amber : state === "wrapped" ? iris : mint });
		})])), label(""), new Panel(new Group(new RichText(escaped(detail.reason)), new RichText(bytes ? payload : "No control sequence emitted", {
			style: bytes ? mint : amber,
			overflow: "fold"
		})), {
			title: `${detail.feature} · ${wire.length} bytes · ${hex ? "hex" : "escaped"}`,
			borderStyle: iris
		}), label(advice, "bold"), label("Dry run · no clipboard, notification or title changes are sent.", "dim"), label(""), label(" ↑↓ request   ←→ path   t terminal   p policy   i probe evidence", iris), label(" h hex   x print report   q quit", iris));
	};
	const app = new App({
		host,
		surface: "alternate",
		autoRefresh: false,
		view: draw,
		quitKeys: ["q", "ctrl+c"]
	});
	if (local) {
		const before = app.terminalFeatures;
		scenarios.unshift({
			name: "LOCAL",
			before,
			after: before
		});
	}
	measure();
	app.onKey((press) => {
		const key = keyName(press);
		const count = matrix[0].sends.length;
		switch (key) {
			case "up":
			case "down":
				row = (row + (key === "up" ? -1 : 1) + count) % count;
				break;
			case "left":
			case "right":
				route = (route + (key === "left" ? -1 : 1) + matrix.length) % matrix.length;
				break;
			case "h":
				hex = !hex;
				break;
			case "x":
				if (target.kind === "sample") return target.publish(summary());
				print = true;
				return app.stop();
			case "i":
				answered = !answered;
				measure();
				break;
			case "p":
				policy = policy === "strict" ? "bestGuess" : "strict";
				measure();
				break;
			case "t":
				profile = (profile + 1) % scenarios.length;
				measure();
				break;
			default: return;
		}
		app.refresh();
	});
	function summary() {
		return [
			`${chosen().name} · ${stage()} · XTVERSION ${reply()}`,
			report(evidence(), policy, matrix),
			""
		].join("\n");
	}
	const done = app.run();
	if (local && app.phase === "running") {
		const capture = async () => {
			const learned = await askTerminalIdentity(app);
			if (app.phase !== "running") return;
			const before = scenarios[0].before;
			const after = learned ?? before;
			const layer = after.layers.find((l) => l.evidence === "identified");
			const reply = !learned ? "no new identity evidence" : layer ? `${layer.kind} answered for itself` : escaped(after.capabilities.terminal.source);
			scenarios[0] = {
				name: "LOCAL",
				before,
				after,
				reply
			};
			if (profile === 0) {
				measure();
				app.refresh();
			}
		};
		capture().catch((error) => app.fail(error));
	}
	await done;
	if (print) host.write(summary());
}
//#endregion
//#region examples/terminal-debugger/probe.ts
var samples = [
	[{
		TERM: "tmux-256color",
		TMUX: "/tmp/demo,1,0",
		LC_TERMINAL: "iTerm2"
	}, "tmux 3.7c"],
	[{ TERM: "xterm-kitty" }, "kitty(0.35.2)"],
	[{
		TERM: "xterm-256color",
		TERM_PROGRAM: "iTerm.app"
	}, "iTerm2 3.5.0"],
	[{ TERM: "xterm-ghostty" }, "ghostty 1.0.0"],
	[{ TERM: "foot" }, "foot(1.16.2)"],
	[{
		TERM: "xterm-256color",
		TERM_PROGRAM: "WezTerm"
	}, "WezTerm 20240203-110809-5046fc22"],
	[{ TERM: "alacritty" }, ""]
];
async function replay(env, answer) {
	let reply;
	const response = answer ? `\x1bP>|${answer}\x1b\\` : "";
	class Fixture extends BrowserTerminalHost {
		get env() {
			return env;
		}
	}
	const host = new Fixture({
		passWheel() {},
		terminal: {
			cols: 80,
			rows: 24,
			onResize: () => ({ dispose() {} }),
			onData(handler) {
				reply = handler;
				return { dispose() {
					reply = void 0;
				} };
			},
			write(bytes) {
				const text = typeof bytes === "string" ? bytes : new TextDecoder().decode(bytes);
				const data = (text.includes("\x1B[>0q") ? response : "") + (text.includes("\x1B[c") ? "\x1B[?62;22c" : "");
				if (data) queueMicrotask(() => reply?.(data));
			}
		}
	});
	const app = new App({
		host,
		surface: "alternate",
		view: new RichText("")
	});
	const before = app.terminalFeatures;
	const done = app.run();
	try {
		return {
			name: "SAMPLE",
			before,
			after: await askTerminalIdentity(app) ?? before,
			reply: response ? JSON.stringify(response) : "No version answer"
		};
	} finally {
		app.stop();
		await done;
	}
}
var profiles = () => Promise.all(samples.map(([env, reply]) => replay(env, reply)));
//#endregion
//#region examples/terminal-debugger/node.ts
var host = new NodeTerminalHost();
if (host.isTTY) await run(host, await profiles(), { kind: "local" });
else process.stdout.write("Local environment only · no probe\n" + report(new Console().terminalFeatures, "strict") + "\n");
//#endregion
