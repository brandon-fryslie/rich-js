import { closeSync, fstatSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { once } from "node:events";
import { Console, renderToString } from "@promptctl/rich-js";
import { capacity, run, watchSample } from "./app.js";
import { Lines } from "./input.js";
import { Investigation, RequestWindow } from "./stream.js";
import { handoff } from "./report.js";

async function follow(path: string) {
  const feed = new RequestWindow(capacity);
  const input = new Lines();
  if (path === "-") {
    // stdin belongs to the logger. Honor stdout backpressure, including
    // when the downstream consumer is another process.
    const report = new Investigation(() => feed.snapshot);
    const publish = async (lines: string[]) => {
      if (!lines.length) return;
      const data = feed.append(lines);
      const text = data.rows.length ? renderToString(handoff(report), { colorSystem: null, width: 96 })
        : `Waiting for requests (${data.skipped} skipped)`;
      if (!process.stdout.write(`${data.received} received\n${text}\n`)) await once(process.stdout, "drain");
    };
    for await (const bytes of process.stdin) await publish(input.read(bytes));
    await publish(input.end());
    if (!feed.snapshot.received) throw new Error("No valid requests in stream");
    return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Use --follow - for a pipe. Following a file needs a terminal.");
  const fd = openSync(path, "r");
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile()) throw new Error("Expected an append-only file");
    const buffer = Buffer.alloc(128 * 1024);
    let position = 0;
    await run(feed, "FILE LIVE", () => {
      const stat = statSync(path);
      if (stat.ino !== opened.ino || stat.dev !== opened.dev || stat.size < position) {
        throw new Error("File was rotated or truncated. Reopen it to start a new investigation.");
      }
      if (position === stat.size) return [];
      const n = readSync(fd, buffer, 0, buffer.length, position);
      position += n;
      return input.read(buffer.subarray(0, n));
    });
  } finally {
    closeSync(fd);
  }
}

try {
  const [option, file] = process.argv.slice(2);
  if (!option) await watchSample(false);
  else if (option === "--follow") await follow(file ?? "-");
  else {
    const path = option === "--html" ? file : option;
    if (!path) throw new Error("Supply a JSONL file or - for stdin");
    const feed = new RequestWindow(Infinity);
    feed.append(readFileSync(path === "-" ? 0 : path, "utf8").split("\n"));
    const view = new Investigation(() => feed.snapshot);
    if (option === "--html") {
      const output = new Console({ record: true, forceTerminal: true, file: { write() {} }, width: 100 });
      output.print(handoff(view));
      process.stdout.write(output.exportHtml());
    } else {
      if (!feed.snapshot.received) throw new Error(`No valid requests (${feed.snapshot.skipped} skipped)`);
      await run(feed, "FILE");
    }
  }
} catch (error) {
  process.stderr.write(`request-inspector: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
