import { expect, it } from "vitest";
import { analyze } from "../../examples/request-inspector/log.js";
import { inspect, ranking } from "../../examples/request-inspector/report.js";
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
  const report = analyze(sample);
  const screen = (i: number) => renderToString(inspect(report, i, true, 78, 24), { width: 78, colorSystem: null });
  expect(screen(0)).toContain("line 391  503  952 ms");
  expect(screen(1)).toContain("No 5xx responses");
  expect(screen(0).trimEnd().split("\n").length).toBeLessThanOrEqual(24);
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
