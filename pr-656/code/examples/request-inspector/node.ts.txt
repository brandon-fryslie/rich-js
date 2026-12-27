import { readFileSync } from "node:fs";
import { open, stat } from "node:fs/promises";
import { NodeTerminalHost } from "@promptctl/rich-js/node/terminal-host";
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
    // [LAW:effects-at-boundaries] stdin belongs to the logger. Honor stdout backpressure, including
    // when the downstream consumer is another process.
    const report = new Investigation(() => feed.snapshot);
    const publish = async (lines: string[]) => {
      if (!lines.length) return;
      const data = feed.append(lines);
      const text = data.rows.length ? renderToString(handoff(report, "STREAM"), { colorSystem: null, width: 96 })
        : `Waiting for requests (${data.skipped} skipped)`;
      if (!process.stdout.write(`${data.received} received\n${text}\n`)) await once(process.stdout, "drain");
    };
    for await (const bytes of process.stdin) await publish(input.read(bytes));
    await publish(input.end());
    if (!feed.snapshot.received) throw new Error("No valid requests in stream");
    return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Use --follow - for a pipe. Following a file needs a terminal.");
  const fd = await open(path, "r");
  try {
    const opened = await fd.stat();
    if (!opened.isFile()) throw new Error("Expected an append-only file");
    const buffer = Buffer.alloc(128 * 1024);
    let position = 0;
    await run(new NodeTerminalHost(), feed, "FILE LIVE", async signal => {
      const file = await stat(path);
      if (file.ino !== opened.ino || file.dev !== opened.dev || file.size < position) {
        throw new Error("File was rotated or truncated. Reopen it to start a new investigation.");
      }
      while (position < file.size && !signal.aborted) {
        const { bytesRead } = await fd.read(buffer, 0, Math.min(buffer.length, file.size - position), position);
        if (!bytesRead) throw new Error("Unexpected end of request log. Reopen the file.");
        position += bytesRead;
        const lines = input.read(buffer.subarray(0, bytesRead));
        if (lines.length) feed.append(lines);
      }
    });
  } finally {
    await fd.close();
  }
}

try {
  const [option, file] = process.argv.slice(2);
  if (!option) await watchSample(new NodeTerminalHost(), false);
  else if (option === "--follow") await follow(file ?? "-");
  else {
    const path = option === "--html" ? file : option;
    if (!path) throw new Error("Supply a JSONL file or - for stdin");
    const feed = new RequestWindow(Infinity);
    feed.append(readFileSync(path === "-" ? 0 : path, "utf8").split("\n"));
    if (!feed.snapshot.received) throw new Error(`No valid requests (${feed.snapshot.skipped} skipped)`);
    if (option === "--html") {
      const view = new Investigation(() => feed.snapshot);
      const output = new Console({ record: true, forceTerminal: true, file: { write() {} }, width: 100 });
      output.print(handoff(view));
      process.stdout.write(output.exportHtml());
    } else {
      await run(new NodeTerminalHost(), feed, "FILE");
    }
  }
} catch (error) {
  process.stderr.write(`request-inspector: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
