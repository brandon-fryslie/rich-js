import { expect, it } from "vitest";
import { analyze } from "../../examples/request-inspector/log.js";
import { Lines } from "../../examples/request-inspector/input.js";
import { Investigation, RequestWindow, span, bin, extend } from "../../examples/request-inspector/stream.js";
import { handoff, inspect, ranking } from "../../examples/request-inspector/report.js";
import { sample } from "../../examples/request-inspector/sample.js";
import { renderToString } from "../../src/index.js";

it("orders by nearest-rank p95, preserving the original line numbers and sequence", () => {
  const rows = Array.from({ length: 20 }, (_, i) => JSON.stringify({ route: "/[search]", status: i ? 200 : 502, ms: 20 - i }));
  const report = analyze(["", "bad data", ...rows, '{"status":200,"request":{"uri":"/pay?token=secret"},"duration":0.024}'].join("\n"));
  expect(report.skipped).toBe(1);
  expect(report.routes.map(r => [r.route, r.p95])).toEqual([["/pay", 24], ["/[search]", 19]]);
  expect(report.routes[1]!.failures[0]).toMatchObject({ line: 3, ms: 20 });
  expect(report.routes[1]!.rows.map(r => r.line)).toEqual(rows.map((_, i) => i + 3));
  const plain = renderToString(ranking(report.routes), { width: 78, colorSystem: null });
  expect(plain).toContain("/[search]");
  expect(plain).not.toMatch(/secret|\x1b/);
});

it("rejects an unusable extract and counts discarded records", () => {
  expect(() => analyze("  \n")).toThrow(/No valid requests/);
  const bad = ["null", "{}", "?", ...["https://acct:pass@corp/pay", "//acct:pass@corp/pay", "/escape\x1b[2J", "/bad\nline", "/bad\u202eline"].map(route => JSON.stringify({ route, ms: 1, status: 200 })),
    '{"route":"/","ms":-1,"status":200}', '{"route":"/","ms":1e999,"status":200}', '{"route":"/","ms":1,"status":600}'];
  expect(() => analyze(bad.join("\n"))).toThrow(`${bad.length} skipped`);
});

it("shows the source of the sample spike and switches to a route with no errors", () => {
  const feed = new RequestWindow(1440);
  feed.append(sample.split("\n"));
  const view = new Investigation(() => feed.snapshot);
  const screen = () => renderToString(inspect(view, "FILE", 78, 24), { width: 78, colorSystem: null });
  view.key("e");
  expect(screen()).toContain("line 391  503  952 ms");
  expect(screen()).toContain("req-78  → /pool/acquire #395  503 PoolFull");
  expect(screen().trimEnd().split("\n").length).toBeLessThanOrEqual(24);
  view.key("down");
  expect(screen()).toContain("No 5xx responses");
});

it("keeps the numbers readable for long paths and the full path in a saved report", () => {
  const route = "/api/products/warehouses/south/storage/inventories/current/items/prices";
  const report = analyze(JSON.stringify({ route, ms: 789, status: 500 }));
  for (const width of [60, 80]) {
    const render = (active: boolean) => renderToString(ranking(report.routes, active ? report.routes[0] : undefined), { width, colorSystem: null });
    for (const plain of [render(true), render(false)]) {
      expect(plain).toMatch(/Count\s+5xx\s+P95\s+Peak/);
      expect(plain).toMatch(/1\s+1\s+789 ms\s+789 ms/);
    }
    expect(render(false)).toContain("prices");
    expect(render(true).trim().split("\n")).toHaveLength(2);
  }
});

it("freezes a peak across window eviction, compares the preceding interval and exports its trace", () => {
  const feed = new RequestWindow(6);
  const row = (ms: number, tags = {}) => JSON.stringify({ route: "/pay", status: 200, ms, ...tags });
  const view = new Investigation(() => feed.snapshot);
  feed.append(["broken", "", row(10), row(16), row(902, { status: 503, error: "Pool", requestId: "pay.1" })]);
  feed.append([row(25, { route: "/inventory", requestId: "pay.1" }), row(30), row(32)]);
  view.key("p");
  view.key("e");
  feed.append([row(8), row(9), row(10), row(11), row(12), row(13)]);
  const { details, before } = view.selected();
  expect(details).toMatchObject([{ line: 5, ms: 902 }]);
  expect(before.routes[0]?.p95).toBe(16);
  const text = renderToString(handoff(view), { width: 90, colorSystem: null });
  expect(text).toContain("#5  /pay  503");
  expect(text).toContain("#6  /inventory");
  expect(text).toContain("Pool");
  view.key("[");
  expect(view.selected().active?.p95).toBe(16);
  view.key("space");
  expect(view.data).toMatchObject({ received: 12, skipped: 1 });
  expect(view.data.rows.map(r => r.line)).toEqual([9, 10, 11, 12, 13, 14]);
  expect(view.range).toBeUndefined();
});

it("maps a backwards drag to exactly the records under the highlighted chart cells", () => {
  const cells = Array.from({ length: 17 }, (_, i) => bin(i, 17, 5));
  const { start, end } = span(3, 1, 17, 5);
  expect(cells.slice(start, end)).toEqual(cells.filter(cell => cell >= 1 && cell <= 3));
});

it("publishes complete lines while the producer is open, preserving split UTF-8 and a last record without a newline", () => {
  const input = new Lines();
  const bytes = Buffer.from("first\n/résumé\r\nlast");
  const cut = bytes.indexOf("é") + 1;
  expect(input.read(bytes.subarray(0, cut))).toEqual(["first"]);
  expect(input.read(bytes.subarray(cut))).toEqual(["/résumé\r"]);
  expect(input.end()).toEqual(["last"]);
});

it("keeps both ends of a drag in record positions across a terminal resize", () => {
  const start = span(59, 59, 720, 60);
  const end = span(0, 0, 720, 28);
  expect(extend(start, end)).toEqual({ start: 0, end: 720 });
});

it("follows the first route when an initially empty file gains a slower route", () => {
  const feed = new RequestWindow(8);
  const view = new Investigation(() => feed.snapshot);
  expect(view.selected().active).toBeUndefined();
  feed.append(['{"route":"/checkout","status":503,"ms":90}']);
  view.key("e");
  feed.append(['{"route":"/search","status":200,"ms":500}']);
  expect(view.selected().details[0]?.route).toBe("/checkout");
});

it("measures the JSONL limit in UTF-8 bytes, independent of the newline's chunk", () => {
  const full = Buffer.from("é".repeat(512 * 1024));
  const input = new Lines();
  expect(input.read(full)).toEqual([]);
  expect(() => input.read(Buffer.from("!\n"))).toThrow("1 MiB");
  expect(() => new Lines().read(Buffer.concat([full, Buffer.from("!")]))).toThrow("1 MiB");
});
