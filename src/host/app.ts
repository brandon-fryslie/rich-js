/**
 * App — the runtime a terminal application runs in: it takes the terminal,
 * paints one renderable on it every frame, and hands the terminal back on
 * every path out.
 *
 * [LAW:single-enforcer] Every change this runtime makes to the terminal —
 * the alternate screen, pointer reporting, the hidden cursor, raw mode, its
 * lasting changes, and what the painter commits: each frame's declarations,
 * the pointer and chrome settled between frames, a reattached client's resend
 * — is made by `enter`, `notify`, `change`, `setPalette` and the painter, and
 * undone by the steps `release` lists, the painter's hand-back among them. A
 * lasting change the app makes (the kitty keyboard, a notification's click
 * report, the palette, one a subclass keeps through `change`, the last two
 * made again on every take) is held on the
 * take's `ExitStack` with the undo decided with it, so the hand-back unwinds
 * every one in one step and names none of their kinds. The painter holds its own (the title saved).
 * Stopping, suspending, an error in a frame, a take that fails and the program
 * ending by a signal or a crash all hand the terminal back through that one
 * list, so no exit path can hold a shorter one.
 *
 * [LAW:no-silent-failure] A hand-back is attempted whole (`attemptEach`): a
 * step that throws does not keep the steps after it from running, and what
 * every step threw is raised once all have run — `run` rejects with it, or,
 * when the program is ending under the app, it is thrown to the host's exit
 * handler, which reports it and lets the program end as it was going to.
 *
 * [LAW:no-ambient-temporal-coupling] An exit is honored wherever it is asked,
 * a view or a measurement included: it is the app's own act, so it runs
 * between passes and its withdraws are not writes the view makes. The phase
 * then says who holds the terminal, and a frame drawn for a terminal handed
 * back mid-frame is not painted. What the app is told to show — its timeline,
 * rate, terminal, features, pointer and chrome — is a write, and a render pass
 * is refused one (`refuseRenderWrite`), as the console refuses its requests.
 *
 * [LAW:one-source-of-truth] The frame on screen is one value: the rows last
 * painted, carrying on every cell where its owner drew it (`core/anchor`).
 * Nothing about it is cached beside it, so a resize invalidates nothing — it
 * is input to the next frame, which replaces the rows and their anchors at
 * once. An event arriving before that repaint lands on the frame on screen,
 * which is the one the user pointed at.
 *
 * [LAW:locality-or-seam] The terminal's bytes are identical under every host
 * and live here: entering and leaving the alternate screen, the cursor, the
 * frame's encoding. What differs per host — whether the program can end
 * under us, how it is suspended — is the `TerminalHost`'s, so the same app
 * runs in node and in a browser with no path of its own for either.
 *
 * [LAW:single-enforcer] Input has one reader: the app subscribes to its
 * host's bytes once and parses them (`host/input`), so a program hears keys
 * and the pointer as events and never decodes a byte. The quit keys are
 * checked here, before any handler hears the key, so nothing a program binds
 * — a focused field in a `WidgetApp` included — can swallow them.
 */

import { frameRate, systemClock, type Clock, type FrameRate } from "../core/clock.js";
import { ColorDepth, resolveTerminal, type TerminalColors } from "../core/color.js";
import { attemptEach } from "../core/attempt.js";
import { raised } from "../core/attempt-all.js";
import { Console, type AppNotifyOptions, type ConsoleOptions, type RaisedNotification } from "../core/console.js";
import { ExitStack, type Lasting, type Undo } from "../core/exit-stack.js";
import { PALETTE, PALETTE_POP, notificationClick, pointerShape, type Chrome, type NotificationClick, type ParsedPointerShape, type PointerShape } from "../core/terminal-requests.js";
import { chromeState, type TerminalState } from "../core/terminal-state.js";
import { identifyTerminal, type TerminalIdentity } from "../core/terminal-identity.js";
import { decisionWrite, notSent, sender, sendLog, type DecideRequest, type SendOutput, type TerminalFeature, type TerminalFeatures, type TerminalStack, type TerminalSend, type TerminalWrite } from "../core/terminal-capabilities.js";
import { Segment } from "../core/segment.js";
import { SurfaceRenderer, type Surface } from "../core/paint.js";
import { fitHeight, render, type HostFrame, type FrameHost, type Renderable } from "../core/protocol.js";
import { refuseRenderWrite } from "../core/state.js";
import type { Unsubscribe } from "../core/subscription.js";
import { Timeline } from "../core/timeline.js";
import { drawView, frameNow, hostView, undrawn, type FrameSays, type HostTime, type View } from "../core/view.js";
import { hostEnvironment } from "./host-environment.js";
import { InputParser, keyName, parseKeyName, type KeyboardProtocol, type KeyEvent, type TerminalMouseEvent, type TerminalReply } from "./input.js";
import type { TerminalHost } from "./terminal-host.js";

/**
 * Where an app is in its life. `idle` has not run; `running` holds the
 * terminal and paints; `suspended` has handed it back until the host resumes
 * the program; `stopped` has handed it back for good.
 */
export type AppPhase = "idle" | "running" | "suspended" | "stopped";

// [LAW:one-source-of-truth] How a frame draws — its glyphs, the colors the
// program says its terminal has (which the palette stands in for while the
// terminal holds one: `App.draw`), the style names it knows, what happens to a style it
// cannot resolve, markup and highlighting — is the console's to say, so App takes those options as the
// console declares them. This list is both the type and what is copied: the
// host alone decides the console's size, colors and sink, so no other
// property of the options object reaches it, whatever the object carries.
const DRAW_OPTIONS = ["asciiOnly", "reducedMotion", "textOrder", "terminal", "theme", "onStyleError", "markup", "highlight", "highlighter", "terminalFeatures"] as const;
type DrawOption = (typeof DRAW_OPTIONS)[number];
type DrawOptions = Readonly<Pick<ConsoleOptions, DrawOption>>;

function drawOptions(options: DrawOptions): Pick<ConsoleOptions, DrawOption> {
  const picked: Pick<ConsoleOptions, DrawOption> = {};
  const copy = <K extends DrawOption>(key: K): void => {
    picked[key] = options[key];
  };
  DRAW_OPTIONS.forEach(copy);
  return picked;
}

export interface AppOptions extends DrawOptions {
  /** The terminal the app runs on. The app starts and stops it. */
  readonly host: TerminalHost;
  readonly surface: Surface;
  /**
   * What the app draws: a renderable, or a function asked for one once per
   * frame — so a view of the app's state is drawn from the state as it is at
   * that frame. What moves in it is an `Animation` placed there, drawn at the
   * frame's time on the app's `timeline`, which says when it changes, so the
   * app knows when to paint again.
   */
  readonly view: View;
  /** What the app reads the time from and ticks on. The platform's, unless given. */
  readonly clock?: Clock;
  /**
   * The map from the clock to the time the view is drawn for (`Timeline`).
   * Playing from 0 when the host is made, at the clock's pace, unless given
   * — so a tween in the view starts when the host is made, not when the clock
   * began; `app.timeline` reads and replaces it.
   */
  readonly timeline?: Timeline;
  /**
   * How often the app paints while what it shows moves every moment — a
   * frame that says it moves. A frame held until a
   * moment is painted at that moment, whatever the rate. 30 frames a second,
   * unless given.
   */
  readonly rate?: FrameRate;
  /**
   * The keys that stop the app, by `keyName`, heard before any `onKey`
   * handler. `["ctrl+c"]` unless given; `[]` leaves every key to the program.
   * A name no key goes by throws here.
   */
  readonly quitKeys?: readonly string[];
  /**
   * `"kitty"`: ask the terminal for the kitty keyboard protocol each time the
   * app takes it, and where it answers, hear the keys legacy encoding confuses
   * — Escape, Ctrl+I beside Tab, Alt chords — unambiguously. The ask is a round
   * trip a program's own asks wait behind, so it is the program's to ask for.
   * `"legacy"` unless given.
   */
  readonly keyboard?: KeyboardProtocol;
}

const DEFAULT_RATE = frameRate(30);
const DEFAULT_QUIT_KEYS: readonly string[] = ["ctrl+c"];

// Button presses, motion and the wheel, in the SGR encoding: coordinates as
// decimal numbers, so a terminal wider than 223 columns still reports them.
// The terminal reports a pointer by its row on the screen, and an inline
// frame does not know which row of the screen it starts on, so only the
// alternate surface gets them.
const POINTER: Record<Surface, { readonly on: string; readonly off: string }> = {
  alternate: { on: "\x1b[?1006h\x1b[?1000h\x1b[?1003h", off: "\x1b[?1003l\x1b[?1000l\x1b[?1006l" },
  inline: { on: "", off: "" },
};

// Bracketed paste: the terminal marks a paste, so it arrives as one event and
// never as the keys it holds. Both surfaces, since a paste has no position.
const BRACKETED_PASTE = { on: "\x1b[?2004h", off: "\x1b[?2004l" } as const;

// Focus reports: the terminal says when its window takes focus and loses it.
// tmux with `focus-events on` (off by default) reports focus-in when a client
// attaches, which is the moment a passthrough's state — forgotten by the new
// client's terminal — is sent again; without it, only a reattach that changes
// the size is seen. A terminal without them ignores both.
const FOCUS_REPORTS = { on: "\x1b[?1004h", off: "\x1b[?1004l" } as const;

// The kitty keyboard protocol, where a program asks for it (`keyboard`): asked
// for (`CSI ? u`), pushed only where the terminal answers, popped on hand-back.
// Flag 1 reports the keys legacy encoding makes ambiguous (Escape, Ctrl+I
// beside Tab, Alt chords) unambiguously; flag 4 adds to each the shifted key,
// so Alt+Shift+1 is `meta+!` as legacy names it, and the base-layout key, so a
// shortcut is named the same on every layout. A terminal that does not answer
// keeps legacy keys: the push, and its pop with it, are decided by the
// terminal's own answer, never by what the features infer. `unpushed` is why
// it is not pushed, or `undefined` where the terminal answered.
const KITTY_KEYBOARD_QUERY = "\x1b[?u";
const KITTY_KEYBOARD_POP: TerminalSend = { feature: "kitty keyboard", bytes: "\x1b[<u", reason: "undoes the kitty keyboard push", wrapped: false };
const kittyKeyboard = (unpushed: string | undefined): Lasting => ({
  made: unpushed === undefined ? { feature: "kitty keyboard", bytes: "\x1b[>5u", reason: "the terminal answered the kitty keyboard query", wrapped: false } : notSent("kitty keyboard", `not sent: ${unpushed}`),
  undo: { send: KITTY_KEYBOARD_POP, idempotent: false },
});
const isKittyKeyboardReply = (reply: TerminalReply): boolean => reply.kind === "csi" && /^\?\d+u$/.test(reply.body);

/**
 * A turn of the wheel, where the pointer was when it turned: `lines` is
 * positive towards the end of the content, a line a notch.
 */
export interface WheelEvent {
  readonly x: number;
  readonly y: number;
  readonly lines: number;
}

// The sideways wheel is not here: nothing scrolls by columns, inside an app or
// around it.
const WHEEL_LINES = { scroll_up: -1, scroll_down: 1 } as const;
type WheelTurn = Extract<TerminalMouseEvent, { type: keyof typeof WHEEL_LINES }>;

/** A pointer event `onMouse` hears: every one but the vertical wheel, which is `onWheel`'s. */
export type AppMouseEvent = Exclude<TerminalMouseEvent, WheelTurn>;

// Primary Device Attributes. Every VT100 descendant answers it, and a terminal
// answers in the order it was asked, so its reply, sent after an ask's queries,
// says every reply to them that is coming has come.
const DA1 = "\x1b[c";
const isDa1Reply = (reply: TerminalReply): boolean => reply.kind === "csi" && reply.body.startsWith("?") && reply.body.endsWith("c");

/**
 * How an ask ended, with the replies heard before it did. `answered`: the
 * terminal answered DA1, so a query with no reply among `replies` is one it
 * does not support. `timeout`: it answered nothing in time, DA1 included.
 * `left`: the app handed the terminal back first. `unasked`: the host writes
 * to no terminal, so nothing was asked.
 */
export interface Asked {
  readonly ended: "answered" | "timeout" | "left" | "unasked";
  readonly replies: readonly TerminalReply[];
}

export interface AskOptions {
  /** Seconds to wait for a terminal that answers nothing. Half a second, unless given. */
  readonly timeout?: number;
}

const DEFAULT_ASK_TIMEOUT = 0.5;

// The ask in flight: the replies heard so far, and how it ends.
interface Asking {
  readonly replies: TerminalReply[];
  finish(ended: Asked["ended"]): void;
}

const isWheelTurn = (event: TerminalMouseEvent): event is WheelTurn => event.type in WHEEL_LINES;

// The console an App draws on, and the only one that raises a notification with
// a click report: a report is typed at whatever reads the terminal once no app
// hears it, so the app that hears the clicks is the one that asks for them, and
// withdraws what it asked for as it leaves the terminal.
class DrawingConsole extends Console {
  constructor(
    options: ConsoleOptions,
    // The app's road to its host, which outlives every console it draws with.
    private readonly road: SendOutput,
  ) {
    super(options);
  }

  notifyHeard(title: string, body: string | undefined, options: AppNotifyOptions): RaisedNotification {
    return this.raise(title, body, options);
  }

  // [LAW:single-enforcer] A lasting change the app keeps, and its undo,
  // decided through the one gate every request takes: nothing is changed
  // where no one is at a terminal, or where the output is captured.
  lasting(decide: (request: DecideRequest) => Lasting): Lasting {
    return decide((feature, value) => this.decideRequest(feature, value));
  }

  // [LAW:single-enforcer] What this console writes takes the app's road, so
  // the host has one send log whichever console draws on it now: a request
  // made from a log handler is heard after the rest of the frame it was
  // hearing.
  protected override transmit(decide: () => TerminalWrite): void {
    this.road(decide);
  }
}

export class App implements FrameHost {
  private readonly host: TerminalHost;
  private readonly surface: Surface;
  private readonly view: Renderable;
  private readonly _clock: Clock;
  // The clock moment this app began: what its default timeline plays from,
  // and what a renderable view is drawn for the time since (`HostTime`).
  private readonly _epoch: number;
  private _timeline: Timeline;
  private _rate: FrameRate;
  // The timer painting frames, and the rate it was started at.
  private ticking: { readonly rate: FrameRate; readonly stop: Unsubscribe } | null = null;
  // What the frame on screen says about when it changes, on the clock.
  // Before a frame, nothing.
  private said: FrameSays = undrawn(0);
  // The one wait for the frame's `validUntil`, armed after each frame.
  private waking: Unsubscribe | null = null;
  // [LAW:one-source-of-truth] The host is the console's whole environment:
  // its size, the colors the program says it has, where bytes go. Every frame
  // renders with this console's options, drawn against the palette while the
  // terminal holds one (`draw`), and is encoded for its destination.
  private console: DrawingConsole;
  private drawing: Pick<ConsoleOptions, DrawOption>;
  // [LAW:single-enforcer] One ask at a time, through the one input reader:
  // the next waits on the last, and the hand-back ends the one in flight.
  private asking: Asking | null = null;
  private asked: Promise<unknown> = Promise.resolve();
  // DA1 replies still owed to asks that timed out. A terminal answers in the
  // order it was asked, so every reply before the last of them belongs to an
  // ask that has ended, and none reaches the ask after it.
  private owedDa1 = 0;

  private _phase: AppPhase = "idle";
  // [LAW:one-source-of-truth] This take of the terminal: the lasting changes
  // it made, each with the undo decided with it, which its hand-back unwinds
  // and nothing else does. Between takes it is the record the next take
  // begins with, so no change is made on one its hand-back does not unwind.
  // An ask's answer acts only on the take that asked, since a hand-back can
  // run between the answer and its handler.
  // [LAW:single-enforcer] Every decision the app writes to its host goes out
  // here, then to one send log: the painter's frames, the take's lasting
  // changes and its drawing console's requests alike, so a log handler that
  // writes is heard in byte order.
  private readonly send: SendOutput = sender((bytes) => this.host.write(bytes), sendLog(() => this.console.terminalFeatures));
  private take: Take = this.newTake();
  // What `change` and `setPalette` keep, made on every take until it is let go.
  private readonly kept = new Set<Kept>();
  // The pointer's shape the app wants shown, declared on every frame: what the
  // terminal was actually sent is the painter's commit's to remember.
  private pointer: ParsedPointerShape = pointerShape("default");
  // The chrome the app wants shown, declared on every frame as the pointer is.
  private _chrome: Chrome = {};
  private readonly keyboard: KeyboardProtocol;
  private _frame: readonly (readonly Segment[])[] = [];
  private readonly painter: SurfaceRenderer;
  private refreshQueued = false;
  private subscriptions: Unsubscribe[] = [];
  private readonly paintHandlers = new Set<(frame: readonly (readonly Segment[])[]) => void>();
  private readonly keyHandlers = new Set<(press: KeyEvent) => void>();
  private readonly pasteHandlers = new Set<(text: string) => void>();
  private readonly clickHandlers = new Set<(click: NotificationClick) => void>();
  private readonly mouseHandlers = new Set<(event: AppMouseEvent) => void>();
  private readonly wheelHandlers = new Set<(wheel: WheelEvent) => boolean>();
  private readonly quitKeys: ReadonlySet<string>;
  private readonly input: InputParser;
  private settle: (ending: Ending, errors: readonly unknown[]) => void = () => {};

  constructor(options: AppOptions) {
    this.host = options.host;
    this.input = new InputParser(
      {
        key: (press) => this.key(press),
        mouse: (event) => this.mouse(event),
        reply: (reply) => this.reply(reply),
        paste: (text) => this.hear(this.pasteHandlers, text),
        focus: (focused) => {
          if (focused) this.reattached();
        },
      },
      options.host.inputChunks,
    );
    this.surface = options.surface;
    this.view = hostView(options.view);
    this._clock = options.clock ?? systemClock();
    this._epoch = this._clock.now();
    this._timeline = options.timeline ?? Timeline.play(this._epoch);
    this._rate = options.rate ?? DEFAULT_RATE;
    this.keyboard = options.keyboard ?? "legacy";
    this.quitKeys = new Set((options.quitKeys ?? DEFAULT_QUIT_KEYS).map(parseKeyName));
    this.drawing = drawOptions(options);
    this.console = this.drawingConsole();
    // The painter reads the features of the console that draws now, so what
    // `terminalFeatures` learns reaches the next commit.
    this.painter = new SurfaceRenderer(options.surface, this.send, () => this.console.terminalFeatures, this.host.writesToTerminal);
  }

  /**
   * The colors the program says its terminal has: those a cell that sets none
   * is drawn in, and the sixteen an ANSI color names — as given, or as the
   * color depth assumes (`resolveTerminal`). Frames are drawn against these,
   * and against `palette` instead while the terminal holds one.
   */
  get terminal(): TerminalColors {
    return resolveTerminal(this.console.options.terminal, this.console.colorSystem ?? ColorDepth.TRUECOLOR);
  }

  /**
   * Say the terminal has `terminal`'s colors — what `terminalColors` learned,
   * say. Frames are drawn against them from the next frame on, or, while the
   * terminal holds the app's palette, once it is let go.
   */
  set terminal(terminal: TerminalColors) {
    refuseRenderWrite(undefined);
    // [LAW:one-source-of-truth] The console is the one holder of the colors
    // the program says its terminal has, so they change by a new console, not
    // beside the old one.
    this.drawing = { ...this.drawing, terminal };
    this.console = this.drawingConsole();
    this.refresh();
  }

  /** What the app may send its terminal, and how it knows: its console's. */
  get terminalFeatures(): TerminalFeatures {
    return this.console.terminalFeatures;
  }

  /** Decide what to send from `features` from the next send on — what `askTerminalIdentity` learned, say. */
  set terminalFeatures(features: TerminalFeatures) {
    refuseRenderWrite(undefined);
    if (this._phase === "stopped") throw new Error("App.terminalFeatures: a stopped app has handed its terminal back for good");
    this.drawing = { ...this.drawing, terminalFeatures: features };
    this.console = this.drawingConsole();
    // What the old features refused is still unsent, so the next paint's
    // commit decides it again under these: all but a refused save of the
    // terminal's title, which the program's title has already gone over.
    // A kept change this take refused is decided again under these too, so
    // one refused for want of evidence is made once the evidence arrives. One
    // this take made stands: its undo was decided with it (`ExitStack`).
    // Every one is decided whatever another's write throws.
    const refused = this._phase === "running" ? [...this.kept].filter((kept) => this.take.made.get(kept)?.kind === "refused") : [];
    const errors = attemptEach(refused.map((kept) => () => this.make(kept)));
    if (errors.length > 0) throw raised(errors, "App.terminalFeatures: deciding the kept changes again");
    this.refresh();
  }

  /**
   * The colors `setPalette` pushed, while the terminal holds them: frames are
   * drawn against these, and against `terminal` otherwise. `undefined` while
   * no palette is set, while it is refused, and once it is let go or popped.
   */
  get palette(): TerminalColors | undefined {
    return [...this.take.made].find(([kept, made]) => kept.colors !== undefined && made.kind === "made" && made.record.state === "held")?.[0].colors;
  }

  /** What the environment the app's host gives says its terminal is (`identifyTerminal`). */
  get terminalIdentity(): TerminalIdentity {
    return identifyTerminal(hostEnvironment(this.host).env);
  }

  /**
   * Ask the terminal: write `queries`, then DA1, and resolve with the replies
   * heard before DA1's, or before the timeout or the app handing the terminal
   * back. It rejects only when writing to the terminal throws. Asks run one
   * after another, and only while the app runs: it holds raw mode and reads
   * the input, so a reply reaches the ask and never a key handler. A reply no
   * ask is waiting for is dropped. `queries` must not ask for DA1 itself: its
   * reply would end the ask early.
   */
  ask(queries: readonly string[], options: AskOptions = {}): Promise<Asked> {
    // An ask before the app runs is a mistake in the program; one after it
    // stopped ends `left`, so the error that stopped it is the one heard.
    if (this._phase === "idle") throw new Error("App.ask: an app asks its terminal once it runs, and this one has not started");
    const timeout = options.timeout ?? DEFAULT_ASK_TIMEOUT;
    if (!(timeout > 0 && Number.isFinite(timeout))) throw new RangeError(`App.ask: a timeout is a positive, finite number of seconds, not ${timeout}`);
    const turn = this.asked.then(() => this.askNow(queries, timeout));
    // One ask's failure is its caller's; the asks queued after it still run.
    this.asked = turn.catch(() => undefined);
    return turn;
  }

  // The one way the app builds the console it draws with.
  private drawingConsole(): DrawingConsole {
    return new DrawingConsole({ ...this.drawing, environment: hostEnvironment(this.host) }, this.send);
  }

  private askNow(queries: readonly string[], timeout: number): Promise<Asked> {
    return new Promise((resolve) => {
      if (this._phase !== "running") return resolve({ ended: "left", replies: [] });
      if (!this.host.writesToTerminal) return resolve({ ended: "unasked", replies: [] });
      // Written before the ask takes the input, so a write that throws leaves
      // no ask in flight and no timer armed.
      this.host.write(queries.join("") + DA1);
      const replies: TerminalReply[] = [];
      const timer = this._clock.at(this._clock.now() + timeout, () => {
        this.owedDa1++;
        asking.finish("timeout");
      });
      const asking: Asking = {
        replies,
        finish: (ended) => {
          timer();
          this.asking = null;
          // [LAW:single-enforcer] Every way an ask ends goes through here, so
          // what the parser held for its replies is settled on every one.
          this.input.awaitReplies(false);
          resolve({ ended, replies });
        },
      };
      this.asking = asking;
      this.input.awaitReplies(true);
    });
  }

  get phase(): AppPhase {
    return this._phase;
  }

  /** The clock the app reads the time from: where the host time a `Timeline` operation takes is read. */
  get clock(): Clock {
    return this._clock;
  }

  /** The map from the clock to the time the view is drawn for. */
  get timeline(): Timeline {
    return this._timeline;
  }

  /**
   * Replace the timeline and paint the frame for the time it now maps the
   * clock's now to, so a seek shows where it sought, once. Paused, the frame
   * then holds: nothing drawn for a held time changes, so the app waits on
   * nothing until the timeline plays again, and paints when asked.
   */
  set timeline(timeline: Timeline) {
    refuseRenderWrite(undefined);
    this._timeline = timeline;
    this.refresh();
  }

  /** How often the app paints while what it shows moves every moment. */
  get rate(): FrameRate {
    return this._rate;
  }

  /**
   * Set how often the app paints: an animation under way goes on at the new
   * rate from its next frame, without a frame lost or one painted twice.
   */
  set rate(rate: FrameRate) {
    refuseRenderWrite(undefined);
    this._rate = rate;
    this.tick();
  }

  /** The rows on screen now, as painted: what a pointer event lands on. */
  get frame(): readonly (readonly Segment[])[] {
    return this._frame;
  }

  /**
   * The frame this app draws now (`FrameHost`): the clock's now, through the
   * timeline, on a frame it is the host of. Its time is what a moment heard
   * between frames — a key — is stamped with, so it is on the clock the
   * frame is.
   */
  frameNow(): HostFrame {
    return frameNow(this, this._time());
  }

  private _time(): HostTime {
    return { now: this._clock.now(), epoch: this._epoch, timeline: this._timeline };
  }

  /**
   * Take the terminal, paint the first frame, and resolve when the app stops
   * — or reject with the error a frame threw or `fail` was given, the terminal
   * handed back first.
   * When the program ends under the app, `run` does not settle: nothing after
   * it runs, as nothing after it would have without the app. An app runs once.
   */
  // [LAW:types-are-the-program] Async, so the promise is the one channel:
  // whatever taking the terminal or painting its first frame throws — an error
  // raised after the app ended included — rejects it rather than escaping `run`.
  async run(): Promise<void> {
    if (this._phase !== "idle") throw new Error(`App.run: an app runs once, and this one is ${this._phase}`);
    const ran = new Promise<void>((resolve, reject) => {
      this.settle = (ending, errors) => {
        // The rest of a crash — its report, then its exit — is still running,
        // and code resumed after `run` would run inside it; what the hand-back
        // threw goes to the host, which reports it.
        if (ending === "ended") {
          if (errors.length > 0) throw raised(errors, APP_ENDED);
          return;
        }
        if (errors.length > 0) return reject(raised(errors, APP_ENDED));
        resolve();
      };
    });
    this._phase = "running";
    // Each subscription is held as it is made, so one that throws leaves the
    // ones before it to be released. A take that fails part-way is released
    // whole, since nothing records how far it got: a step it never reached is
    // undone anyway — the alternate screen's leave among them, which on an
    // xterm restores whatever cursor was saved before.
    try {
      this.host.start();
      this.subscriptions.push(this.host.onData((chunk) => this.input.feed(chunk)));
      // A reattached tmux client is often a terminal of another size.
      this.subscriptions.push(
        this.host.onResize(() => {
          this.reattached();
          this.refresh();
        }),
      );
      // The program is ending under the app — by a signal, a crash, or an
      // exit the app's own code never saw. Ending hands the terminal back,
      // and the program then ends as it was going to.
      this.subscriptions.push(this.host.onExit(() => this.end("ended", [])));
    } catch (error) {
      this.end("stopped", [error]);
      return ran;
    }
    try {
      this.show();
    } catch (late) {
      // [LAW:one-source-of-truth] `run`'s outcome is one promise. An error the
      // first frame raised after the app ended — `fail` then a throw — joins
      // what the ending already settled, rather than replacing it and leaving
      // that rejection unheard.
      return ran.then(
        () => Promise.reject(late),
        (first: unknown) => Promise.reject(raised([first, late], APP_ENDED)),
      );
    }
    return ran;
  }

  /**
   * Paint a new frame from the view, once, in a later task: every change made
   * before then lands in the one frame.
   *
   * [LAW:no-ambient-temporal-coupling] A task, not a microtask. Input is read
   * between tasks, so a view whose every frame asks for another still hears
   * its keys — Ctrl+C included — where a microtask chain would starve them
   * for as long as it ran.
   */
  refresh(): void {
    if (this.refreshQueued) return;
    this.refreshQueued = true;
    setTimeout(() => {
      // A frame painted since it was asked for — a tick — drew every change
      // made before it, so there is nothing left to paint.
      if (!this.refreshQueued) return;
      this.refreshQueued = false;
      // [LAW:types-are-the-program] Only a running app holds the terminal; a
      // suspended one repaints when it resumes, and a stopped one never does.
      if (this._phase === "running") this.paint();
    });
  }

  /**
   * Hand the terminal to whatever launched the program, and take it back and
   * repaint when that resumes it. What sends the app here is the app's own —
   * in raw mode Ctrl+Z arrives as a key.
   */
  // Async, as `run` is: what the hand-back, the host's suspend or the resume
  // throws after the app has ended rejects the promise.
  async suspend(): Promise<void> {
    if (this._phase !== "running") return;
    this._phase = "suspended";
    // Handed back now, before anything waits: whoever suspends reads a
    // terminal already given back.
    const errors = attemptEach(this.release());
    // [LAW:single-enforcer] The phase says who holds the terminal: a step that
    // stopped the app — from the send log, say — handed it back for good, and a
    // hand-back that failed ends it. Either way the job is not suspended. That
    // stop has already settled `run`, so what a later step threw goes to
    // whoever suspended.
    if (this._phase !== "suspended" || errors.length > 0) return this.end("stopped", errors);
    try {
      await this.host.suspend();
    } catch (error) {
      return this.end("stopped", [error]);
    }
    // Stopped while suspended — by a signal, say: the terminal is already
    // handed back for good.
    if (this._phase !== "suspended") return;
    this._phase = "running";
    this.show();
  }

  // Take the terminal and paint the frame the app shows now: the first take,
  // and each resume. One that throws ends the app with that error.
  private show(): void {
    try {
      this.enter();
      this.paint();
      this.tick();
    } catch (error) {
      this.end("stopped", [error]);
    }
  }

  /**
   * Hear each frame once it is on screen — what `frame` now returns. A
   * handler that throws fails the app as a frame that throws does.
   */
  onPaint(handler: (frame: readonly (readonly Segment[])[]) => void): Unsubscribe {
    this.paintHandlers.add(handler);
    return () => this.paintHandlers.delete(handler);
  }

  /**
   * Hear every key the app does not quit on, by the `KeyEvent` the terminal
   * reported; `keyName` names it. A handler that throws fails the app.
   */
  onKey(handler: (press: KeyEvent) => void): Unsubscribe {
    this.keyHandlers.add(handler);
    return () => this.keyHandlers.delete(handler);
  }

  /**
   * Hear every paste, as the text pasted, each line break `\n`: one event, not
   * the keys it holds, so a pasted line break submits nothing and a pasted
   * quit key quits nothing. A handler that throws fails the app.
   */
  onPaste(handler: (text: string) => void): Unsubscribe {
    this.pasteHandlers.add(handler);
    return () => this.pasteHandlers.delete(handler);
  }

  /**
   * A click on a notification raised with `reportClicks` (kitty): the id
   * `Console.notify` returned, and the button clicked, 1-based, or `undefined`
   * for the notification itself. It is heard only while the app holds the
   * terminal; a click after the app has ended is typed at whatever reads next.
   */
  onNotificationClick(handler: (click: NotificationClick) => void): Unsubscribe {
    this.clickHandlers.add(handler);
    return () => this.clickHandlers.delete(handler);
  }

  /**
   * Raises a desktop notification, as `Console.notify` does, and with the
   * buttons and click report only an app asks for. A click on one is heard as
   * `onNotificationClick` while the app runs. The app withdraws each notification
   * it asked to hear when it leaves the terminal, so no click reaches whatever
   * reads the terminal next. Returns the id a click names. Only while running.
   */
  notify(title: string, body?: string, options: AppNotifyOptions = {}): string {
    refuseRenderWrite(undefined);
    if (this._phase !== "running") throw new Error(`App.notify: an app notifies while it runs, and this one is ${this._phase}`);
    const { id, notification, close } = this.console.notifyHeard(title, body, options);
    // A click report is a lasting change where its close can be sent (kitty's
    // OSC 99): until it is closed, a click is typed at whatever reads the
    // terminal. Its close was decided with its raise, and it lasts for this
    // take alone. Elsewhere nothing reports a click, so nothing is left open.
    if (options.reportClicks === true && close.bytes !== undefined) this.take.exits.make({ made: notification, undo: { send: close, idempotent: true } });
    else this.console.send(() => decisionWrite(notification));
    return id;
  }

  /**
   * Keeps a lasting change on the terminal for as long as the app holds it:
   * made on every take — now if the app runs, at `run`, and again on each
   * resume after `suspend` — and undone by every hand-back, on a stop, a
   * failure or a suspend alike. `change` names the request that makes it and
   * the one that undoes it; the app decides both on each take, together, under
   * that take's features and only where someone is at a terminal. Returns
   * the function that undoes it now and makes it no more. Not once the app has
   * stopped, and never while a frame is drawn: the change and its undo are
   * refused there.
   */
  // [LAW:no-ambient-temporal-coupling] What the app keeps is state it holds,
  // and each take makes it, as each frame declares the title: a resume is a
  // take like the first. Refused before the record moves: a refusal inside
  // the write would read as a write that threw, and its pop would be withheld
  // for good. The unwind runs between passes.
  protected change<M, U>(change: LastingRequest<M, U>): () => void {
    return this.keep(kept(change, undefined), "App.change");
  }

  /**
   * Pushes `colors` onto the terminal's own palette while the app holds it:
   * the sixteen ANSI colors, the foreground and the background, on kitty's
   * color stack, which gives the terminal's own back. Kept as `change` keeps a
   * change — pushed on every take, popped on every way out — and refused,
   * with the reason in the send log, where the terminal is not known to be
   * kitty or a layer sits between. While the terminal holds it, `palette` is
   * these colors and frames are drawn against them; `terminal` stays the
   * colors the program says its terminal has, and `terminalColors` refuses
   * to ask the terminal, which would answer with the palette's. kitty's pop
   * also puts back the cursor color its push saved, which the app then takes
   * as shown, sending its own only where it differs. Returns
   * the function that lets it go now. One palette at a time.
   */
  setPalette(colors: TerminalColors): () => void {
    // A second pop would take an entry off kitty's stack that is not the
    // app's, so it is never sent again. kitty's push saves the cursor color
    // with the palette, and its pop puts it back (`push_onto_color_stack_at`,
    // kitty/colors.c).
    const palette: LastingRequest<TerminalColors, void> = { made: { feature: PALETTE, value: colors }, undo: { feature: PALETTE_POP, value: undefined }, idempotent: false, restores: ["cursorColor"] };
    return this.keep(kept(palette, colors), "App.setPalette");
  }

  // Keeps `kept`, making it now if the app runs: the door both `change` and
  // `setPalette` keep a change through.
  private keep(kept: Kept, caller: string): () => void {
    refuseRenderWrite(undefined);
    if (this._phase === "stopped") throw new Error(`${caller}: a stopped app has handed its terminal back for good`);
    // Two kept pushes onto one stack: letting the first go would pop the second.
    const stack = kept.stack;
    if (stack !== undefined && [...this.kept].some((other) => other.stack === stack)) {
      throw new Error(`${caller}: ${stack.name} already holds a push the app keeps; let it go first`);
    }
    const letGo = (): void => {
      refuseRenderWrite(undefined);
      this.kept.delete(kept);
      // Only while its undo is owed: a second let-go finds it undone and
      // puts nothing back.
      const made = this.take.made.get(kept);
      if (made?.kind === "made" && owed(made)) {
        this.take.exits.undo(made.record);
        this.restoreUndone([made]);
      }
      this.refresh();
    };
    this.kept.add(kept);
    try {
      if (this._phase === "running") this.make(kept);
    } catch (error) {
      // The caller is handed no function to let go of a change whose make
      // threw, so it is let go now, as its record says: popped where its push
      // was written and only its log threw, withheld where the write threw.
      throw raised([error, ...attemptEach([letGo])], caller);
    }
    return letGo;
  }

  // A kept change made on this take, through the gate of the console that
  // draws now. What it came to is held as the take holds it, as the write is
  // completed and before the log hears it, so a let-go reaches this take's
  // whatever the write did; and the frame is drawn again, since what the
  // terminal holds may be what it is drawn against.
  private make(kept: Kept): void {
    const take = this.take;
    take.exits.make(this.console.lasting(kept.decide), (made) => {
      // What the change will put back, saved as its write lands.
      take.made.set(kept, made.kind === "made" ? { kind: "made", record: made.record, saved: this.painter.saved(kept.restores) } : made);
      this.refresh();
    });
  }

  // What the undos that landed put back stands as the painter had it when
  // each change was made, the last made put back first as the stack unwinds,
  // so its next commit sends only what differs. `made` is what was owed an
  // undo just before it was sent; one withheld put nothing back.
  private restoreUndone(made: readonly MadeKept[]): void {
    [...made].reverse().filter(({ record }) => record.state === "undone").forEach(({ saved }) => this.painter.restored(saved));
  }

  /**
   * Hear every pointer event but the vertical wheel, which is `onWheel`'s,
   * in terminal cells. Only the alternate surface reports the pointer. A
   * handler that throws fails the app.
   */
  onMouse(handler: (event: AppMouseEvent) => void): Unsubscribe {
    this.mouseHandlers.add(handler);
    return () => this.mouseHandlers.delete(handler);
  }

  /**
   * Offer every wheel turn to `handler`, which returns whether it moved
   * something. A turn no handler moves anything with is passed outward to the
   * host (`TerminalHost.passWheel`), so the page or terminal around the app
   * scrolls instead. Handlers are offered a turn in the order they subscribed,
   * and the first that moves something takes it. A handler that throws fails
   * the app.
   */
  onWheel(handler: (wheel: WheelEvent) => boolean): Unsubscribe {
    this.wheelHandlers.add(handler);
    return () => this.wheelHandlers.delete(handler);
  }

  /** Hand the terminal back for good; `run` resolves. */
  stop(): void {
    this.end("stopped", []);
  }

  /**
   * Hand the terminal back for good; `run` rejects with `error`. For an error
   * thrown where the app's own code runs outside a frame — a key handler, a
   * timer — which would otherwise reach neither `run`'s caller nor the
   * terminal's hand-back.
   */
  fail(error: unknown): void {
    this.end("stopped", [error]);
  }

  /**
   * The mouse pointer's shape over the terminal (OSC 22), from now until it
   * is set again or the app stops. A suspend gives the terminal its default
   * and the resume shows this shape, one set while suspended included; one
   * set before `run` is shown when it starts. The same shape again writes
   * nothing, and a stopped app refuses one.
   */
  get pointerShape(): PointerShape {
    return this.pointer;
  }

  set pointerShape(value: PointerShape) {
    refuseRenderWrite(undefined);
    if (this._phase === "stopped") throw new Error("App.pointerShape: a stopped app has handed its terminal back for good");
    const shape = pointerShape(value);
    if (shape === this.pointer) return;
    this.pointer = shape;
    // Before the run or while suspended, the shape waits for the take that
    // shows it; while running it is committed now, between frames.
    if (this._phase === "running") this.painter.settle({ pointer: shape });
  }

  /**
   * What the window and tab show while the app runs (`Chrome`): its title,
   * and in iTerm2 the tab's color, the session's status and a badge. A field
   * left out is the terminal's own, and every field is given back when the app
   * stops or suspends — the title from the terminal's title stack, where it
   * keeps one. Set as a whole: the chrome set last is what is shown, sent at
   * once while running and otherwise when the app next takes the terminal. A
   * stopped app refuses one.
   */
  get chrome(): Chrome {
    return this._chrome;
  }

  set chrome(chrome: Chrome) {
    refuseRenderWrite(undefined);
    if (this._phase === "stopped") throw new Error("App.chrome: a stopped app has handed its terminal back for good");
    this._chrome = { ...chrome };
    if (this._phase === "running") this.painter.settle(chromeState(this._chrome));
  }

  // tmux reported focus-in, or the terminal changed size: what reached the
  // terminal only through a passthrough is sent again, since a client that
  // reattached shows none of it.
  private reattached(): void {
    if (this._phase !== "running") return;
    // [LAW:no-silent-failure] The host calls this, not the program: a resend
    // that throws ends the app, as a frame's write does.
    try {
      this.painter.resend();
    } catch (error) {
      this.fail(error);
    }
  }

  // --- the terminal ---

  private newTake(): Take {
    return { exits: new ExitStack(this.send), made: new Map() };
  }

  private enter(): void {
    const take = this.take;
    this.host.setRawMode(true);
    this.painter.take();
    this.host.write(POINTER[this.surface].on + BRACKETED_PASTE.on + FOCUS_REPORTS.on);
    this.kept.forEach((kept) => this.make(kept));
    if (this.keyboard !== "kitty") return;
    this.ask([KITTY_KEYBOARD_QUERY])
      .then(({ ended, replies }) => {
        // [LAW:dataflow-not-control-flow] Pushed only onto the take that asked,
        // while the app still holds it; every other ending is the decision
        // not to push, logged on the same road.
        const unpushed =
          this.take !== take ? "the take that asked has been handed back"
          : ended !== "answered" ? `the kitty keyboard query ended ${ended}`
          : !replies.some(isKittyKeyboardReply) ? "the terminal gave no kitty keyboard answer"
          : undefined;
        take.exits.make(kittyKeyboard(unpushed));
      })
      .catch((error: unknown) => this.fail(error));
  }

  // The steps that hand the terminal back, in the order they run. The take
  // and the owed replies are taken as the steps are listed, so a hand-back
  // re-entered from one of them — from the send log, say — owes none of them
  // again. The writes and raw mode are not taken: the phase, flipped before
  // the list is made, is what keeps a re-entered hand-back from listing them
  // twice.
  private release(): (() => void)[] {
    const take = this.take;
    this.take = this.newTake();
    // The kept changes this hand-back undoes: those not undone already.
    const undoing = [...take.made.values()].filter((made): made is MadeKept => made.kind === "made" && owed(made));
    // Whatever answers the terminal sends from here reach whoever holds it next.
    this.owedDa1 = 0;
    const asking = this.asking;
    return [
      // The clock stops as the phase now says, and what is half-read belongs to no one.
      () => this.tick(),
      () => this.input.reset(),
      () => asking?.finish("left"),
      // [LAW:dataflow-not-control-flow] Every lasting change the take made is
      // undone here as it was decided, whatever its kind: inside the
      // alternate screen, whose kitty keyboard stack is its own.
      ...take.exits.unwind(),
      () => this.restoreUndone(undoing),
      () => this.host.write(FOCUS_REPORTS.off + BRACKETED_PASTE.off + POINTER[this.surface].off),
      // The hand-back commits the empty state: the pointer's default included.
      () => this.painter.handBack(),
      () => this.host.setRawMode(false),
    ];
  }

  // [LAW:dataflow-not-control-flow] Every ending runs one list — what the take
  // still owes, which a suspend already paid, then the subscriptions and the
  // host's stop. A failure is a stop with its error, and the errors are the
  // whole difference.
  private end(ending: Ending, errors: readonly unknown[]): void {
    const phase = this._phase;
    // An app stopped before it ran holds nothing to hand back, and never takes
    // the terminal: `run` refuses it.
    this._phase = "stopped";
    // [LAW:no-silent-failure] An error after the app ended has no `run` left
    // to reject, so it is thrown to whoever raised it instead of dropped.
    if (phase === "idle" || phase === "stopped") {
      if (errors.length > 0) throw raised(errors, APP_ENDED);
      return;
    }
    this.pointer = pointerShape("default");
    this._chrome = {};
    const subscriptions = this.subscriptions;
    this.subscriptions = [];
    // A suspended app handed the terminal back when it suspended.
    const release = phase === "running" ? this.release() : [];
    this.settle(ending, [...errors, ...attemptEach([...subscriptions, ...release, () => this.host.stop()])]);
  }

  // --- input ---

  private reply(reply: TerminalReply): void {
    // A notification's click is an event, not an answer: it is heard whatever
    // is being asked, and it is not counted among the replies a question waits for.
    const click = reply.kind === "osc" ? notificationClick(reply.body) : undefined;
    if (click !== undefined) return this.hear(this.clickHandlers, click);
    if (this.owedDa1 > 0) {
      if (isDa1Reply(reply)) this.owedDa1--;
      return;
    }
    if (this.asking === null) return;
    if (isDa1Reply(reply)) return this.asking.finish("answered");
    this.asking.replies.push(reply);
  }

  private key(press: KeyEvent): void {
    if (this.quitKeys.has(keyName(press))) return this.stop();
    this.hear(this.keyHandlers, press);
  }

  // [LAW:dataflow-not-control-flow] One rule for every app: a wheel turn
  // nothing in the app moved with goes outward. The vertical wheel reaches the
  // program through `onWheel` alone, so moving something with it and claiming
  // the turn are one act, and an app that reads no wheel passes every turn.
  // [LAW:single-enforcer] Only a running app holds the terminal, so only a
  // running app is offered a turn or passes one on.
  private mouse(event: TerminalMouseEvent): void {
    if (!isWheelTurn(event)) return this.hear(this.mouseHandlers, event);
    if (this._phase !== "running") return;
    const lines = WHEEL_LINES[event.type];
    const wheel: WheelEvent = { x: event.x, y: event.y, lines };
    try {
      const moved = [...this.wheelHandlers].some((handler) => this._phase === "running" && handler(wheel));
      if (!moved && this._phase === "running") this.host.passWheel(lines);
    } catch (error) {
      this.fail(error);
    }
  }

  // [LAW:no-silent-failure] The host calls these handlers, not the program,
  // so one that throws ends the app with its error, as a frame that throws
  // does. A handler that stops the app is the last to hear the event.
  // Heard only while the app holds the terminal, as the mouse is: a suspended
  // app has handed it back, and what is read then is no longer its input.
  private hear<E>(handlers: ReadonlySet<(event: E) => void>, event: E): void {
    try {
      for (const handler of [...handlers]) if (this._phase === "running") handler(event);
    } catch (error) {
      this.fail(error);
    }
  }

  // [LAW:single-enforcer] Whether the clock is ticking, and at what rate,
  // and whether a wake is armed for the frame's next change, follow from the
  // phase, the rate and what the frame on screen says, and are brought in
  // line with them here alone, after every change to any — so a timer runs
  // exactly while a running app shows a frame that says it moves, at the
  // rate the app has now, a wake is armed exactly while a running app shows
  // a frame held until a moment, and none outlives the app.
  // [LAW:one-source-of-truth] What the frame draws is the only thing that
  // says whether the view moves.
  private tick(): void {
    const running = this._phase === "running";
    const { t, validUntil } = this.said;
    const wanted = running && validUntil === t;
    if (this.ticking !== null && (!wanted || this.ticking.rate.perSecond !== this._rate.perSecond)) {
      this.ticking.stop();
      this.ticking = null;
    }
    if (wanted && this.ticking === null) {
      this.ticking = { rate: this._rate, stop: this._clock.every(this._rate, () => this.paint()) };
    }
    this.waking?.();
    this.waking = running && t < validUntil && validUntil < Number.POSITIVE_INFINITY ? this._clock.at(validUntil, () => this.paint()) : null;
  }

  // [LAW:no-silent-failure] A frame that throws ends the app with that
  // error: the terminal is handed back, and `run` rejects with it.
  private paint(): void {
    try {
      this.draw();
    } catch (error) {
      this.fail(error);
    }
  }

  private draw(): void {
    // This frame draws every change made before it, a queued refresh's included.
    this.refreshQueued = false;
    const options = this.console.options;
    const height = this.painter.height(options.height.rows);
    this.painter.declare({ kind: "pointer", shape: this.pointer });
    this.painter.declare({ kind: "chrome", chrome: this._chrome });
    // [LAW:no-ambient-temporal-coupling] The frame owner reads the clock,
    // once a frame; the view is handed the time the timeline maps it to, as
    // data, and what the frame says about when it changes comes back on the
    // clock. The app set the budget, so the app shapes what comes back: no
    // deeper than the terminal — a taller frame would scroll the rows the
    // painter goes back over — and, as a region, exactly that deep.
    const drawn = drawView(this.view, this._time(), this, { ...options, terminal: this.palette ?? options.terminal, height, caret: this.painter.caret(this.console.destination), declare: this.painter.declare }, (renderable, under) =>
      fitHeight(Segment.splitLines(render(renderable, under)).slice(0, height.rows), height),
    );
    // [LAW:single-enforcer] The phase says who holds the terminal: a view, a
    // measurement or a style error that stopped, failed or suspended the app
    // handed it back mid-frame, and the frame drawn for it is not painted.
    if (this._phase !== "running") return;
    const frame = this.painter.paint(() => drawn.lines, { rows: height.rows, cols: options.maxWidth }, this.console.destination);
    this._frame = frame;
    this.said = drawn;
    this.tick();
    this.hear(this.paintHandlers, frame);
  }
}

/** A feature of the terminal and the value asked of it. */
export interface Requested<A> {
  readonly feature: TerminalFeature<A>;
  readonly value: A;
}

/**
 * A lasting change as requests the app decides, both under each take's
 * features and only where someone is at a terminal: the one that makes it,
 * the one that undoes it, whether sending the undo again does no more than
 * sending it once, and the parts of the state frames declare (the cursor's
 * color, say) the undo puts back to what they were when the change was made,
 * which the app then takes as shown. The stack a change pushes onto is its
 * feature's to name (`TerminalFeature.pushes`).
 */
export interface LastingRequest<M, U> {
  readonly made: Requested<M>;
  readonly undo: Requested<U>;
  readonly idempotent: boolean;
  readonly restores: readonly (keyof TerminalState)[];
}

/**
 * A change `App.change` or `App.setPalette` keeps: how each take decides it,
 * through the gate it is handed; the stack it pushes onto, which its feature
 * names; what its undo puts back; and
 * the colors the terminal draws in while it holds it, where it sets them.
 */
interface Kept {
  readonly decide: (request: DecideRequest) => Lasting;
  readonly stack: TerminalStack | undefined;
  readonly restores: readonly (keyof TerminalState)[];
  readonly colors: TerminalColors | undefined;
}

// [LAW:single-enforcer] The only way a kept change is decided: both its
// requests through the gate the app's console hands it.
function kept<M, U>({ made, undo, idempotent, restores }: LastingRequest<M, U>, colors: TerminalColors | undefined): Kept {
  return {
    decide: (request) => ({ made: request(made.feature, made.value), undo: { send: request(undo.feature, undo.value), idempotent } }),
    stack: made.feature.pushes,
    restores,
    colors,
  };
}

/** A kept change made on a take: its record, and what the terminal showed of what its undo puts back as it was made. */
interface MadeKept {
  readonly kind: "made";
  readonly record: Undo;
  readonly saved: Partial<TerminalState>;
}

// Whether a kept change's undo is still to be sent: held, or its outcome unknown.
const owed = (made: MadeKept): boolean => made.record.state === "held" || made.record.state === "attempted";

/** One take of the terminal: its lasting changes, and what each kept change's make came to on it. */
interface Take {
  readonly exits: ExitStack;
  readonly made: Map<Kept, MadeKept | { readonly kind: "refused" }>;
}

// What ended, as an ending that threw more than once names it.
const APP_ENDED = "App: the app";

/** How an app ended: stopped by itself — `stop`, or `fail` with its error — or ended by the program. */
type Ending = "stopped" | "ended";

