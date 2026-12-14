import { batch, groupRequests, type Request } from "./log.js";

// [LAW:one-source-of-truth] File offsets, arrival order and the counters
// advance at ingestion. Pausing retains a snapshot, never an input backlog.
export class RequestWindow {
  private lines = 0;
  private current: Snapshot = { rows: [], received: 0, skipped: 0 };
  constructor(private readonly capacity: number) {}
  get snapshot() { return this.current; }
  append(lines: readonly string[]) {
    const { requests, skipped } = batch(lines, this.lines);
    this.lines += lines.length;
    this.current = {
      received: this.current.received + requests.length,
      skipped: this.current.skipped + skipped,
      rows: this.current.rows.concat(requests).slice(-this.capacity),
    };
    return this.current;
  }
}

export interface Snapshot {
  readonly received: number;
  readonly skipped: number;
  readonly rows: readonly Request[];
}

export interface Range { start: number; end: number }

export function interval(data: Snapshot, range?: Range) {
  const { start, end } = range ?? { start: 0, end: data.rows.length };
  const rows = data.rows.slice(start, end);
  const prior = data.rows.slice(Math.max(0, start - rows.length), start);
  return { start, end, report: groupRequests(rows, data.skipped), before: groupRequests(prior, 0) };
}

// Arrival bins are shared by the chart and pointer selection. A rare spike
// remains selectable even with many requests per terminal cell.
export function bin(index: number, size: number, columns: number) {
  return Math.floor(index * columns / size);
}

export function span(a: number, b: number, size: number, columns: number): Range {
  return { start: Math.ceil(Math.min(a, b) * size / columns), end: Math.ceil((Math.max(a, b) + 1) * size / columns) };
}

export function shift(data: Snapshot, range: Range | undefined, direction: number): Range {
  const size = data.rows.length;
  const width = range ? range.end - range.start : Math.ceil(size / 6);
  const low = range ? range.start + direction * width : direction < 0 ? size - width : 0;
  const start = Math.max(0, Math.min(size - width, low));
  return { start, end: start + width };
}

// [LAW:types-are-the-program] An interval belongs to a fixed set of rows.
// A live selection follows a route by name through changes in rank.
type Cursor = { mode: "live" } | { mode: "paused"; data: Snapshot; range?: Range };

export class Investigation {
  private cursor: Cursor = { mode: "live" };
  private route?: string;
  private offset = 0;
  errors = false;
  constructor(private readonly latest: () => Snapshot) {
    this.route = interval(latest()).report.routes[0]?.route;
  }

  get data() { return this.cursor.mode === "live" ? this.latest() : this.cursor.data; }
  get range() { return this.cursor.mode === "paused" ? this.cursor.range : undefined; }
  get live() { return this.cursor.mode === "live"; }

  selected() {
    const result = interval(this.data, this.range);
    const { routes } = result.report;
    const index = Math.max(0, routes.findIndex(r => r.route === this.route));
    const active = routes[index];
    const details = active ? this.errors ? active.failures : active.slowest : [];
    return { ...result, active, index, details, offset: this.offset };
  }

  select(range: Range) {
    this.cursor = { mode: "paused", data: this.data, range };
    this.offset = 0;
  }

  key(key: string) {
    const { active, index, details, report } = this.selected();
    if (!active) return false;
    const delta = ["left", "up", "k", "["].includes(key) ? -1 : 1;
    switch (key) {
      case "space":
        this.cursor = this.live ? { mode: "paused", data: this.data } : { mode: "live" };
        break;
      case "a":
        this.cursor = { mode: "paused", data: this.data };
        break;
      case "[": case "]":
        this.select(shift(this.data, this.range, delta));
        break;
      case "p": {
        const peak = this.data.rows.reduce((a, b) => b.ms > a.ms ? b : a);
        const position = this.data.rows.indexOf(peak);
        this.select(span(bin(position, this.data.rows.length, 6), bin(position, this.data.rows.length, 6), this.data.rows.length, 6));
        this.route = peak.route;
        break;
      }
      case "k": case "up": case "j": case "down":
        this.route = report.routes[(index + report.routes.length + delta) % report.routes.length]!.route;
        break;
      case "e": this.errors = !this.errors; break;
      case "left": case "right":
        if (!details.length) return false;
        if (this.live) this.cursor = { mode: "paused", data: this.data };
        this.offset = (this.offset + details.length + delta) % details.length;
        return true;
      default: return false;
    }
    this.offset = 0;
    return true;
  }
}
