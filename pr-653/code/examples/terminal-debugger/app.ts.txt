import { Group, Panel, RichText, type TerminalFeatures, type TerminalPolicy, type TerminalSend } from "@promptctl/rich-js";
import { App, askTerminalIdentity, keyName, type TerminalHost } from "@promptctl/rich-js/host";
import { type Profile } from "./probe.js";
import { escaped, report, trace } from "./trace.js";

const mint = "#16b69e", iris = "#9374ed", amber = "#ed8157";
const label = (s: string, style = "") => new RichText(s, { style, overflow: "ellipsis", noWrap: true });
const status = (send: TerminalSend) => send.bytes === undefined ? "skip" : send.wrapped ? "wrapped" : "direct";

export async function run(host: TerminalHost, samples: Profile[], local: boolean) {
  let profile = 0, route = 0, row = 0;
  let policy: TerminalPolicy = "strict";
  let answered = true, hex = false, print = false;
  const scenarios = [...samples];
  const chosen = () => scenarios[profile]!;
  const evidence = () => answered ? chosen().after : chosen().before;
  let matrix: ReturnType<typeof trace>;
  const measure = () => { matrix = trace(evidence(), policy); };
  const draw = () => {
    const current = matrix[route]!;
    const detail = current.sends[row]!;
    const terminal = evidence().capabilities.terminal;
    const bytes = detail.bytes;
    const wire = new TextEncoder().encode(bytes ?? "");
    const payload = hex ? [...wire].map(b => b.toString(16).padStart(2, "0")).join(" ") : escaped(bytes ?? "");
    const unknown = current.layers.some(l => l.kind === "tmux" && l.passthrough === "unknown");
    const advice = unknown ? "Check tmux show -gv allow-passthrough. Compare with tmux on."
      : !bytes ? "Check the version answer and policy. Use a text fallback if unavailable."
      : detail.wrapped ? "Compare with Direct to inspect the inner sequence before tmux wrapping."
      : "Delivery still depends on terminal settings. Check the receiving application.";
    return new Group(
      RichText.assemble([[" WIRE ", "bold white on #6541c9"], [`  ${chosen().name}  /  ${terminal.name}`, "bold"],
        [`   ${profile + 1}/${scenarios.length}    ${policy}   ·   ${answered ? "after probe" : "environment"}`, iris]]),
      label(""),
      label(`  SOURCE   ${terminal.evidence}  ·  ${escaped(terminal.source)}`),
      label(`  PROBE    XTVERSION → ${chosen().reply}`, "dim"),
      label(`  PATH     App → ${current.layers.map(l => l.kind + " → ").join("")}${terminal.name}    ${current.label}`, iris),
      label(""),
      RichText.assemble([["   Request          ", "dim"], ...matrix.map(({label: name}, i) =>
        new RichText((i === 0 ? "Observed" : name).padEnd(13), { style: i === route ? "bold underline" : "dim" }))]),
      ...current.sends.map((send, y) => RichText.assemble([
        [` ${row === y ? "▸" : " "} ${send.feature.padEnd(17)}`, row === y ? `bold ${iris}` : ""],
        ...matrix.map((m, x) => {
          const state = status(m.sends[y]!);
          const at = x === route && y === row;
          return new RichText((at ? "▸ " : "  ") + state.padEnd(11), { style: at ? "bold white on #6541c9" : state === "skip" ? amber : state === "wrapped" ? iris : mint });
        }),
      ])),
      label(""),
      new Panel(new Group(new RichText(escaped(detail.reason)),
        new RichText(bytes ? payload : "No control sequence emitted", { style: bytes ? mint : amber, overflow: "fold" })),
        { title: `${detail.feature} · ${wire.length} bytes · ${hex ? "hex" : "escaped"}`, borderStyle: iris }),
      label(advice, "bold"),
      label("Dry run · no clipboard, notification or title changes are sent.", "dim"),
      label(""),
      label(" ↑↓ request   ←→ path   t terminal   p policy   i probe evidence", iris),
      label(" h hex   x print report   q quit", iris),
    );
  };
  const app = new App({ host, surface: "alternate", autoRefresh: false, view: draw, quitKeys: ["q", "ctrl+c"] });
  if (local) {
    const before: TerminalFeatures = app.terminalFeatures;
    scenarios.unshift({ name: "LOCAL", before, after: before, reply: "asking…" });
  }
  measure();
  app.onKey(press => {
    const key = keyName(press);
    const count = matrix[0]!.sends.length;
    switch (key) {
      case "up": case "down": row = (row + (key === "up" ? -1 : 1) + count) % count; break;
      case "left": case "right": route = (route + (key === "left" ? -1 : 1) + matrix.length) % matrix.length; break;
      case "h": hex = !hex; break;
      case "x": print = true; return app.stop();
      case "i": answered = !answered; measure(); break;
      case "p": policy = policy === "strict" ? "bestGuess" : "strict"; measure(); break;
      case "t": profile = (profile + 1) % scenarios.length; measure(); break;
      default: return;
    }
    app.refresh();
  });
  const done = app.run();
  if (local && app.phase === "running") {
    const capture = async () => {
      const learned = await askTerminalIdentity(app);
      if (app.phase !== "running") return;
      const before = scenarios[0]!.before;
      const after = learned ?? before;
      const layer = after.layers.find(l => l.evidence === "identified");
      const reply = !learned ? "no new identity evidence" : layer ? `${layer.kind} answered for itself` : escaped(after.capabilities.terminal.source);
      scenarios[0] = { name: "LOCAL", before, after, reply };
      if (profile === 0) { measure(); app.refresh(); }
    };
    void capture().catch(error => app.fail(error));
  }
  await done;
  if (print) host.write(report(evidence(), policy, matrix!) + "\n");
}
