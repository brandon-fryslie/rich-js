/**
 * A terminal we supply, standing in for Node's `process`, so an example's own
 * `new Console()` — written the way a reader will copy it, with no
 * `environment:` or `file:` — writes to that terminal at its size and color
 * depth.
 *
 * It needs no library change. `Console` given no environment reads the bare
 * name `process` (`ambientEnvironment` in src/core/console.ts) and takes its
 * size, TTY and color depth from that, so whatever `process` resolves to
 * where the library's code runs is the host it talks to.
 *
 * [LAW:no-shared-mutable-globals] That resolution is made lexical, never
 * global. `runInTerminal` evaluates the program as the body of a function whose
 * parameters are named `process` and `console`, so every free `process` and
 * `console` in the program — the library bundled into it included — binds to
 * the stand-in, while the globals are never read, written or replaced. Its
 * timer functions are bound the same way, so the timers it leaves set are
 * counted (`Returned.runsOn`).
 * Swapping the globals for the length of a run was the alternative, and it
 * loses three ways: a `Progress` example keeps running on timers after the swap
 * is undone, two live examples on one page would each overwrite the other's
 * terminal, and in the Node build the replaced object would be the build's own
 * `process`.
 *
 * The cost of that choice is the program's shape: it has to be one
 * self-contained script with every import bundled in, and with every
 * `process` left as the free name it was written as. A bundler that
 * substitutes `process.env` at build time (vite does unless told
 * `keepProcessEnv`) cuts those reads off from the stand-in. A program that
 * still carries an `import` or `export` declaration is refused with a
 * SyntaxError, which is the loud failure it should be. Top-level `await` is
 * allowed; the body is an async function's.
 *
 * The stand-in is also enough of Node's `process` for a program that reads
 * keys: `stdin` emits what is typed at the terminal as `data`, which is all
 * `NodeTerminalHost` asks of it, so a widget example written against a real
 * TTY runs unchanged in a live terminal on a page. And it is enough for one
 * that runs an `App`, which listens on `process` for the program ending: the
 * program's own `process.exit` raises `exit` as Node's does, and no signal is
 * ever raised, because nothing outside the page can send one. `kill` sends
 * nothing — the suspend it carries goes to a job no shell controls, which
 * Node's kernel would discard too.
 */

import { formatWithOptions } from "node-inspect-extracted";
import type { ConsoleEnvironment, ConsoleStream } from "../../src/index.js";
import type { InputChunks } from "../../src/host/index.js";
import { HOT_BINDING, HotRuntime } from "./hot-runtime.js";

/**
 * The terminal a program runs in: its size, whether it is a TTY, the
 * environment its programs see, where its bytes go, what is typed at it, and
 * what happens when its program exits.
 *
 * [LAW:types-are-the-program] Every field is required and nothing here has a
 * default. The docs examples, the playground and the landing hero each size
 * their terminal differently, and a default would be a fourth terminal nobody
 * chose. The same holds for input and exit: a build-time run and a live one
 * answer them differently, and each says how.
 */
export interface SimulatedTerminal extends ConsoleStream {
  readonly columns: number;
  readonly rows: number;
  readonly isTTY: boolean;
  /** The whole environment. Nothing from the host's own passes through. */
  readonly env: Readonly<Record<string, string>>;
  /**
   * Called with the function that delivers typed input to the program, once,
   * when the program first listens on `stdin` for `data`: until then nothing
   * reads what is typed, as on a terminal whose program is not reading yet. A
   * terminal nobody types at never calls what it is handed.
   */
  onInput(deliver: (chunk: string | Uint8Array) => void): void;
  /**
   * The program passed a wheel turn outward (`TerminalHost.passWheel`): it
   * moved nothing, so what holds the terminal scrolls by `lines` of its rows.
   */
  passWheel(lines: number): void;
  /** Plain text sent to the parent with process.send, outside the finite terminal screen. */
  send?(text: string): void;
  /** The program called `process.exit(code)`. What that ends is the terminal's to decide. */
  exit(code: number): void;
}

// The async-function constructor has no global name; it is reached through an
// async function's prototype.
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (
  ...parametersThenBody: string[]
) => (process: SimulatedProcess, console: ProgramConsole, hot: HotRuntime, ...timers: unknown[]) => Promise<void>;

/** The names a program's body binds to the stand-ins, in the order `startInTerminal` passes them. */
const PARAMETERS = ["process", "console", HOT_BINDING, "setTimeout", "setInterval", "clearTimeout", "clearInterval"];

type EventArguments = readonly unknown[];
type Listener<Args extends EventArguments> = (...args: Args) => void;
type Signals = `SIG${Uppercase<string>}`;
type ProcessEvents = { exit: [code: number]; uncaughtExceptionMonitor: [error: unknown] } & Record<Signals, []>;

/**
 * The part of a Node stream's event interface a terminal program uses:
 * `on` and `off`, returning the stream. An event the terminal never raises
 * (`resize` on a fixed-size terminal, `end` on one that never closes) can be
 * subscribed to, and never fires.
 */
class Events<EventsByName extends Record<keyof EventsByName, EventArguments>> {
  private readonly listeners = new Map<keyof EventsByName, Set<unknown>>();

  on<Event extends keyof EventsByName>(event: Event, listener: Listener<EventsByName[Event]>): this {
    this.listeners.set(event, (this.listeners.get(event) ?? new Set()).add(listener));
    return this;
  }

  prependListener<Event extends keyof EventsByName>(event: Event, listener: Listener<EventsByName[Event]>): this {
    this.listeners.set(event, new Set([listener, ...(this.listeners.get(event) ?? [])]));
    return this;
  }

  listenerCount(event: keyof EventsByName): number {
    return this.listeners.get(event)?.size ?? 0;
  }

  off = <Event extends keyof EventsByName>(event: Event, listener: Listener<EventsByName[Event]>): this => {
    this.listeners.get(event)?.delete(listener);
    return this;
  };

  emit<Event extends keyof EventsByName>(event: Event, ...args: EventsByName[Event]): void {
    // The map erases the link between a key and its listener arguments.
    for (const listener of [...(this.listeners.get(event) ?? [])]) (listener as Listener<EventsByName[Event]>)(...args);
  }

  removeAllListeners(): this {
    this.listeners.clear();
    return this;
  }
}

/** The terminal's output side, as a program's `process.stdout`. */
class Output extends Events<{ resize: [] }> implements ConsoleStream {
  readonly columns: number;
  readonly rows: number;
  readonly isTTY: boolean;

  constructor(private readonly terminal: SimulatedTerminal) {
    super();
    this.columns = terminal.columns;
    this.rows = terminal.rows;
    this.isTTY = terminal.isTTY;
  }

  write(chunk: string | Uint8Array): boolean {
    this.terminal.write(chunk);
    return true;
  }

  // What `NodeTerminalHost` passes a wheel turn outward through: this
  // terminal sits in a page, which scrolls.
  passWheel(lines: number): void {
    this.terminal.passWheel(lines);
  }
}

/**
 * The terminal's input side, as a program's `process.stdin`. Raw mode, pause
 * and resume answer and change nothing: the terminal delivers every key as it
 * is typed, which is what raw mode asks for.
 */
class Input extends Events<{ data: [chunk: string | Uint8Array] }> {
  // Each `data` is one event from the page's xterm.js, which never splits a
  // key across two; `NodeTerminalHost` reads this off its stdin.
  readonly inputChunks: InputChunks = "whole-keys";

  constructor(
    readonly isTTY: boolean,
    /** Called each time a listener for `data` is added. */
    private readonly listening: () => void,
  ) {
    super();
  }

  override on(event: "data", listener: Listener<[string | Uint8Array]>): this {
    if (event === "data") this.listening();
    return super.on(event, listener);
  }

  override prependListener(event: "data", listener: Listener<[string | Uint8Array]>): this {
    if (event === "data") this.listening();
    return super.prependListener(event, listener);
  }

  setRawMode(_raw: boolean): this {
    return this;
  }

  resume(): this {
    return this;
  }

  pause(): this {
    return this;
  }
}

/**
 * What the program sees as `process`: the terminal on both standard streams —
 * a real terminal shows stderr where it shows stdout — its keyboard on stdin,
 * a copy of its environment, the events it ends on, and `exit`.
 */
export class SimulatedProcess extends Events<ProcessEvents> implements ConsoleEnvironment {
  readonly pid = 1;
  readonly stdout: Output;
  readonly stderr: Output;

  constructor(
    private readonly terminal: SimulatedTerminal,
    readonly env: Record<string, string>,
    readonly stdin: Input,
  ) {
    super();
    this.stdout = new Output(terminal);
    this.stderr = this.stdout;
  }

  send(text: string): boolean {
    if (typeof text !== "string") throw new TypeError("The terminal accepts only text messages");
    if (!this.terminal.send) return false;
    this.terminal.send(text);
    return true;
  }

  exit(code = 0): void {
    this.emit("exit", code);
    this.terminal.exit(code);
  }

  kill(_pid: number, _signal: Signals): boolean {
    return true;
  }
}

/** The part of Node's global `console` a program writes with. */
type ProgramConsole = Readonly<Record<"log" | "info" | "debug" | "warn" | "error", (...args: unknown[]) => void>>;

/** The `FORCE_COLOR` values Node colors at; any other forces color off. */
const FORCED_COLOUR: ReadonlySet<string> = new Set(["", "1", "true", "2", "3"]);

/**
 * What the program sees as `console`: Node's, on the stand-in's streams. Each
 * call is formatted as Node's `util.format` formats it, by Node's own code
 * (node-inspect-extracted, 19 KB gzipped — a formatter written here would be a
 * second copy of Node's, drifting from it), and written with a newline — `log`,
 * `info` and `debug` to stdout, `warn` and `error` to stderr. A method Node has
 * and this lacks is not a function here, so a call to it fails loudly rather
 * than landing somewhere unseen.
 *
 * It colors as Node's does, reading the program's env at each call: any
 * `FORCE_COLOR` decides alone ("", "1", "true", "2" and "3" color), and
 * otherwise a TTY colors unless a non-empty `NO_COLOR` or
 * `NODE_DISABLE_COLORS`, or `TERM=dumb`, says not to. Past those Node looks
 * the terminal's `TERM` up in a table this does not carry; this takes every
 * terminal as a color one.
 */
function programConsole(process: SimulatedProcess): ProgramConsole {
  const { env } = process;
  const colors = (stream: Output): boolean =>
    env["FORCE_COLOR"] !== undefined
      ? FORCED_COLOUR.has(env["FORCE_COLOR"])
      : stream.isTTY && !env["NO_COLOR"] && !env["NODE_DISABLE_COLORS"] && env["TERM"] !== "dumb";
  const to = (stream: Output) => (...args: unknown[]) => void stream.write(`${formatWithOptions({ colors: colors(stream) }, ...args)}\n`);
  return { log: to(process.stdout), info: to(process.stdout), debug: to(process.stdout), warn: to(process.stderr), error: to(process.stderr) };
}

type Handler = (...args: unknown[]) => void;

/**
 * A timer's delay as Node takes it: one below 1 ms, past 2^31 - 1 or not a
 * number is 1 ms, and a fraction is truncated, so a delay of 1.5 is 1. A
 * browser runs a delay of 0 at 0, so a program run there would order its
 * timers otherwise than in Node, and `Returned.runsOn` would answer otherwise
 * in the build than on the page.
 */
const nodeDelay = (ms: number | undefined): number => {
  const delay = Number(ms);
  return delay >= 1 && delay <= 2 ** 31 - 1 ? Math.trunc(delay) : 1;
};

/**
 * The program's timer functions: the host's, read at each call, with every
 * timer still set tracked and every delay taken as Node takes it. A timeout
 * is set until it fires or is cleared, an interval until it is cleared. The
 * host keeps one pool of ids for both and clears either through either, so
 * one clear serves both names.
 *
 * [LAW:one-source-of-truth] `returned` answers whether the program runs on
 * past its body: once every job its body queued has run, a timer it set is
 * still set, or a timer longer than 1 ms has fired since the body returned.
 * Those jobs are its timers of 1 ms, Node's least delay (`nodeDelay`), and
 * timers of one delay fire in the order they were set, so the 1 ms timer
 * `returned` sets fires after every one of them, in Node and in a browser
 * alike. The build (example-runner.ts) and the page's static run
 * (theme/live-worker.ts) both read this, so a block the build drew is one an
 * edit can draw.
 *
 * [LAW:no-ambient-temporal-coupling] Only that order is relied on, never a
 * longer delay's: a program timer of 10 ms set 9 ms before its body returned
 * (the body busy all that while) is due before the 1 ms one set on return.
 * So any longer timer that fires once the body has returned has run on, and
 * is counted as it fires rather than by whether it is still set.
 */
function programTimers(run: (callback: () => void) => void) {
  type Id = Parameters<typeof globalThis.clearTimeout>[0];
  const set = new Set<Id>();
  let bodyReturned = false;
  let ranOn = false;
  const fired = (delay: number): void => {
    ranOn ||= bodyReturned && delay > 1;
  };
  const clear = (id: Id): void => {
    set.delete(id);
    globalThis.clearTimeout(id);
  };
  const clearAll = (): void => set.forEach((id) => clear(id));
  return {
    setTimeout: (handler: Handler, ms?: number, ...args: unknown[]) => {
      const delay = nodeDelay(ms);
      const id = globalThis.setTimeout(() => {
        set.delete(id);
        fired(delay);
        run(() => handler(...args));
      }, delay);
      set.add(id);
      return id;
    },
    setInterval: (handler: Handler, ms?: number, ...args: unknown[]) => {
      const delay = nodeDelay(ms);
      const id = globalThis.setInterval(() => {
        fired(delay);
        run(() => handler(...args));
      }, delay);
      set.add(id);
      return id;
    },
    clearTimeout: clear,
    clearInterval: clear,
    returned: (): Returned => {
      bodyReturned = true;
      return { runsOn: new Promise((settle) => void globalThis.setTimeout(() => settle(ranOn || set.size > 0), 1)) };
    },
    clearAll,
  };
}

/** A program whose body has returned, and what it left behind. */
export interface Returned {
  /** Settles, once every job the body queued has run, with whether the program runs on past its body (`programTimers`). */
  readonly runsOn: Promise<boolean>;
}

/** A program started in a terminal: how it is replaced in place, and its body settling. */
export interface Started {
  readonly hot: HotRuntime;
  /** Settles when the program's body does. Every failure rejects, one that stops the program compiling included. */
  readonly returned: Promise<Returned>;
}

/**
 * Start a bundled program with `process` bound to a stand-in for `terminal`,
 * and its hot runtime bound as `HOT_BINDING`, which clears, on a replacement,
 * every timer the program set and every listener on its `process` and streams.
 */
export function startInTerminal(program: string, terminal: SimulatedTerminal): Started {
  // "use strict" because the program was written as a module, and a sloppy body
  // would turn an assignment to an undeclared name into a global — a leak.
  // [LAW:no-shared-mutable-globals] `console` is bound as `process` is, so the
  // program's free `console` writes to its terminal and not the host's
  // devtools; so are its timers, so they are counted without replacing the
  // host's. The body is a block so that a program declaring its own
  // `console` — every docs example's `const console = new Console()` — shadows
  // the parameter instead of redeclaring it, which is a SyntaxError.
  const timers = programTimers(run);
  let listened = false;
  const stdin: Input = new Input(terminal.isTTY, () => {
    if (listened) return;
    listened = true;
    terminal.onInput((chunk) => run(() => stdin.emit("data", chunk)));
  });
  // [LAW:one-source-of-truth] The env is copied per run: a program that sets
  // `process.env.X` changes its own run and not the terminal it was handed.
  const process = new SimulatedProcess(terminal, { ...terminal.env }, stdin);
  const crash = (error: unknown): never => {
    timers.clearAll();
    process.emit("uncaughtExceptionMonitor", error);
    throw error;
  };
  function run(callback: () => void): void {
    try {
      callback();
    } catch (error) {
      crash(error);
    }
  }
  const hot = new HotRuntime(() => {
    timers.clearAll();
    for (const events of [process, process.stdin, process.stdout]) events.removeAllListeners();
  });
  const returned = (async () => {
    const body = new AsyncFunction(...PARAMETERS, `"use strict"; {\n${program}\n}`);
    await body(process, programConsole(process), hot, timers.setTimeout, timers.setInterval, timers.clearTimeout, timers.clearInterval);
    return timers.returned();
  })().catch(crash);
  return { hot, returned };
}

/**
 * Run a bundled program with `process` bound to a stand-in for `terminal`,
 * where nothing will replace it. Settles when the program's body does. Every
 * failure rejects, one that stops the program compiling included.
 */
export const runInTerminal = (program: string, terminal: SimulatedTerminal): Promise<Returned> => startInTerminal(program, terminal).returned;
