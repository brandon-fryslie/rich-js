import { Console, Pretty, type TerminalFeatures, type TerminalPolicy, type TerminalSend, type LayerDeclaration } from "@promptctl/rich-js";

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
      // [LAW:no-ambient-temporal-coupling] Inspect an attended destination
      // with the supplied evidence even when the caller is redirecting output.
      environment: { env: {} }, forceTerminal: true, file: { write() {} },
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
  return new Pretty(bytes).toText({ maxWidth: 120 }).plain.slice(1, -1).replaceAll("\\u001b", "␛");
}

export function layerEvidence(features: TerminalFeatures) {
  return features.layers.map(l => `${l.kind} ${l.evidence} · passthrough ${l.passthrough}`).join(" → ") || "direct";
}

export function report(features: TerminalFeatures, policy: TerminalPolicy, measurements = trace(features, policy)) {
  const terminal = features.capabilities.terminal;
  return [`${terminal.name} · ${terminal.evidence} · ${escaped(terminal.source)} · ${policy}`,
    layerEvidence(features),
    ...measurements.flatMap(({ label, sends }) => [label, ...sends.map(s =>
      `  ${s.feature}: ${s.bytes ? escaped(s.bytes) : "skipped"}  ${escaped(s.reason)}`)])].join("\n");
}
