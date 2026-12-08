/**
 * `node:fs` for a program run under the simulated process: what the docs
 * bundles resolve that specifier to (`STAND_INS` in live-entries.ts).
 *
 * It is `writeSync` to the two standard streams and nothing else, the part of
 * fs `src/node/report.ts` writes a report with — `NodeTerminalHost` reports
 * there a throw it contains from an exit handler — so the host every demo runs
 * on reports in a live terminal what it reports in a real one. fd 1 and fd 2
 * are the program's `process.stdout` and `process.stderr`, its terminal; any
 * other descriptor is `EBADF`, as on a process with nothing open there.
 *
 * `process` is the free name, as the library's own reads are: bundled into the
 * program's body, it binds to the simulated process (simulated-process.ts).
 */

export function writeSync(fd: number, buffer: Uint8Array, offset = 0): number {
  const stream = fd === 1 ? process.stdout : fd === 2 ? process.stderr : null;
  if (stream === null) throw Object.assign(new Error(`EBADF: bad file descriptor, write (fd ${fd})`), { code: "EBADF" });
  const bytes = buffer.subarray(offset);
  stream.write(bytes);
  return bytes.length;
}
