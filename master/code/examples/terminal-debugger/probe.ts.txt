import { RichText, type Env, type TerminalFeatures } from "@promptctl/rich-js";
import { App, askTerminalIdentity, BrowserTerminalHost } from "@promptctl/rich-js/host";

export interface Profile {
  name: "LOCAL" | "SAMPLE";
  before: TerminalFeatures;
  after: TerminalFeatures;
  reply?: string;
}

// Documented reply shapes with illustrative versions. The input bytes drive
// the same identity probe as the local entry. No display is contacted.
const samples: [Env, string][] = [
  [{ TERM: "tmux-256color", TMUX: "/tmp/demo,1,0", LC_TERMINAL: "iTerm2" }, "tmux 3.7c"],
  [{ TERM: "xterm-kitty" }, "kitty(0.35.2)"],
  [{ TERM: "xterm-256color", TERM_PROGRAM: "iTerm.app" }, "iTerm2 3.5.0"],
  [{ TERM: "xterm-ghostty" }, "ghostty 1.0.0"],
  [{ TERM: "foot" }, "foot(1.16.2)"],
  [{ TERM: "xterm-256color", TERM_PROGRAM: "WezTerm" }, "WezTerm 20240203-110809-5046fc22"],
  [{ TERM: "alacritty" }, ""],
];

async function replay(env: Env, answer: string): Promise<Profile> {
  let reply: ((bytes: string) => void) | undefined;
  const response = answer ? `\x1bP>|${answer}\x1b\\` : "";
  class Fixture extends BrowserTerminalHost {
    override get env() { return env; }
  }
  const host = new Fixture({
    passWheel() {},
    terminal: {
      cols: 80, rows: 24,
      onResize: () => ({ dispose() {} }),
      onData(handler) { reply = handler; return { dispose() { reply = undefined; } }; },
      write(bytes) {
        const text = typeof bytes === "string" ? bytes : new TextDecoder().decode(bytes);
        const data = (text.includes("\x1b[>0q") ? response : "") + (text.includes("\x1b[c") ? "\x1b[?62;22c" : "");
        // [LAW:no-ambient-temporal-coupling] Deliver replies after the
        // outgoing write, the way the terminal input handler receives them.
        if (data) queueMicrotask(() => reply?.(data));
      },
    },
  });
  const app = new App({ host, surface: "alternate", view: new RichText("") });
  const before = app.terminalFeatures;
  const done = app.run();
  try {
    const after = await askTerminalIdentity(app) ?? before;
    return { name: "SAMPLE", before, after, reply: response ? JSON.stringify(response) : "No version answer" };
  } finally {
    app.stop();
    await done;
  }
}

export const profiles = () => Promise.all(samples.map(([env, reply]) => replay(env, reply)));
