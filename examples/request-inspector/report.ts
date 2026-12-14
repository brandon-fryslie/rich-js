import { Group, Panel, RichText, Table } from "@promptctl/rich-js";
import { bin, type Investigation, type Snapshot, type Range } from "./stream.js";
import type { Report, Route } from "./log.js";

const aqua = "#16b8af";
const coral = "#f05d62";
const iris = "#9172ed";
const milliseconds = (ms: number) => `${Math.round(ms)} ms`;

export function summary(report: Report) {
  return RichText.assemble([
    [" REQUESTS ", "bold white on #6541c9"],
    [`  ${report.total} total   ${report.routes.length} ${report.routes.length === 1 ? "route" : "routes"}`, "bold"],
    [`   ${report.skipped} skipped in source`, report.skipped ? coral : "dim"],
  ]);
}

export function ranking(routes: Route[], selected?: Route) {
  const table = new Table({ box: null, expand: true, headerStyle: "dim bold" });
  // Give the route the space left by the metrics. A saved report can wrap
  // the full path, while each selectable row occupies one terminal line.
  table.addColumn("Route", { ratio: 1, overflow: selected ? "ellipsis" : "fold", noWrap: !!selected });
  for (const name of ["Count", "5xx", "P95", "Peak"]) table.addColumn(name, { justify: "right", noWrap: true });
  for (const row of routes) {
    const active = selected === row;
    table.addRow(
      new RichText((active ? "▸ " : "  ") + row.route, { style: active ? `bold ${iris}` : "" }),
      String(row.rows.length),
      new RichText(String(row.failures.length), { style: row.failures.length ? `bold ${coral}` : "dim" }),
      milliseconds(row.p95), milliseconds(row.slowest[0]!.ms),
    );
  }
  return table;
}


const line = (s: string, style = "") => new RichText(s, { style, noWrap: true, overflow: "ellipsis" });
const colors = [aqua, "#329ee8", "#7063ed", "#b05be3", "#ed609e", "#ff8155"];

// Pointer geometry and drawing use the same dimensions. Zero-based cells.
export function plot(cols: number, rows: number, size: number) {
  const limit = Math.max(1, Math.min(6, rows - 21));
  return { x: 13, y: 4, width: Math.max(1, Math.min(cols - 16, size)), height: colors.length, limit,
    visible: cols >= 44 && rows >= 22 };
}

// All traffic stays in view while the linked panels zoom in on the selection.
function chart(data: Snapshot, columns: number, range?: Range) {
  const peaks = Array<number>(columns).fill(0);
  let peak = 0;
  data.rows.forEach(({ ms }, i) => {
    const x = bin(i, data.rows.length, columns);
    peaks[x] = Math.max(peaks[x]!, ms);
    peak = Math.max(peak, ms);
  });
  const lines = colors.map((color, y) => RichText.assemble([
    [milliseconds(peak * ((y + 1) / colors.length)).padStart(9) + "  ", "dim"],
    ...peaks.map((ms, x) => {
      const n = peak ? Math.round(ms / peak * colors.length * 8) - y * 8 : 0;
      const on = !range || (x >= bin(range.start, data.rows.length, columns) && x <= bin(range.end - 1, data.rows.length, columns));
      return new RichText(n <= 0 ? "·" : " ▁▂▃▄▅▆▇█"[Math.min(8, n)]!, { style: !on ? "dim #848398" : n <= 0 ? "dim" : color });
    }),
  ]));
  return new Panel(new Group(...lines.reverse()), { title: "Peak latency · arrival order →", borderStyle: iris });
}

function groups(row: Route) {
  const counts = new Map<string, number>();
  for (const issue of row.failures) {
    const name = issue.error ?? String(issue.status);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, n]) => `${n}× ${name}`).join("   ");
}

export function inspect(view: Investigation, source: string, cols: number, rows: number) {
  const data = view.data;
  const { report, active, index, before, start, end, details, offset } = view.selected();
  const lamps = RichText.assemble([
    [view.live ? " ● " + source + " " : " Ⅱ PAUSED · " + source.replace(" LIVE", "") + " ", "bold white on #6541c9"],
    [`  ${data.received} received   ${data.skipped} skipped`, "bold"],
  ]);
  if (!active) return new Group(lamps, line(" Waiting for JSONL requests…    q quit", iris));
  const geom = plot(cols, rows, data.rows.length);
  const newest = data.rows[data.rows.length - 1]!;
  const first = Math.floor(index / geom.limit) * geom.limit;
  const previous = before.routes.find(r => r.route === active.route);
  const selected = details[offset];
  const related = selected?.id ? data.rows.filter(r => r.id === selected.id && r !== selected) : [];
  const compare = previous ? `previous ${milliseconds(previous.p95)} · ${previous.failures.length}/${previous.rows.length} failed` : "no preceding sample";
  const header = view.range ? ` P95 ${milliseconds(active.p95)}  /  ${compare}` : " Drag over a spike or press p to compare with earlier traffic";
  return new Group(
    lamps,
    line(` Lines ${data.rows[start]!.line}–${data.rows[end - 1]!.line}   ·   ${report.total} requests   ·   ${report.routes.length} routes`, "dim"),
    line(header, view.range ? "bold" : iris),
    ...(geom.visible ? [chart(data, geom.width, view.range)] : []),
    ...(rows >= 26 ? [line(` Latest   #${newest.line}    ${newest.status}   ${milliseconds(newest.ms)}    ${newest.route}   ${newest.service ?? ""}`,
      newest.status >= 500 ? coral : aqua)] : []),
    ranking(report.routes.slice(first, first + geom.limit), active),
    line(` ${index + 1}/${report.routes.length}  ${active.route}    ${groups(active)}`, "bold"),
    line(view.errors ? " Server errors · slowest first" : " Slowest requests", "bold"),
    ...(selected ? details.slice(offset, offset + 3).map(r => RichText.assemble([
      [r === selected ? " ▸ " : "   ", iris], [`line ${r.line}  `, "dim"],
      [`${r.status}  `, r.status >= 500 ? coral : aqua], [milliseconds(r.ms), "bold"],
      [`  ${r.service ?? ""}  ${r.error ?? ""}`, "dim"],
    ])) : [line(" No 5xx responses")]),
    line(selected?.id ? ` ${selected.id}  ${related.map(r => `→ ${r.route} #${r.line}  ${r.status} ${r.error ?? ""}`).join(" ")}` : " No request ID in this record", aqua),
    line(" ↑↓ route   ←→ request   e 5xx   p peak   [ ] interval", iris),
    line(" Space pause/resume   a all   x print report   q quit", iris),
  );
}

export function handoff(view: Investigation, source = "FILE") {
  const { report, active, start, end, details, offset, before } = view.selected();
  if (!active) throw new Error(`No valid requests (${report.skipped} skipped). Expected JSON lines with route, status and ms.`);
  const selected = details[offset];
  const evidence = selected?.id ? view.data.rows.filter(r => r.id === selected.id) : selected ? [selected] : [];
  return new Group(summary(report),
    line(`${source} · Lines ${view.data.rows[start]!.line}–${view.data.rows[end - 1]!.line} · arrival order`),
    ranking(report.routes),
    ...(before.total ? [line("Preceding requests", "bold"), ranking(before.routes)] : []),
    ...evidence.map(r => new RichText(`#${r.line}  ${r.route}  ${r.status}  ${milliseconds(r.ms)}  ${r.id ?? ""} ${r.service ?? ""} ${r.error ?? ""}`)),
  );
}
