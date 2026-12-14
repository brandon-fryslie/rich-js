import { writeFileSync } from "node:fs";
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";
import { ColorDepth, ColorSpec, Group, RichText, contrastRatio, ensureContrast, getThemePalette, hslToRgb, listThemePalettes, parseRgbHex, rgbToHsl } from "@promptctl/rich-js";
import { App, keyName } from "@promptctl/rich-js/host";
//#region examples/theme-studio/palette.ts
var roles = [
	"primary",
	"secondary",
	"accent",
	"success",
	"warning",
	"error",
	"foreground",
	"background"
];
var themes = listThemePalettes();
var depths = [
	{
		name: "Truecolor",
		value: ColorDepth.TRUECOLOR
	},
	{
		name: "256 colors",
		value: ColorDepth.EIGHT_BIT
	},
	{
		name: "ANSI 16",
		value: ColorDepth.STANDARD
	}
];
function colors(fn) {
	return {
		primary: fn("primary"),
		secondary: fn("secondary"),
		accent: fn("accent"),
		success: fn("success"),
		warning: fn("warning"),
		error: fn("error"),
		background: fn("background"),
		foreground: fn("foreground")
	};
}
function seed(name) {
	const source = getThemePalette(name);
	if (!source) throw new Error(`Unknown palette ${name}. Choose ${themes.join(", ")}`);
	return colors((role) => source.get(role).compositeOver(source.get("background")));
}
function audit(base, depth) {
	const shown = (color) => ColorSpec.fromRgba(color).downgrade(depth).getTruecolor();
	const preview = colors((role) => shown(base[role]));
	const ratio = (role) => contrastRatio(preview[role], preview.background);
	const low = roles.filter((role) => role !== "background" && ratio(role) < 4.5);
	const fix = () => colors((role) => {
		if (!low.includes(role)) return base[role];
		const better = ensureContrast(base[role], base.background, 4.5, depth);
		if (contrastRatio(shown(better), preview.background) >= 4.5) return better;
		return [parseRgbHex("000000"), parseRgbHex("ffffff")].sort((a, b) => contrastRatio(shown(b), preview.background) - contrastRatio(shown(a), preview.background))[0];
	});
	return {
		preview,
		low,
		ratio,
		fix
	};
}
function shift(color, component, direction) {
	const hsl = rgbToHsl(color);
	const next = component === "h" ? hsl.h + direction * 12 : Math.min(1, Math.max(0, hsl[component] + direction * .05));
	return hslToRgb({
		...hsl,
		[component]: next
	});
}
function exportTheme(base, format) {
	if (format === "kitty") return [
		`background ${base.background.hex}`,
		`foreground ${base.foreground.hex}`,
		`cursor ${base.accent.hex}`,
		...[
			"background",
			"error",
			"success",
			"warning",
			"primary",
			"accent",
			"secondary",
			"foreground"
		].map((role, i) => `color${i} ${base[role].hex}`)
	].join("\n");
	return [
		"import { buildPalette, parseRgbHex } from \"@promptctl/rich-js\";",
		"",
		`export default buildPalette("custom", ${rgbToHsl(base.background).l < .5}, {`,
		...roles.map((role) => `  ${role}: parseRgbHex("${base[role].hex.slice(1)}"),`),
		"});"
	].join("\n");
}
//#endregion
//#region examples/theme-studio/app.ts
var violet = "#9374ed";
var text = (s, style = "") => new RichText(s, {
	style,
	noWrap: true,
	overflow: "ellipsis"
});
var pad = (s, width) => s.slice(0, width).padEnd(width);
function studio(base, role, depth, width) {
	const { preview, ratio, low } = audit(base, depth.value);
	const canvas = (r) => `${preview[r].hex} on ${preview.background.hex}`;
	const display = [
		["primary", "  ▸  deploy / api-production"],
		["secondary", "  main  ·  region us-west  ·  sample"],
		["foreground", ""],
		["success", "  ✓  Compile           12.4s"],
		["warning", "  ◉  Tests             1 retry"],
		["error", "  ×  Publish           failed"],
		["accent", "  ━━━━━━━━━━━━━━━━━━━╸━━━━━━   78%"],
		["foreground", "  ›  open failure log"]
	];
	const wide = width >= 69;
	const fields = roles.map((r, i) => {
		const [ink, label] = display[i];
		const ratioText = r === "background" ? "ground" : `${ratio(r).toFixed(2)}:1`;
		return RichText.assemble([
			[`${r === role ? "▸" : " "} ${r.padEnd(10)}`, r === role ? `bold ${violet}` : ""],
			["   ", `on ${preview[r].hex}`],
			[` ${base[r].hex} `, "bold"],
			[`${ratioText.padStart(7)} ${low.includes(r) ? "!" : " "}  `, low.includes(r) ? "bold #ed7159" : "dim"],
			[wide ? pad(label, width - 36) : "", canvas(ink)]
		]);
	});
	return [
		text(`  BASE ROLE     SOURCE     RATIO    ${wide ? "PREVIEW  /  " + depth.name : ""}`, "dim"),
		...fields,
		...!wide ? display.filter(([, s]) => s).map(([ink, label]) => text(pad(label, width), canvas(ink))) : [],
		text(""),
		RichText.assemble([["  Hue    ", "dim"], ...Array.from({ length: 24 }, (_, i) => {
			const swatch = shift(base[role], "h", i - 12);
			return new RichText(i === 12 ? "▲ " : "██", { style: swatch.hex });
		})]),
		text(`  ${role}  ${base[role].hex}  →  ${preview[role].hex} shown   ·   ${depth.name} reference`),
		text(""),
		text(low.length ? `  !  Below 4.5:1    ${low.join(" · ")}` : "  ✓  All seven labels meet 4.5:1 against background", low.length ? "bold #ed7159" : "bold #15af8b")
	];
}
async function run(host, start, save) {
	let name = start;
	let base = seed(name);
	let index = 1, depth = 0;
	let undo;
	let entry;
	let format;
	let notice = "Select a role, adjust its color, then compare the lower depths.";
	const role = () => roles[index];
	const edit = (next) => {
		undo = base;
		base = next;
	};
	const app = new App({
		host,
		surface: "alternate",
		autoRefresh: false,
		view: () => new Group(RichText.assemble([
			[" PALETTE ", "bold white on #6541c9"],
			[`  ${name}  /  ${depths[depth].name}`, "bold"],
			[`   ${themes.findIndex((t) => t === name) + 1} of ${themes.length} seeds`, "dim"]
		]), text(""), ...format ? [text(format === "kitty" ? "  kitty.conf · base slots" : "  theme.mjs · rich-js", violet), ...exportTheme(base, format).split("\n").map((s) => text(s))] : studio(base, role(), depths[depth], host.size().cols), text(""), entry !== void 0 ? text(`  ${role()}  #${entry}▏   Enter apply · Esc cancel`, "bold") : text(`  ${notice}`, "dim"), text(""), ...format ? [text(`  x change format   Esc preview${save ? "   w write file" : "   select text to copy"}   q quit`, violet)] : [
			text("  ↑↓ role   ←→ hue   +− lightness   [ ] saturation   # enter hex", violet),
			text("  t theme   b light/dark   d depth   f fix   u compare   r reset", violet),
			text("  x export   q quit", violet)
		])
	});
	app.onKey((press) => {
		const key = keyName(press);
		const color = base[role()];
		notice = "Changes stay here until you export.";
		if (entry !== void 0) {
			if (key === "escape") entry = void 0;
			else if (key === "backspace") entry = entry.slice(0, -1);
			else if (key === "enter" && entry.length === 6) {
				edit({
					...base,
					[role()]: parseRgbHex(entry)
				});
				entry = void 0;
			} else if (/^[a-f0-9]$/i.test(key) && entry.length < 6) entry += key;
		} else if (key === "q") return app.stop();
		else if (key === "x") format = format === "module" ? "kitty" : "module";
		else if (format) {
			if (key === "escape") format = void 0;
			else if (key === "w" && save) notice = save(exportTheme(base, format), format === "module" ? "mjs" : "conf");
		} else if (key === "t" || key === "b" || key === "r") {
			if (key === "t") name = themes[(themes.findIndex((t) => t === name) + 1) % themes.length];
			if (key === "b") name = name === "atom-one-light" ? "atom-one-dark" : "atom-one-light";
			base = seed(name);
			undo = void 0;
			notice = "Loaded eight base colors. Bundled overrides are separate.";
		} else if (key === "d") depth = (depth + 1) % depths.length;
		else if (key === "f") {
			edit(audit(base, depths[depth].value).fix());
			notice = "Corrected low-contrast text for this depth. Press u to compare.";
		} else if (key === "u" && undo) [base, undo] = [undo, base];
		else if (key === "#") entry = "";
		else if (key === "up" || key === "down") index = (index + (key === "down" ? 1 : -1) + roles.length) % roles.length;
		else if ([
			"left",
			"right",
			"-",
			"+",
			"=",
			"[",
			"]"
		].includes(key)) {
			const axis = key === "left" || key === "right" ? "h" : key === "[" || key === "]" ? "s" : "l";
			edit({
				...base,
				[role()]: shift(color, axis, [
					"left",
					"-",
					"["
				].includes(key) ? -1 : 1)
			});
		} else return;
		app.refresh();
	});
	app.onPaste((value) => {
		const match = /^#?([a-f0-9]{6})$/i.exec(value.trim());
		if (!match) return;
		edit({
			...base,
			[role()]: parseRgbHex(match[1])
		});
		entry = void 0;
		format = void 0;
		app.refresh();
	});
	await app.run();
}
//#endregion
//#region examples/theme-studio/node.ts
var name = process.argv[2] ?? "dracula";
var host = new NodeTerminalHost();
if (!host.isTTY) process.stdout.write(exportTheme(seed(name), "module") + "\n");
else await run(host, name, (content, extension) => {
	const file = `palette-${Date.now()}.${extension}`;
	try {
		writeFileSync(file, content + "\n", { flag: "wx" });
		return `Saved ${file}`;
	} catch (error) {
		return String(error);
	}
});
//#endregion
