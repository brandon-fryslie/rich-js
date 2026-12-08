/**
 * What the library sends a terminal is a pure function of what it knows, the
 * policy and the layers between (`pick`), checked over every combination; and
 * a Progress on a Live mirrors its state in the terminal's own indicator only
 * on evidence its policy accepts, with every decision in the send log.
 */

import { describe, expect, it } from "vitest";

import { Console } from "../../src/core/console.js";
import {
  accepts,
  declareCapabilities,
  identifiedBy,
  inferCapabilities,
  pick,
  type Encoding,
  type Evidence,
  type Failure,
  type Layer,
  type Route,
  type TerminalPolicy,
  type TerminalSend,
} from "../../src/core/terminal-capabilities.js";
import { identifyTerminal, readVersionAnswer, type Intermediary, type TerminalName } from "../../src/core/terminal-identity.js";
import { pointerShape } from "../../src/core/terminal-requests.js";
import { underlineSupport } from "../../src/core/style-effects.js";
import { EMPTY_TERMINAL_STATE, NOTHING_COMMITTED, commitTerminalState, declaredState, staled, type Committed } from "../../src/core/terminal-state.js";
import { ColorRgba } from "../../src/core/color.js";
import { App } from "../../src/host/app.js";
import { Progress } from "../../src/renderables/progress.js";
import { scriptedHost } from "../host/scripted-host.js";
import { fakeClock } from "./fake-clock.js";


describe("underlineSupport", () => {
  const bare = (name: TerminalName, evidence: Evidence, layers: readonly Layer[] = []) =>
    ({ capabilities: { terminal: { name, evidence, source: "test" }, declared: new Set<string>() }, layers });

  it("draws both on a terminal that reads them, known as strict asks", () => {
    expect(underlineSupport({ ...bare("kitty", "identified"), policy: "strict" })).toEqual({ styles: true, color: true });
  });

  it("draws neither on the environment's word alone, under either policy, since a miss is misread", () => {
    for (const policy of POLICIES) {
      expect(underlineSupport({ ...bare("kitty", "inferred"), policy })).toEqual({ styles: false, color: false });
    }
  });

  it("crosses tmux natively and never screen", () => {
    const tmux: Layer = { kind: "tmux", evidence: "declared", passthrough: "unknown" };
    expect(underlineSupport({ ...bare("wezterm", "identified", [tmux]), policy: "strict" })).toEqual({ styles: true, color: true });
    const screen: Layer = { kind: "screen", evidence: "declared", passthrough: "declared" };
    expect(underlineSupport({ ...bare("wezterm", "identified", [screen]), policy: "strict" })).toEqual({ styles: false, color: false });
  });

  it("writes a console's styled underline as a plain one where its terminal is unknown", () => {
    const written: string[] = [];
    const plain = new Console({ colorSystem: "truecolor", forceTerminal: true, file: { write: (s: string) => void written.push(s) }, environment: { env: { TERM: "xterm-256color" } } });
    plain.print("[curlyUnderline underlineColor red]x[/]");
    expect(written.join("")).toContain("\x1b[4mx");
    const kitty = new Console({ colorSystem: "truecolor", forceTerminal: true, file: { write: (s: string) => void written.push(s) }, terminalFeatures: { capabilities: declareCapabilities(["SGR 4:n", "SGR 58"]) } });
    written.length = 0;
    kitty.print("[curlyUnderline underlineColor red]x[/]");
    expect(written.join("")).toContain("\x1b[4:3;58:5:1mx");
  });
});

describe("declaredState", () => {
  it("sums every declarer's share, so two displays show as one indicator", () => {
    const state = declaredState([
      { kind: "progress", share: { completed: 1, total: 4 } },
      { kind: "progress", share: { completed: 3, total: 4 } },
    ]);
    expect(state.progress).toEqual({ state: "normal", percent: 50 });
  });

  it("shows work of no known size once any share has none", () => {
    expect(declaredState([{ kind: "progress", share: { completed: 1, total: 4 } }, { kind: "progress", share: "indeterminate" }]).progress).toEqual({ state: "indeterminate" });
  });

  it("takes the indicator away when nothing declares it", () => {
    expect(declaredState([])).toBe(EMPTY_TERMINAL_STATE);
  });
});

describe("commitTerminalState", () => {
  const features = { capabilities: declareCapabilities(["OSC 9;4"], "other"), policy: "strict" as const, layers: [] };

  it("sends nothing for a frame that declares what the terminal already shows", () => {
    const shown = { ...EMPTY_TERMINAL_STATE, progress: { state: "normal" as const, percent: 50.2 } };
    const committed: Committed = { sent: shown, refused: {}, wrapped: new Set(), stale: new Set() };
    const steady = commitTerminalState(committed, { ...shown, progress: { state: "normal", percent: 49.9 } }, features);
    expect(steady.sends).toEqual([]);
    expect(steady.next).toBe(committed);
  });

  it("sends a part again once it is stale, whatever it was sent, and then no more", () => {
    const orange = new ColorRgba(255, 136, 0);
    const shown = { ...EMPTY_TERMINAL_STATE, cursorColor: orange };
    const stale = staled({ ...NOTHING_COMMITTED, sent: shown }, ["cursorColor"]);
    const resent = commitTerminalState(stale, shown, features);
    expect(resent.sends.map((send) => send.bytes)).toEqual(["\x1b]12;#ff8800\x1b\\"]);
    expect(commitTerminalState(resent.next, shown, features).sends).toEqual([]);
  });

  it.each([[150, 160], [Number.NaN, Number.NaN], [-5, 0]])("sends nothing between %s%% and %s%%, which are sent as the same bytes", (from, to) => {
    expect(commitTerminalState({ sent: { ...EMPTY_TERMINAL_STATE, progress: { state: "normal", percent: from } }, refused: {}, wrapped: new Set(), stale: new Set() }, { progress: { state: "normal", percent: to } }, features).sends).toEqual([]);
  });

  it("re-sends everything against an empty terminal, as one that forgot it needs", () => {
    const { sends } = commitTerminalState(NOTHING_COMMITTED, { progress: { state: "paused", percent: 30 } }, features);
    expect(sends.map((send) => send.bytes)).toEqual(["\x1b]9;4;4;30\x1b\\"]);
  });

  it("remembers a refused change as unsent, deciding it once per features and again under new ones", () => {
    const refusing = { capabilities: declareCapabilities([], "other"), policy: "strict" as const, layers: [] };
    const wanted = { ...EMPTY_TERMINAL_STATE, progress: { state: "indeterminate" as const } };
    const first = commitTerminalState(NOTHING_COMMITTED, wanted, refusing);
    expect(first.sends.map((send) => send.bytes)).toEqual([undefined]);
    expect(first.next.sent).toEqual(EMPTY_TERMINAL_STATE);
    const again = commitTerminalState(first.next, wanted, refusing);
    expect(again.sends).toEqual([]);
    expect(again.next).toBe(first.next);
    const allowed = commitTerminalState(first.next, wanted, features);
    expect(allowed.sends.map((send) => send.bytes)).toEqual(["\x1b]9;4;3\x1b\\"]);
    expect(allowed.next.sent).toEqual(wanted);
  });

  it("decides the pointer apart from the progress, and leaves a part it is not given as it is", () => {
    const tmux = { ...features, layers: [{ kind: "tmux" as const, evidence: "declared" as const, passthrough: "unknown" as const }] };
    const first = commitTerminalState(NOTHING_COMMITTED, { pointer: pointerShape("text") }, tmux);
    expect(first.sends.map((send) => send.feature)).toEqual(["pointer"]);
    expect(first.next.refused.pointer?.wanted).toBe("text");
    const progress = commitTerminalState(first.next, { progress: { state: "indeterminate" } }, features);
    expect(progress.sends.map((send) => send.feature)).toEqual(["progress"]);
    expect(progress.next.refused.pointer?.wanted).toBe("text");
    expect(commitTerminalState(progress.next, { pointer: pointerShape("text") }, features).sends.map((send) => send.bytes)).toEqual(["\x1b]22;text\x1b\\"]);
  });

  it("sends nothing under new features when what is wanted is what was sent", () => {
    expect(commitTerminalState(NOTHING_COMMITTED, EMPTY_TERMINAL_STATE, features).sends).toEqual([]);
  });
});

const ESC = "\x1b";
const EVIDENCE: readonly Evidence[] = ["declared", "confirmed", "identified", "inferred", "unknown"];
// Keyed by every member, so a new kind of failure does not compile until the policy table is run over it.
const FAILURES = Object.keys({ ignored: true, garbage: true, misread: true, kept: true } satisfies Record<Failure, true>) as readonly Failure[];
const POLICIES: readonly TerminalPolicy[] = ["strict", "bestGuess"];
const ROUTES: readonly Route[] = ["native", "passthrough", "impossible"];

const encoding = (failure: Failure, route: Route): Encoding<string> => ({
  name: "TEST",
  terminals: ["iterm2"],
  failure,
  routes: { tmux: route, screen: route, zellij: route, editor: route },
  encode: (value) => `${ESC}]${value}${ESC}\\`,
});

describe("accepts", () => {
  it.each(POLICIES.flatMap((policy) => EVIDENCE.flatMap((evidence) => FAILURES.map((failure) => [policy, evidence, failure] as const))))(
    "%s on %s evidence for an encoding %s where unsupported",
    (policy, evidence, failure) => {
      const said = evidence === "declared" || evidence === "confirmed" || evidence === "identified";
      const guessed = evidence === "inferred" && policy === "bestGuess" && failure === "ignored";
      expect(accepts(policy, evidence, failure)).toBe(said || guessed);
    },
  );
});

describe("pick", () => {
  const cases = POLICIES.flatMap((policy) =>
    EVIDENCE.flatMap((terminal) =>
      FAILURES.flatMap((failure) => ROUTES.flatMap((route) => EVIDENCE.map((passthrough) => ({ policy, terminal, failure, route, passthrough })))),
    ),
  );

  it.each(cases)("$policy, terminal $terminal, $failure, $route through tmux whose passthrough is $passthrough", ({ policy, terminal, failure, route, passthrough }) => {
    const capabilities = { terminal: { name: "iterm2" as const, evidence: terminal, source: "LC_TERMINAL=iTerm2" }, declared: new Set<string>() };
    const layers: Layer[] = [{ kind: "tmux", evidence: "declared", passthrough }];
    const sent = pick({ name: "test", encodings: [encoding(failure, route)] }, "x", { capabilities, policy, layers });
    const reaches = route === "native" || (route === "passthrough" && accepts(policy, passthrough, "ignored"));
    const sends = accepts(policy, terminal, failure) && reaches;
    expect(sent.bytes).toBe(
      !sends ? undefined : route === "native" ? `${ESC}]x${ESC}\\` : `${ESC}Ptmux;${ESC}${ESC}]x${ESC}${ESC}\\${ESC}\\`,
    );
    expect(sent.reason).toMatch(sends ? /^TEST/ : /^fallback: TEST/);
  });

  it("wraps once per layer, innermost first, so tmux in tmux doubles every ESC twice", () => {
    const layers: Layer[] = [{ kind: "tmux", evidence: "declared", passthrough: "declared" }, { kind: "tmux", evidence: "declared", passthrough: "declared" }];
    const sent = pick({ name: "test", encodings: [encoding("ignored", "passthrough")] }, "x", { capabilities: declareCapabilities(["TEST"], "other"), policy: "strict", layers });
    const once = `${ESC}Ptmux;${ESC}${ESC}]x${ESC}${ESC}\\${ESC}\\`;
    expect(sent.bytes).toBe(`${ESC}Ptmux;${once.replaceAll(ESC, ESC + ESC)}${ESC}\\`);
    expect(sent.reason).toBe("TEST through tmux passthrough, tmux passthrough: declared by the program is declared, strict");
  });

  it("gives the layer the program writes to the outermost envelope, so tmux in screen is screen's DCS inside tmux's", () => {
    const layers: Layer[] = [{ kind: "tmux", evidence: "declared", passthrough: "declared" }, { kind: "screen", evidence: "declared", passthrough: "declared" }];
    const sent = pick({ name: "test", encodings: [encoding("ignored", "passthrough")] }, "x", { capabilities: declareCapabilities(["TEST"], "other"), policy: "strict", layers });
    const forScreen = `${ESC}P${ESC}]x\x07${ESC}\\`;
    expect(sent.bytes).toBe(`${ESC}Ptmux;${forScreen.replaceAll(ESC, ESC + ESC)}${ESC}\\`);
    expect(sent.reason).toBe("TEST through tmux passthrough, screen passthrough: declared by the program is declared, strict");
  });

  it("says why a sequence screen would cut is not sent", () => {
    const long: Encoding<string> = { ...encoding("ignored", "passthrough"), encode: () => "y".repeat(800) };
    const sent = pick({ name: "test", encodings: [long] }, "", { capabilities: declareCapabilities(["TEST"], "other"), policy: "strict", layers: [{ kind: "screen", evidence: "declared", passthrough: "declared" }] });
    expect(sent).toEqual({ feature: "test", bytes: undefined, reason: "fallback: TEST: through screen: 800 bytes > 768", wrapped: false });
  });

  it.each<Intermediary>(["zellij", "editor"])("names %s as the layer a passthrough cannot cross", (kind) => {
    const sent = pick({ name: "test", encodings: [encoding("ignored", "impossible")] }, "x", { capabilities: declareCapabilities(["TEST"], "other"), policy: "strict", layers: [{ kind, evidence: "declared", passthrough: "declared" }] });
    expect(sent.reason).toBe(`fallback: TEST: ${kind} does not pass it`);
  });

  it("takes the first encoding the evidence allows, and falls past the rest", () => {
    const best = { ...encoding("misread", "native"), name: "BEST", encode: () => "best" };
    const plain = { ...encoding("ignored", "native"), name: "PLAIN", encode: () => "plain" };
    const capabilities = inferCapabilities(identifyTerminal({ TERM: "xterm-256color", TERM_PROGRAM: "iTerm.app" })).capabilities;
    const sent = pick({ name: "test", encodings: [best, plain] }, "", { capabilities, policy: "bestGuess", layers: [] });
    expect(sent.bytes).toBe("plain");
    expect(sent.reason).toBe("PLAIN: TERM_PROGRAM=iTerm.app is inferred, bestGuess");
  });
});

describe("a Progress in an App", () => {
  const later = () => new Promise((resolve) => setTimeout(resolve));

  async function run(writesToTerminal: boolean): Promise<{ log: TerminalSend[]; output: string }> {
    const log: TerminalSend[] = [];
    const host = { ...scriptedHost({ cols: 30, rows: 3 }), writesToTerminal };
    let progress: Progress | undefined;
    const app = new App({ host, surface: "inline", view: () => progress!, clock: fakeClock(0), terminalFeatures: { capabilities: declareCapabilities(["OSC 9;4"]), onSend: (send) => void log.push(send) } });
    progress = new Progress({ drawnBy: app });
    progress.updateTask(progress.addTask("x", { total: 4 }), { completed: 1 });
    void app.run();
    await later();
    app.stop();
    await later();
    return { log, output: host.output() };
  }

  it("mirrors its tasks in OSC 9;4, as one drawn by a Live does", async () => {
    const { log, output } = await run(true);
    expect(log.map((send) => send.bytes)).toEqual([`${ESC}]9;4;1;25${ESC}\\`, `${ESC}]9;4;0${ESC}\\`]);
    expect(output).toContain(`${ESC}]9;4;1;25${ESC}\\`);
  });

  it("writes none of it to a host whose output is not a terminal", async () => {
    const { log, output } = await run(false);
    expect(output).not.toContain(`${ESC}]9;4`);
    expect(log[0]?.reason).toMatch(/^not sent: not a terminal/);
  });
});

describe("route", () => {
  it("refuses a wrapped sequence a native layer would have to carry", () => {
    const native = { ...encoding("ignored", "passthrough"), routes: { tmux: "passthrough", screen: "passthrough", zellij: "impossible", editor: "native" } as const };
    const layers: Layer[] = [{ kind: "editor", evidence: "declared", passthrough: "declared" }, { kind: "tmux", evidence: "declared", passthrough: "declared" }];
    const sent = pick({ name: "test", encodings: [native] }, "x", { capabilities: declareCapabilities(["TEST"], "other"), policy: "strict", layers });
    expect(sent).toEqual({ feature: "test", bytes: undefined, reason: "fallback: TEST: editor does not pass a wrapped sequence", wrapped: false });
  });

  it("refuses screen inside tmux, since screen would end tmux's envelope at its ST", () => {
    const layers: Layer[] = [{ kind: "screen", evidence: "declared", passthrough: "declared" }, { kind: "tmux", evidence: "declared", passthrough: "declared" }];
    const sent = pick({ name: "test", encodings: [encoding("ignored", "passthrough")] }, "x", { capabilities: declareCapabilities(["TEST"], "other"), policy: "strict", layers });
    expect(sent).toEqual({ feature: "test", bytes: undefined, reason: "fallback: TEST: screen cannot carry another layer's passthrough", wrapped: false });
  });

  it("trusts an inferred passthrough under bestGuess even for a misread encoding: a closed one only drops it", () => {
    const sent = pick({ name: "test", encodings: [encoding("misread", "passthrough")] }, "x", { capabilities: declareCapabilities(["TEST"], "other"), policy: "bestGuess", layers: [{ kind: "tmux", evidence: "declared", passthrough: "inferred" }] });
    expect(sent.bytes).toBe(`${ESC}Ptmux;${ESC}${ESC}]x${ESC}${ESC}\\${ESC}\\`);
  });

  it("says a layer has no passthrough rather than blaming screen", () => {
    const sent = pick({ name: "test", encodings: [encoding("ignored", "passthrough")] }, "x", { capabilities: declareCapabilities(["TEST"], "other"), policy: "strict", layers: [{ kind: "zellij", evidence: "declared", passthrough: "declared" }] });
    expect(sent.reason).toBe("fallback: TEST: zellij has no passthrough");
  });
});

describe("identifyTerminal", () => {
  it("takes kitty's TERM beside an inherited TERM_PROGRAM for no named terminal, and WezTerm's borrowing for WezTerm", () => {
    expect(identifyTerminal({ TERM: "xterm-kitty", TERM_PROGRAM: "iTerm.app" }).terminal).toBe("other");
    expect(identifyTerminal({ TERM: "xterm-kitty", TERM_PROGRAM: "WezTerm" }).terminal).toBe("wezterm");
  });

  it("takes no inherited LC_TERMINAL for iTerm2 where a terminal names itself (VS Code started from iTerm2)", () => {
    expect(identifyTerminal({ TERM: "xterm-256color", TERM_PROGRAM: "vscode", LC_TERMINAL: "iTerm2" }).terminal).toBe("other");
    expect(identifyTerminal({ TERM: "tmux-256color", TMUX: "/tmp/t", TERM_PROGRAM: "tmux", LC_TERMINAL: "iTerm2" }).terminal).toBe("iterm2");
  });

  it.each(["constructor", "toString", "__proto__"])("names no terminal for TERM_PROGRAM=%s", (program) => {
    expect(identifyTerminal({ TERM: "xterm-256color", TERM_PROGRAM: program })).toEqual({ terminal: "other", intermediary: undefined, namedBy: undefined });
  });
});

describe("a Progress's terminal indicator", () => {
  function run(features: ConstructorParameters<typeof Console>[0]): TerminalSend[] {
    const log: TerminalSend[] = [];
    const console = new Console({ width: 30, colorSystem: null, forceTerminal: true, file: { write: () => {} }, environment: { env: { TERM: "xterm-256color" } }, ...features, terminalFeatures: { ...features?.terminalFeatures, onSend: (send) => void log.push(send) } });
    const progress = new Progress({ console, clock: fakeClock(), autoRefresh: false });
    progress.start();
    const id = progress.addTask("x", { total: 4 });
    progress.updateTask(id, { completed: 2 });
    progress.refresh();
    progress.stop();
    return log;
  }

  it("mirrors the tasks in OSC 9;4 on a terminal declared to read it, and takes it away on hand-back", () => {
    const log = run({ terminalFeatures: { capabilities: declareCapabilities(["OSC 9;4"]) } });
    expect(log.map((send) => send.bytes)).toEqual([`${ESC}]9;4;1;50${ESC}\\`, `${ESC}]9;4;0${ESC}\\`]);
    expect(log[0]?.reason).toBe("OSC 9;4: declared by the program is declared, strict");
  });

  it("reaches the terminal through a tmux whose passthrough is declared on", () => {
    const log = run({ terminalFeatures: { capabilities: declareCapabilities(["OSC 9;4"]), layers: [{ kind: "tmux", passthrough: "declared" }] } });
    expect(log[0]?.bytes).toBe(`${ESC}Ptmux;${ESC}${ESC}]9;4;1;50${ESC}${ESC}\\${ESC}\\`);
  });

  it("sends nothing on the environment's word alone, under either policy, and says why", () => {
    for (const policy of POLICIES) {
      const log = run({ environment: { env: { TERM: "xterm-256color", TERM_PROGRAM: "iTerm.app" } }, terminalFeatures: { policy } });
      expect(log.every((send) => send.bytes === undefined)).toBe(true);
      expect(log[0]?.reason).toBe(`fallback: OSC 9;4 misread where unsupported; TERM_PROGRAM=iTerm.app is inferred, ${policy}`);
    }
  });
});

describe("identifiedBy", () => {
  const answer = (text: string) => {
    const read = readVersionAnswer(text);
    if (read === undefined) throw new Error(`not an answer: ${text}`);
    return read;
  };
  const inferredIn = (env: Record<string, string>) => inferCapabilities(identifyTerminal(env));
  const withLayers = (layers: readonly Layer[], terminal = inferredIn({ TERM: "xterm-256color" }).capabilities.terminal) => ({ capabilities: { terminal, declared: new Set<string>() }, layers });

  it("reads a name off the table as no answer", () => {
    expect(readVersionAnswer("XTerm(388)")).toBeUndefined();
  });

  it("reads VTE's answer as vte, and zellij's only in the shape it sends", () => {
    expect(readVersionAnswer("VTE(7802)")).toEqual({ kind: "terminal", name: "vte", text: "VTE(7802)" });
    expect(readVersionAnswer("Zellij(0.41.2)")).toMatchObject({ kind: "layer", layer: "zellij" });
    expect(readVersionAnswer("Zellij 0.41.2")).toBeUndefined();
  });

  it("drops an inferred screen layer when the terminal answers, since screen neither answers nor forwards XTVERSION", () => {
    const known = inferredIn({ TERM: "screen-256color", STY: "1.pts" });
    expect(known.layers.map((layer) => layer.kind)).toEqual(["screen"]);
    const learned = identifiedBy(answer("kitty(0.35.2)"), known);
    expect(learned.layers).toEqual([]);
    expect(learned.capabilities.terminal).toEqual({ name: "kitty", evidence: "identified", source: "XTVERSION kitty(0.35.2)" });
  });

  it("keeps an editor layer, which a terminal's answer comes through", () => {
    const editor: Layer = { kind: "editor", evidence: "inferred", passthrough: "unknown" };
    expect(identifiedBy(answer("kitty(0.35.2)"), withLayers([editor])).layers).toEqual([editor]);
  });

  it.each<Evidence>(["declared", "confirmed"])("keeps a layer known as %s, whatever answered", (evidence) => {
    const tmux: Layer = { kind: "tmux", evidence, passthrough: "declared" };
    expect(identifiedBy(answer("kitty(0.35.2)"), withLayers([tmux])).layers).toEqual([tmux]);
  });

  it.each<Evidence>(["declared", "confirmed"])("keeps a terminal known as %s rather than replace it with a name", (evidence) => {
    const terminal = { name: "wezterm" as const, evidence, source: "the program" };
    expect(identifiedBy(answer("kitty(0.35.2)"), withLayers([], terminal)).capabilities.terminal).toEqual(terminal);
  });

  it("puts a multiplexer that answers for itself innermost, once", () => {
    const zellij = identifiedBy(answer("Zellij(0.41.2)"), inferredIn({ TERM: "screen-256color", STY: "1.pts" }));
    expect(zellij.layers).toEqual([{ kind: "zellij", evidence: "identified", passthrough: "unknown" }, { kind: "screen", evidence: "inferred", passthrough: "unknown" }]);
    expect(identifiedBy(answer("Zellij(0.41.2)"), zellij)).toEqual(zellij);
  });

  it("takes the terminal for other when a multiplexer the environment never saw answers, since its TERM named none past it", () => {
    // kitty started inside a zellij that set no ZELLIJ: TERM is zellij's, and reads as kitty.
    const known = inferredIn({ TERM: "xterm-kitty" });
    expect(known.capabilities.terminal.name).toBe("kitty");
    const learned = identifiedBy(answer("Zellij(0.41.2)"), known);
    expect(learned.capabilities.terminal).toMatchObject({ name: "other", evidence: "inferred" });
    const declared = { name: "kitty" as const, evidence: "declared" as const, source: "the program" };
    expect(identifiedBy(answer("Zellij(0.41.2)"), withLayers([], declared)).capabilities.terminal).toEqual(declared);
  });

  it.each<Evidence>(["declared", "confirmed"])("leaves a multiplexer known as %s where it was known", (evidence) => {
    const tmux: Layer = { kind: "tmux", evidence, passthrough: "declared" };
    const editor: Layer = { kind: "editor", evidence: "inferred", passthrough: "unknown" };
    expect(identifiedBy(answer("tmux 3.4"), withLayers([editor, tmux])).layers).toEqual([editor, tmux]);
  });

  it("moves an inferred multiplexer found deeper to the front, identified, without a second copy", () => {
    const tmux: Layer = { kind: "tmux", evidence: "inferred", passthrough: "unknown" };
    const editor: Layer = { kind: "editor", evidence: "inferred", passthrough: "unknown" };
    expect(identifiedBy(answer("tmux 3.4"), withLayers([editor, tmux])).layers).toEqual([{ ...tmux, evidence: "identified" }, editor]);
  });

  it("raises an inferred multiplexer to identified, keeping its passthrough", () => {
    expect(identifiedBy(answer("tmux 3.4"), inferredIn({ TERM: "tmux-256color", TMUX: "/tmp/t,1,0" })).layers).toEqual([{ kind: "tmux", evidence: "identified", passthrough: "unknown" }]);
  });
});
