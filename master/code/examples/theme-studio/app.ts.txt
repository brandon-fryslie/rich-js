import { Group, RichText, parseRgbHex, type BaseColors } from "@promptctl/rich-js";
import { App, keyName, type TerminalHost } from "@promptctl/rich-js/host";
import { roles, themes, depths, seed, shift, audit, exportTheme, type Role } from "./palette.js";

const violet = "#9374ed";
const text = (s: string, style = "") => new RichText(s, { style, noWrap: true, overflow: "ellipsis" });
const pad = (s: string, width: number) => s.slice(0, width).padEnd(width);

function studio(base: BaseColors, role: Role, depth: typeof depths[number], width: number) {
  const { preview, ratio, low } = audit(base, depth.value);
  const canvas = (r: Role) => `${preview[r].hex} on ${preview.background.hex}`;
  const display: [Role, string][] = [
    ["primary", "  ▸  deploy / api-production"],
    ["secondary", "  main  ·  region us-west  ·  sample"],
    ["foreground", ""],
    ["success", "  ✓  Compile           12.4s"],
    ["warning", "  ◉  Tests             1 retry"],
    ["error", "  ×  Publish           failed"],
    ["accent", "  ━━━━━━━━━━━━━━━━━━━╸━━━━━━   78%"],
    ["foreground", "  ›  open failure log"],
  ];
  const wide = width >= 69;
  const fields = roles.map((r, i) => {
    const [ink, label] = display[i]!;
    const ratioText = r === "background" ? "ground" : `${ratio(r).toFixed(2)}:1`;
    return RichText.assemble([
      [`${r === role ? "▸" : " "} ${r.padEnd(10)}`, r === role ? `bold ${violet}` : ""],
      ["   ", `on ${preview[r].hex}`], [` ${base[r].hex} `, "bold"],
      [`${ratioText.padStart(7)} ${low.includes(r) ? "!" : " "}  `, low.includes(r) ? "bold #ed7159" : "dim"],
      [wide ? pad(label, width - 36) : "", canvas(ink)],
    ]);
  });
  return [
    text(`  BASE ROLE     SOURCE     RATIO    ${wide ? "PREVIEW  /  " + depth.name : ""}`, "dim"),
    ...fields,
    ...(!wide ? display.filter(([, s]) => s).map(([ink, label]) => text(pad(label, width), canvas(ink))) : []),
    text(""),
    RichText.assemble([["  Hue    ", "dim"], ...Array.from({ length: 24 }, (_, i) => {
      const swatch = shift(base[role], "h", i - 12);
      return new RichText(i === 12 ? "▲ " : "██", { style: swatch.hex });
    })]),
    text(`  ${role}  ${base[role].hex}  →  ${preview[role].hex} shown   ·   ${depth.name} reference`),
    text(""),
    text(low.length ? `  !  Below 4.5:1    ${low.join(" · ")}` : "  ✓  All seven labels meet 4.5:1 against background",
      low.length ? "bold #ed7159" : "bold #15af8b"),
  ];
}

export async function run(host: TerminalHost, start: string, output: { save?: (content: string, extension: string) => string; publish?: (content: string) => void }) {
  const { save, publish } = output;
  let name = start;
  let base = seed(name);
  let index = 1, depth = 0;
  let undo: BaseColors | undefined;
  let entry: string | undefined;
  let format: "module" | "kitty" | undefined;
  let notice = "Select a role, adjust its color, then compare the lower depths.";
  const role = () => roles[index]!;
  function edit(next: BaseColors) {
    if (roles.every(key => base[key].hex === next[key].hex)) return;
    undo = base;
    base = next;
  }
  // [LAW:parse-dont-validate] Pasted and typed colors use the same grammar.
  function applyHex(value: string) {
    const match = /^#?([a-f0-9]{6})$/i.exec(value.trim());
    entry = undefined;
    format = undefined;
    if (!match) {
      notice = "Expected six hex digits, for example #ff769a. Press # to retry.";
      return;
    }
    edit({ ...base, [role()]: parseRgbHex(match[1]!) });
    notice = `Applied ${base[role()].hex} to ${role()}. Press u to compare.`;
  }
  const app = new App({
    host, surface: "alternate", autoRefresh: false,
    view: () => new Group(
      RichText.assemble([[" PALETTE ", "bold white on #6541c9"], [`  ${name}  /  ${depths[depth]!.name}`, "bold"],
        [`   ${themes.findIndex(t => t === name) + 1} of ${themes.length} seeds`, "dim"]]),
      text(""),
      ...(format ? [text(format === "kitty" ? "  kitty.conf · base slots" : "  theme.mjs · rich-js", violet),
        ...exportTheme(base, format).split("\n").map(s => text(s))] : studio(base, role(), depths[depth]!, host.size().cols)),
      text(""),
      entry !== undefined ? text(`  ${role()}  #${entry}▏   Enter apply · Esc cancel`, "bold") : text(`  ${notice}`, "dim"),
      text(""),
      ...(format ? [text(`  x change format   Esc preview${save ? "   w write file" : "   copy or save below"}   q quit`, violet)] :
        [text("  ↑↓ role   ←→ hue   +− lightness   [ ] saturation   # enter hex", violet),
          text("  t theme   b light/dark   d depth   f fix   u compare   r reset", violet),
          text("  x export   q quit", violet)]),
    ),
  });
  app.onKey(press => {
    const key = keyName(press);
    const color = base[role()];
    notice = "Changes stay here until you export.";
    if (entry !== undefined) {
      if (key === "escape") entry = undefined;
      else if (key === "backspace") entry = entry.slice(0, -1);
      else if (key === "enter") applyHex(entry);
      else if (/^[a-f0-9]$/i.test(key) && entry.length < 6) entry += key;
    } else if (key === "q") return app.stop();
    else if (key === "x") {
      format = format === "module" ? "kitty" : "module";
      publish?.(exportTheme(base, format));
    }
    else if (format) {
      if (key === "escape") format = undefined;
      else if (key === "w" && save) notice = save(exportTheme(base, format), format === "module" ? "mjs" : "conf");
    } else if (key === "t" || key === "b" || key === "r") {
      if (key === "t") name = themes[(themes.findIndex(t => t === name) + 1) % themes.length]!;
      if (key === "b") name = name === "atom-one-light" ? "atom-one-dark" : "atom-one-light";
      base = seed(name);
      undo = undefined;
      notice = "Loaded eight base colors. Bundled overrides are separate.";
    } else if (key === "d") depth = (depth + 1) % depths.length;
    else if (key === "f") {
      const { low, fix } = audit(base, depths[depth]!.value);
      if (low.length) edit(fix());
      notice = low.length ? "Corrected low-contrast text for this depth. Press u to compare." : "All roles already meet the target.";
    } else if (key === "u" && undo) [base, undo] = [undo, base];
    else if (key === "#") entry = "";
    else if (key === "up" || key === "down") index = (index + (key === "down" ? 1 : -1) + roles.length) % roles.length;
    else if (["left", "right", "-", "+", "=", "[", "]"].includes(key)) {
      const axis = key === "left" || key === "right" ? "h" : key === "[" || key === "]" ? "s" : "l";
      edit({ ...base, [role()]: shift(color, axis, ["left", "-", "["].includes(key) ? -1 : 1) });
    } else return;
    app.refresh();
  });
  app.onPaste(value => {
    applyHex(value);
    app.refresh();
  });
  await app.run();
}
