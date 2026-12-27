/** One completed request. The line number points back into the original log. */
export interface Request {
  readonly line: number;
  readonly route: string;
  readonly status: number;
  readonly ms: number;
  readonly id?: string;
  readonly service?: string;
  readonly error?: string;
}

// [LAW:parse-dont-validate] This is the only place that knows the log format.
// A URI can contain credentials in the query string. Keep only the path.
function request(value: unknown, line: number): Request | undefined {
  if (!value || typeof value !== "object" || !("status" in value)) return;
  const { status } = value;
  if (typeof status !== "number" || !Number.isInteger(status) || status < 100 || status > 599) return;
  const path = "route" in value ? value.route
    : "request" in value && value.request && typeof value.request === "object" && "uri" in value.request
      ? value.request.uri : undefined;
  const ms = "ms" in value ? value.ms
    : "duration" in value && typeof value.duration === "number" ? value.duration * 1000 : undefined;
  if (typeof path !== "string" || typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return;
  const route = path.split(/[?#]/, 1)[0]!.trim();
  if (!route.startsWith("/") || route.startsWith("//") || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(route)) return;
  // Record short identifiers only. Free-form exception messages may include secrets.
  const tag = (v: unknown) => typeof v === "string" && /^[\w.:/-]{1,80}$/.test(v) ? v : undefined;
  return { line, route, status, ms,
    id: tag("requestId" in value ? value.requestId : undefined),
    service: tag("service" in value ? value.service : undefined),
    error: tag("error" in value ? value.error : undefined),
  };
}

export function batch(lines: readonly string[], offset: number) {
  const requests: Request[] = [];
  let skipped = 0;
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) continue;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      skipped++;
      continue;
    }
    const row = request(value, offset + i + 1);
    if (row) requests.push(row);
    else skipped++;
  }
  return { requests, skipped };
}

export function readLog(text: string) {
  const { requests, skipped } = batch(text.split("\n"), 0);
  if (!requests.length) throw new Error(`No valid requests (${skipped} skipped). Expected JSON lines with route, status and ms.`);
  return { requests, skipped };
}

// Keep file order for the chart. Rank a separate copy once for p95 and drill-down.
function summarize(route: string, rows: Request[]) {
  const slowest = [...rows].sort((a, b) => b.ms - a.ms);
  const failures = slowest.filter(row => row.status >= 500);
  return { route, rows, slowest, failures, p95: slowest[rows.length - Math.ceil(rows.length * 0.95)]!.ms };
}

export function analyze(text: string) {
  const { requests, skipped } = readLog(text);
  return groupRequests(requests, skipped);
}

export function groupRequests(requests: readonly Request[], skipped: number) {
  const groups = new Map<string, Request[]>();
  for (const row of requests) {
    const group = groups.get(row.route);
    if (group) group.push(row);
    else groups.set(row.route, [row]);
  }
  const routes = Array.from(groups, ([route, rows]) => summarize(route, rows));
  routes.sort((a, b) => b.p95 - a.p95);
  return { routes, skipped, total: requests.length };
}

export type Report = ReturnType<typeof analyze>;
export type Route = Report["routes"][number];
