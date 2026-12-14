# Find the route behind a latency spike

Your API is slow. Which route should you investigate first, and which log lines should you open? The [live request inspector](./demos/request-inspector) ranks routes, charts their slowest requests and shows the original line numbers.

## Run it on your own data

Download [requests.mjs](/code/requests.mjs) into a project directory. The command runs locally with Node.js 20+ and a single package. Use an empty directory and `npm init -y` if you want to try it separately.

```sh
npm install @promptctl/rich-js
node requests.mjs
```

With no argument the inspector generates the same live sample as the browser. Each batch brings in five requests. The next incident moves to another service. Try these steps in the [inspector](./demos/request-inspector).

1. Press **p** to freeze the tallest spike or drag across part of the chart. The route table, P95 and failures now cover that interval. Compare with the preceding requests. Use **[** and **]** to step through the log.
2. Press **e** to isolate server errors for the selected route. The initial checkout incident includes a 503 on line 391. Its ID, `req-78`, also appears on line 395, where the database pool refused a connection. Use **← →** to inspect individual requests. Look for a matching ID on other routes and open the listed lines in your source log.
3. Press **a** for the entire frozen window or **Space** to catch up with incoming traffic. **x** opens a complete, selectable report below the browser demo. Locally it exits with a report in your terminal. **q** exits quietly.

## Follow your own requests

Write one JSON object per line. Supply a route starting with a single slash, HTTP status and duration in milliseconds. Optional fields `requestId`, `service` and `error` link records and group failures. Use short identifiers of up to 80 letters (ASCII), digits or `_.:/-`.

```jsonl
{"route":"/checkout","status":503,"ms":952,"requestId":"req-78","service":"orders","error":"Unavailable"}
{"route":"/pool/acquire","status":503,"ms":40,"requestId":"req-78","service":"db","error":"PoolFull"}
{"route":"/search","status":200,"ms":114}
```

To keep the keyboard available for investigation, follow a file. Start this in one terminal.

```sh
touch requests.jsonl
node requests.mjs --follow requests.jsonl
```

Send a request from another terminal in the same directory. Append the JSON above or use this one-liner.

```sh
echo '{"route":"/checkout","status":503,"ms":952}' >> requests.jsonl
```

The reader starts at byte zero, checks for new bytes three times a second, drains available data in 128 KiB chunks and waits for each newline. Reopen after rotation or truncation. To connect a continuous producer directly, pipe it into `--follow -`. This prints updated snapshots as batches arrive, so stdin belongs to the producer.

```sh
tail -f requests.jsonl | node requests.mjs --follow -
```

For a finished extract, read the whole file. Redirect the report for CI or save it as a standalone HTML file.

```sh
node requests.mjs requests.jsonl
node requests.mjs requests.jsonl > latency.txt
node requests.mjs --html requests.jsonl > latency.html
cat requests.jsonl | node requests.mjs -
```

An alternative input shape uses `request.uri`, `status` and `duration` in **seconds**. The reader removes queries and fragments and skips absolute URLs. Prefer a route template like `/users/:id` to group requests and avoid exposing identifiers. Keep private logs local.

## Add a report to an existing CLI

Start at the point where your program already has the numbers. A table accepts styled text as a cell. A group stacks the table with the rest of the report. A panel gives the group a title. Edit the data below to see the same view with different results.

```typescript
import { Console, Group, Panel, RichText, Table } from "@promptctl/rich-js";

const routes = [
  { name: "/checkout", p95: 898, errors: 6 },
  { name: "/search", p95: 149, errors: 0 },
];

const table = new Table({ box: null, expand: true });
table.addColumn("Route");
table.addColumn("P95", { justify: "right" });
table.addColumn("5xx", { justify: "right" });
for (const route of routes) {
  const errors = new RichText(String(route.errors), { style: route.errors ? "bold red" : "green" });
  table.addRow(new RichText(route.name), route.p95 + " ms", errors);
}

const report = new Group(new RichText("API latency", { style: "bold" }), table);
new Console().print(new Panel(report, { title: "Incident review" }));
```

## Turn the report into an inspector

Open the [editable program](./demos/request-inspector). Follow one request through these files. The links below open the original TypeScript directly.

1. [log.ts](/code/examples/request-inspector/log.ts.txt) parses input and keeps each source line number. Adapt `request` here if your logger uses different field names. Invalid records count as skipped. An entirely unusable file exits with an error.
2. [stream.ts](/code/examples/request-inspector/stream.ts.txt) keeps arrival order and the selection. Its line numbers include skipped records. Pause holds the current snapshot while ingestion continues.
3. [report.ts](/code/examples/request-inspector/report.ts.txt) draws a maximum per column across all routes. The table ranks only the selected interval. The comparison takes up to the same number of requests immediately before the interval.
4. [app.ts](/code/examples/request-inspector/app.ts.txt) requests a frame when new data or a selection changes the view. [node.ts](/code/examples/request-inspector/node.ts.txt) handles files and stdin. Flip the flag in [main.ts](/code/examples/request-inspector/main.ts.txt) to inject timeouts on the web.

## What costs work?

Live mode keeps the most recent 1,440 requests and at most one paused snapshot. The counters cover the whole stream. A finite extract stays in memory in full. A new snapshot or interval groups the selected requests by route and sorts durations to compute P95 at rank `ceil(0.95 × count)`. For fewer than 20 requests this equals the maximum. The 5xx count includes statuses 500 through 599.

A quiet input needs no new frame. Try the [frame scheduling lab](./frame-scheduling) to see how a host combines updates.
