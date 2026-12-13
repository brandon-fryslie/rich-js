import { Group, Panel, RichText, Table } from "@promptctl/rich-js";
import type { Report, Route } from "./log.js";

const aqua = "#16b8af";
const coral = "#f05d62";
const iris = "#9172ed";
const milliseconds = (ms: number) => `${Math.round(ms)} ms`;

export function summary(report: Report) {
  return RichText.assemble([
    [" REQUESTS ", "bold white on #6541c9"],
    [`  ${report.total} total   ${report.routes.length} ${report.routes.length === 1 ? "route" : "routes"}`, "bold"],
    [`   ${report.skipped} skipped`, report.skipped ? coral : "dim"],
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

// Each column preserves the peak in its slice, so a single slow request
// survives even when hundreds of requests share a terminal cell.
function chart(row: Route, width: number) {
  const colors = [aqua, "#329ee8", "#7063ed", "#b05be3", "#ed609e", "#ff8155"];
  const peak = row.slowest[0]!.ms;
  const columns = Math.min(width, row.rows.length);
  const peaks = Array<number>(columns).fill(0);
  row.rows.forEach(({ ms }, i) => {
    const x = Math.floor(i * columns / row.rows.length);
    peaks[x] = Math.max(peaks[x]!, ms);
  });
  const lines = colors.map((color, y) => {
    const level = peaks.map(ms => peak ? Math.round(ms / peak * colors.length * 8) - y * 8 : 0);
    return RichText.assemble([
      [milliseconds(peak * (y + 1) / colors.length).padStart(9) + "  ", "dim"],
      ...level.map(n => new RichText(n <= 0 ? "·" : " ▁▂▃▄▅▆▇█"[Math.min(8, n)]!, { style: n <= 0 ? "dim" : color })),
    ]);
  });
  return new Panel(new Group(...lines.reverse()), { title: "Peak latency  /  file order →", borderStyle: iris });
}

export function inspect(report: Report, index: number, errors: boolean, cols: number, rows: number) {
  const selected = report.routes[index]!;
  const count = Math.max(1, Math.min(6, rows - 17));
  const start = Math.floor(index / count) * count;
  const detail = (errors ? selected.failures : selected.slowest).slice(0, 3);
  const lines = detail.map(r => RichText.assemble([
    [`line ${r.line}  `, "dim"], [`${r.status}  `, r.status >= 500 ? coral : aqua], [milliseconds(r.ms), "bold"],
  ]));
  return new Group(
    summary(report),
    ranking(report.routes.slice(start, start + count), selected),
    new RichText(` ${index + 1}/${report.routes.length}  ${selected.route}`, { style: "bold", noWrap: true, overflow: "ellipsis" }),
    ...(rows >= 19 && cols >= 44 ? [chart(selected, cols - 16)] : []),
    new RichText(errors ? " Server errors · slowest first" : " Slowest requests", { style: "bold" }),
    ...(lines.length ? lines : [new RichText(" No 5xx responses")]),
    new RichText(" ↑ ↓ route   e toggle 5xx   q quit", { style: iris }),
  );
}
