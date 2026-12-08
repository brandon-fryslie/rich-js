/**
 * terminal-palette — a bundled theme pushed onto the terminal's own palette,
 * and the terminal's own given back.
 *
 * THIS IS A DEMO: `App.setPalette` (`src/host/app.ts`). On kitty the sixteen
 * ANSI colors, the foreground and the background become the theme's: the
 * swatches below are drawn with the terminal's own slots, so they change with
 * it, and so would any program started from here. Space sets the next theme,
 * `o` lets the palette go, and `q` quits; every way out gives the terminal its
 * own colors back. The environment's word that this is kitty is not enough
 * (a terminal without kitty's color stack would keep the colors), so the app
 * asks the terminal who it is and the palette is pushed once it answers.
 * `--declare` states it is kitty up front. The panel's last line is the send
 * log's latest word on the palette: sent, or why not.
 */

import { NodeTerminalHost } from "../../src/node/terminal-host.js";
import { App, askTerminalIdentity } from "../../src/host/index.js";
import { PALETTE, PALETTE_POP } from "../../src/core/terminal-requests.js";
import {
  CATPPUCCIN_MOCHA,
  DRACULA,
  GRUVBOX,
  MONOKAI,
  NORD,
  Panel,
  RichText,
  Style,
  TOKYO_NIGHT,
  declareCapabilities,
  type TerminalSend,
} from "../../src/index.js";

const host = new NodeTerminalHost();
if (!host.isTTY) {
  process.stderr.write("Error: terminal-palette requires an interactive terminal.\n");
  process.exit(1);
}

const THEMES = [
  ["monokai", MONOKAI],
  ["nord", NORD],
  ["gruvbox", GRUVBOX],
  ["dracula", DRACULA],
  ["tokyo night", TOKYO_NIGHT],
  ["catppuccin mocha", CATPPUCCIN_MOCHA],
] as const;

let shown = 0;
let lastWord = "nothing sent yet";
const onSend = (send: TerminalSend): void => {
  if (send.feature === PALETTE.name || send.feature === PALETTE_POP.name) lastWord = send.bytes === undefined ? send.reason : `${send.feature} sent`;
};

// Each slot drawn in the terminal's own color for it, so it follows the palette.
const swatches = (): RichText =>
  RichText.assemble(
    Array.from({ length: 16 }, (_, slot): (string | [string, Style])[] => [...(slot === 8 ? ["\n"] : []), [` ${slot.toString().padStart(2)} `, Style.parse(`on color(${slot})`)]]).flat(),
  );

const app = new App({
  host,
  surface: "inline",
  quitKeys: ["q", "ctrl+c"],
  terminalFeatures: {
    ...(process.argv.includes("--declare") ? { capabilities: declareCapabilities([], "kitty") } : {}),
    onSend,
  },
  view: () => {
    const held = THEMES.find(([, theme]) => app.palette === theme);
    const body = RichText.assemble([
      swatches(),
      `\n\npalette  ${held === undefined ? "the terminal's own" : held[0]}\n`,
      [`log      ${lastWord}`, Style.parse("dim")],
      ["\n\nspace next theme · o the terminal's own · q quits", Style.parse("dim")],
    ]);
    return new Panel(body, { title: "terminal-palette", expand: false });
  },
});

let letGo: (() => void) | undefined = app.setPalette(THEMES[shown]![1]);
// One palette at a time: the last is let go before the next is set.
const choose = (next: number | undefined): void => {
  letGo?.();
  letGo = undefined;
  if (next !== undefined) {
    shown = next;
    letGo = app.setPalette(THEMES[shown]![1]);
  }
};
app.onKey((press) => {
  if (press.key === "space") choose((shown + 1) % THEMES.length);
  if (press.character === "o") choose(undefined);
});

// Settled now, so a frame that throws while the ask is out is held here, not
// left an unhandled rejection; it is rethrown when awaited below.
const ended = app.run().then(
  () => undefined,
  (error: unknown) => ({ error }),
);
const learned = await askTerminalIdentity(app);
// A key may have stopped the app while the ask was out.
if (app.phase === "running" && learned !== undefined) app.terminalFeatures = { ...learned, onSend };
const outcome = await ended;
if (outcome !== undefined) throw outcome.error;
