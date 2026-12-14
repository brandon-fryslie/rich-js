import { Console, type TerminalFeatures, type TerminalPolicy, type TerminalSend, type LayerDeclaration } from "@promptctl/rich-js";

export function routes(features: TerminalFeatures) {
  const path = (layers: readonly LayerDeclaration[]) => layers.map(l => l.kind).join(" → ") || "direct";
  return [
    { label: `Observed · ${path(features.layers)}`, layers: features.layers },
    { label: "Direct", layers: [] },
    { label: "tmux ?", layers: [{ kind: "tmux", passthrough: "unknown" }] },
    { label: "tmux on", layers: [{ kind: "tmux", passthrough: "declared" }] },
  ] satisfies { label: string; layers: readonly LayerDeclaration[] }[];
}

// [LAW:effects-at-boundaries] These are actual console decisions. The only
// destination for their writes is this private sink, including OSC 52.
export function trace(features: TerminalFeatures, policy: TerminalPolicy) {
  return routes(features).map(({ label, layers }) => {
    const sends: TerminalSend[] = [];
    const probe = new Console({
      forceTerminal: true, file: { write() {} },
      terminalFeatures: { capabilities: features.capabilities, policy, layers, onSend: s => sends.push(s) },
    });
    probe.notify("Build failed");
    probe.copyToClipboard("report");
    probe.setPointerShape("text");
    probe.requestAttention("bounce");
    probe.mark("prompt");
    probe.setWindowTitle("Build 42");
    return { label, layers, sends };
  });
}

export function escaped(bytes: string) {
  return JSON.stringify(bytes).slice(1, -1).replaceAll("\\u001b", "␛");
}

export function report(features: TerminalFeatures, policy: TerminalPolicy, measurements = trace(features, policy)) {
  const terminal = features.capabilities.terminal;
  return [`${terminal.name} · ${terminal.evidence} · ${escaped(terminal.source)} · ${policy}`,
    ...measurements.flatMap(({ label, sends }) => [label, ...sends.map(s =>
      `  ${s.feature}: ${s.bytes ? escaped(s.bytes) : "skipped"}  ${escaped(s.reason)}`)])].join("\n");
}
