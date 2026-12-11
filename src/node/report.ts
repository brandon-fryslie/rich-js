/**
 * node:report — what a program that is ending writes on stderr about a
 * failure: the crash `installTraceback` reports, and the throw a host contains
 * from an exit handler. Internal to `src/node/`; no subpath reaches it.
 *
 * [LAW:single-enforcer] Both reports are formatted here, with the options the
 * last `installTraceback` call gave, so they read alike; and both are written
 * here, so a reader that stops reading gets the same from both. When each is
 * written is its caller's: see the last paragraph.
 *
 * The writer waits for its reader. `writeReport` returns once
 * fd 2 has taken every byte, so a live reader receives all of it whenever it
 * reads. A reader that stops reading holds the ending until something kills
 * the process. A deadline was the alternative and was refused: a pipe that is
 * full when the deadline passes cannot take even a line saying the report was
 * cut, so the reader would get a stack trace stopped mid-line with nothing
 * saying so.
 *
 * Why the fd and not `process.stderr`: on a pipe the stream writes
 * asynchronously, and an ending does not wait for it. 1,000,000 bytes written
 * through it before a re-raised signal delivered 65,536 (node 26, macOS). An
 * exit handler runs where nothing can wait for a callback — the `exit` event,
 * `uncaughtExceptionMonitor` — so a synchronous write to the fd is the only way
 * a report from there reaches its reader. Node's own report of an uncaught
 * exception goes to the fd as well, past whatever replaced `process.stderr`.
 *
 * Where a report lands among the program's own stderr: after the bytes fd 2
 * has already taken. Bytes the program queued on `process.stderr` and fd 2 has
 * not yet taken come after it, or — on `process.exit` and a signal, which do
 * not wait for that queue — never. `installTraceback`, which can wait, drains
 * the queue first, so a crash report comes after all of the program's output;
 * an exit handler's report, written from where nothing can wait, comes ahead of
 * what is still queued.
 */

import { writeSync } from "node:fs";
import { Console } from "../core/console.js";
import { RichText } from "../core/text.js";
import { State } from "../core/state.js";
import { Traceback, type TracebackOptions } from "../renderables/traceback.js";

/**
 * [LAW:no-shared-mutable-globals] How this process renders a report. Its one
 * writer is `installTraceback`, whose options say how the process's failures
 * are shown — the last call wins, as it does for the handler it installs.
 */
const reportOptions = new State<TracebackOptions>({});

/** Render every report from here on with `options`. `installTraceback` calls it. */
export function setReportOptions(options: TracebackOptions): void {
  reportOptions.set(options);
}

/**
 * `error` as a `Traceback` on stderr's console, colored when stderr is a
 * terminal, under `heading` when there is one. Never throws: when the report
 * cannot be rendered, it says so and gives the error as plain text.
 */
export function formatReport(error: unknown, heading?: string): string {
  try {
    // `beginCapture` redirects the console's sink without setting `file:`, so
    // stderr's TTY status still drives color depth — a `file:` sink would
    // report `isTTY === false` and strip color.
    const out = new Console({ stderr: true });
    out.beginCapture();
    if (heading !== undefined) out.print(new RichText(heading, { style: "traceback.title" }));
    out.print(new Traceback(error, reportOptions.get()));
    return out.endCapture();
  } catch (failure) {
    // [LAW:no-silent-failure] The error is what the reader came for, so it is
    // still given, read by nothing that could have been what failed.
    const lines = [heading, "Its report could not be rendered:", plainly(failure), "The error:", plainly(error)];
    return `${lines.filter((line) => line !== undefined).join("\n")}\n`;
  }
}

/** A value as text, its stack when it has one, read without trusting it. */
function plainly(value: unknown): string {
  try {
    const stack = (value as { stack?: unknown } | null)?.stack;
    return typeof stack === "string" ? stack : String(value);
  } catch {
    return "a value that cannot be shown";
  }
}

/** Sleep the thread for `ms`: a wait on a cell nothing ever notifies. */
function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** One write of `bytes` from `offset`, returning how many it took — `fs.writeSync`'s shape. */
export type WriteFrom = (bytes: Uint8Array, offset: number) => number;

/**
 * Write all of `bytes` through `write`, and return once every byte is taken.
 * Never throws.
 *
 * `EAGAIN` is a full pipe on a non-blocking fd: the write is retried after a
 * millisecond's pause, from where the last one stopped. fd 2 is blocking until
 * something touches `process.stderr`, which on a pipe makes it non-blocking —
 * and `formatReport`'s console touches it, so on a pipe this is the path a
 * report larger than the pipe takes.
 */
export function writeAll(bytes: Uint8Array, write: WriteFrom): void {
  let written = 0;
  while (written < bytes.length) {
    try {
      written += write(bytes, written);
    } catch (error) {
      // [LAW:no-silent-failure] exception: any other error — `EPIPE` when the
      // reader has gone, `EBADF` when there is no stderr, `ENOSPC`, `EIO` — is
      // a failure of stderr itself, the one channel a report could be made on,
      // and the ending this report is part of still has to happen. The rest
      // of the report is dropped.
      if (errnoCode(error) !== "EAGAIN") return;
      pause(1);
    }
  }
}

/** The errno code a failed write threw, read without trusting it to be an object. */
function errnoCode(error: unknown): unknown {
  return typeof error === "object" && error !== null ? (error as { readonly code?: unknown }).code : undefined;
}

/** Write `text` to fd 2 (`writeAll`). */
export function writeReport(text: string): void {
  writeAll(new TextEncoder().encode(text), (bytes, offset) => writeSync(2, bytes, offset));
}
