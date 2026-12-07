/**
 * Run `fixtures/app-ending.ts` in a child `node`, for the suites that need
 * node's real ending sequence — a signal, an exit, a crash — which
 * `process.emit` in a unit test does not run.
 *
 * The child's stdout is a file. File writes are synchronous, so with stderr on
 * the same file the file holds the two streams in the order they were written.
 * With stderr on a pipe, the test reads it at its own pace, the way a reader
 * that is slow or gone does.
 */

import { spawn } from "node:child_process";
import { mkdtempSync, openSync, closeSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Readable } from "node:stream";
import { onTestFinished } from "vitest";

export const FIXTURES = resolve(import.meta.dirname, "fixtures");

export interface Ended {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  /** The file's contents: stdout, and stderr too when it went to the file. */
  readonly output: string;
}

/** A running fixture: its group, its directory, how it ended, and how to end it. */
export interface Running {
  readonly pid: number;
  readonly dir: string;
  readonly ended: Promise<Ended>;
  /** Kill the fixture's group if it is still running, wait for its end, and remove its directory. Once. */
  readonly stop: () => Promise<void>;
}

/**
 * Called with the file so far every few milliseconds until the fixture exits;
 * it may signal the child, and returns true once it has nothing left to do.
 */
export type Drive = (output: string, child: { pid: number }) => boolean;

/** Kill every process in the group `pid` leads. An empty group is already the goal. */
export function killGroup(pid: number): void {
  try {
    process.kill(-pid, "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

/**
 * Start the fixture with stderr on the file or on a pipe the test reads.
 * However the test ends — passed, failed, or past its timeout — the fixture is
 * stopped.
 */
export function launch(args: string[], drive?: Drive): Running;
export function launch(args: string[], drive: Drive, stderr: "pipe"): Running & { readonly stderr: Readable };
export function launch(args: string[], drive: Drive = () => true, stderr: "file" | "pipe" = "file"): Running & { readonly stderr?: Readable } {
  const dir = mkdtempSync(join(tmpdir(), "rich-app-"));
  const file = join(dir, "terminal");
  const fd = openSync(file, "w");
  const child = spawn(
    process.execPath,
    ["--import", join(FIXTURES, "ts-hooks.mjs"), join(FIXTURES, "app-ending.ts"), ...args],
    // Its own process group: `suspend` stops the whole group, which would
    // otherwise be the test runner's. Being outside the runner's group is also
    // why nothing but `stop` ends it when a test fails before it exits.
    { stdio: ["ignore", fd, stderr === "file" ? fd : "pipe"], detached: true },
  );
  closeSync(fd);
  const pid = child.pid!;
  const read = (): string => readFileSync(file, "utf8");
  let driving = true;
  const timer = setInterval(() => {
    if (driving) driving = !drive(read(), { pid });
  }, 10);
  const ended = new Promise<Ended>((done, fail) => {
    child.on("error", fail);
    child.on("exit", (code, signal) => {
      clearInterval(timer);
      done({ code, signal, output: read() });
    });
  });
  let stopped: Promise<void> | undefined;
  const stop = (): Promise<void> =>
    (stopped ??= (async () => {
      clearInterval(timer);
      // The fixture starts no children, so its group is its leader alone: once
      // the leader has exited the group is gone and `pid` is free for the
      // system to hand to someone else's group.
      if (child.exitCode === null && child.signalCode === null) killGroup(pid);
      // The end is the test's to report; this waits for it, so the directory
      // goes only once nothing in the group can write to it.
      await Promise.allSettled([ended]);
      child.stderr?.destroy();
      rmSync(dir, { recursive: true });
    })());
  onTestFinished(stop);
  return { pid, dir, ended, stop, ...(child.stderr ? { stderr: child.stderr } : {}) };
}
