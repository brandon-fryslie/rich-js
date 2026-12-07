/**
 * node:report — what a program that is ending writes on stderr about a
 * failure: the crash `installTraceback` reports, and the throw a host contains
 * from an exit handler. Internal to `src/node/`; no subpath reaches it.
 *
 * [LAW:single-enforcer] Both reports are formatted and written here, so they
 * read alike and reach stderr under one policy.
 *
 * The policy is that a report waits for its reader. `writeReport` returns once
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
 * a report from there reaches its reader.
 */

import { writeSync } from "node:fs";
import { Console } from "../core/console.js";
import { RichText } from "../core/text.js";
import { Traceback, type TracebackOptions } from "../renderables/traceback.js";

/**
 * `error` as a `Traceback` on stderr's console, colored when stderr is a
 * terminal, under `heading` when there is one. Never throws: a report that
 * cannot be rendered becomes one line saying so, naming what went wrong.
 */
export function formatReport(error: unknown, options: TracebackOptions = {}, heading?: string): string {
  try {
    // `beginCapture` redirects the console's sink without setting `file:`, so
    // stderr's TTY status still drives color depth — a `file:` sink would
    // report `isTTY === false` and strip color.
    const out = new Console({ stderr: true });
    out.beginCapture();
    if (heading !== undefined) out.print(new RichText(heading, { style: "traceback.title" }));
    out.print(new Traceback(error, options));
    return out.endCapture();
  } catch (failure) {
    return `${heading ?? "An error was caught"}, and its report could not be rendered: ${describe(failure)}\n`;
  }
}

/** What a rendering failure was, read without trusting it to be an `Error`. */
function describe(failure: unknown): string {
  try {
    return String(failure);
  } catch {
    return "a value that cannot be shown";
  }
}

/** Sleep the thread for `ms`: a wait on a cell nothing ever notifies. */
function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Write `text` to fd 2 and return once every byte is taken. Never throws.
 *
 * fd 2 is blocking until something touches `process.stderr`, which on a pipe
 * makes it non-blocking; then a full pipe answers `EAGAIN`, and the write is
 * retried after a millisecond's pause. Any other error — `EPIPE` when the
 * reader has gone, `EBADF` when there is no stderr — leaves no channel to say
 * so, and the rest of the report is dropped: the ending it is part of still
 * has to happen.
 */
export function writeReport(text: string): void {
  const bytes = Buffer.from(text, "utf8");
  let written = 0;
  while (written < bytes.length) {
    try {
      written += writeSync(2, bytes, written);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EAGAIN") return;
      pause(1);
    }
  }
}
