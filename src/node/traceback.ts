/**
 * node:traceback — install `Traceback` as the process-wide crash renderer.
 *
 * [LAW:locality-or-seam] `process.on` / `process.exit` live only here, on the
 * node side of the API boundary. The `Traceback` renderable itself is pure
 * rendering and stays in the browser-safe barrel; installing it as a global
 * handler is a node capability, so it is a node subpath:
 *
 *     import { installTraceback } from "@promptctl/rich-js/node/traceback";
 *     installTraceback({ suppress: ["node_modules"] });
 *
 * [LAW:dataflow-not-control-flow] Every crash is reported from one channel,
 * `uncaughtException`. An unhandled rejection is thrown into it rather than
 * reported beside it, so both kinds of crash are literally one code path. No
 * payload is trusted to be an `Error`: `@types/node` annotates
 * `uncaughtException` with `Error`, but `throw "boom"` delivers the raw
 * string, so the annotation is a claim about the common case rather than a
 * guarantee. `report` takes `unknown` and hands it to `Traceback` as it came,
 * which reads a caught value of any shape.
 *
 * [LAW:no-ambient-temporal-coupling] The one channel is also what puts the
 * report after the terminal is handed back. A program holding the alternate
 * screen restores it on `uncaughtExceptionMonitor` (`NodeTerminalHost.onExit`),
 * which node emits ahead of every `uncaughtException` listener. Reported
 * straight from `unhandledRejection`, a crash skips that phase: the report
 * draws inside the alternate screen and vanishes with it when `exit` restores
 * the terminal. Node's crash sequence owns the order, not the order in which
 * `installTraceback` and a host happened to add their listeners.
 */

import type { TracebackOptions } from "../renderables/traceback.js";
import { formatReport, setReportOptions, writeReport } from "./report.js";
import { State } from "../core/state.js";

/**
 * The handler currently registered, or a no-op standing in for "none yet".
 *
 * [LAW:no-shared-mutable-globals] The process listener registry is a shared
 * global, so the handler installed into it gets a single owner here rather
 * than a caller appending to it once per call. Holding the reference is what
 * lets `installTraceback` replace rather than accumulate.
 *
 * [LAW:types-are-the-program] A no-op rather than `null`: `process.off` on an
 * unregistered listener does nothing, so the first call needs no null check
 * and no "have we installed yet" branch. There is no absent case to handle.
 */
const installed = new State<(reason: unknown) => void>(() => {});

/**
 * An unhandled rejection, raised as the uncaught exception it becomes when
 * nobody listens — its reason unwrapped, which node's own conversion would
 * bury in a message for any reason that is not an `Error`. Raised once the
 * rejection's other listeners have heard it: a throw inside the emit would
 * end it before them.
 */
function escalate(reason: unknown): void {
  queueMicrotask(() => {
    throw reason;
  });
}

/**
 * Register rich tracebacks for uncaught exceptions and unhandled rejections.
 *
 * Calling this more than once replaces the previous handler — the last call
 * wins, options included — so a process always has exactly one rich crash
 * renderer no matter how many entry points reach for it. The options shape
 * every report the process writes as it ends, so the error a host's exit
 * handler throws reads the same as a crash.
 */
export function installTraceback(options?: TracebackOptions): void {
  // [LAW:no-ambient-temporal-coupling] "This process is already crashing" is
  // lifecycle state with one owner, not a fact left to the interleaving of two
  // writes. A cascade — cleanup code rejecting a promise while the first
  // report is still draining — would otherwise start a second write and a
  // second `process.exit(1)`, and whichever drained first would cut the other
  // off mid-frame. The first crash is the fault and the rest is its wake, so
  // one complete report of the fault beats two corrupt ones.
  let crashing = false;

  const report = (reason: unknown): void => {
    if (crashing) return;
    crashing = true;

    // [LAW:effects-at-boundaries] Render to a string first, then perform one
    // write. `report.ts` owns how a report is rendered and written.
    const text = formatReport(reason);

    // [LAW:no-silent-failure] Exit only once every byte has landed: what the
    // program already wrote to stderr, then the report. When stderr is a pipe
    // (CI logs, `2>&1 | tee`) the program's own writes are asynchronous, so the
    // empty write's callback is where they have drained; an immediate
    // `process.exit(1)` would cut them off, and a report written before them
    // would land in the middle of them.
    process.stderr.write("", () => {
      writeReport(text);
      process.exit(1);
    });
  };

  setReportOptions(options ?? {});
  process.off("uncaughtException", installed.get());
  process.off("unhandledRejection", escalate);

  process.on("uncaughtException", report);
  process.on("unhandledRejection", escalate);
  installed.set(report);
}
