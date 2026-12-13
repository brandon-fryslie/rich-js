# Find the route behind a latency spike

Your API is slow. Which route should you investigate first, and which log lines should you open? The [live request inspector](./demos/request-inspector) ranks routes, charts their slowest requests and shows the original line numbers.

## Run it on your own data

Download [requests.mjs](/code/requests.mjs) into a project directory. The command runs locally with Node.js 20+ and a single package. Use an empty directory and `npm init -y` if you want to try it separately.

```sh
npm install @promptctl/rich-js
node requests.mjs
```

With no argument you get the same simulated incident as in the browser. Select **/checkout** and press **e**. The two peaks look similar, but only one has 503 responses. Use **↑ ↓** to compare other routes and **q** to return to the shell.

Pass a bounded log extract with one JSON object per line. Supply a path starting with a single slash, an HTTP status and a duration in milliseconds.

```json
{"route":"/checkout","status":503,"ms":952}
{"route":"/search","status":200,"ms":114}
```

```sh
node requests.mjs requests.jsonl
node requests.mjs requests.jsonl > latency.txt
cat requests.jsonl | node requests.mjs -
```

Piped input or redirected output produces one plain report. An alternative input shape uses `request.uri`, `status` and `duration` in **seconds**. The reader removes queries and fragments and skips absolute URLs, which can include credentials. Prefer a route template like `/users/:id` to keep paths grouped and avoid exposing identifiers. Keep private logs local.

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
2. [report.ts](/code/examples/request-inspector/report.ts.txt) draws the table and the selected route. Each chart column preserves the maximum duration of its slice. The horizontal axis is file order. The vertical scale follows each route’s peak, so compare the numeric P95 and Peak columns across routes.
3. [app.ts](/code/examples/request-inspector/app.ts.txt) runs the same ranking in a `Console` or an [App](./app). Key handlers change the selection and request a refresh. The view never opens the file.
4. [node.ts](/code/examples/request-inspector/node.ts.txt) reads a local file or stdin. The browser swaps in a sample at [main.ts](/code/examples/request-inspector/main.ts.txt).

## What costs work?

For a file of *n* requests, the inspector keeps the extract in memory and sorts each route once. P95 is the nearest rank, position `ceil(0.95 × count)` in ascending order. For fewer than 20 requests it equals the maximum. The 5xx count includes all statuses from 500 through 599.

Moving between routes reuses those rankings. It scans the selected route to draw peaks at the current terminal width. There is no file polling. For an unbounded stream, aggregate a rolling window before rendering. The [frame scheduling lab](./frame-scheduling) lets you compare what a host draws when input is quiet or arrives in a burst.
