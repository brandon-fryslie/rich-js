// A 48-second load pattern. One service at a time struggles to acquire
// a connection. Its pool request and API response share a trace ID.
export const seedTicks = 144;
const endpoints = [
  ["/checkout", "orders"], ["/search", "catalog"],
  ["/products", "catalog"], ["/auth/session", "identity"],
] as const;
const incidents = [0, 1, 0, 3] as const;

export function traffic(tick: number, injectTimeout = false) {
  const i = tick % seedTicks;
  const failing = incidents[Math.floor(tick / seedTicks) % incidents.length]!;
  const id = `req-${tick}`;
  const calls = endpoints.map(([route, service], j) => {
    const spike = j === failing ? 820 * Math.exp(-(((i - 78) / 14) ** 2)) + 470 * Math.exp(-(((i - 33) / 7) ** 2)) : 0;
    const timeout = injectTimeout && j === 1 && i % 9 === 0;
    const ms = timeout ? 2500 : Math.round(12 + (4 - j) * (26 + 14 * Math.sin(i / 3 + j) + 9 * Math.cos(i * 13)) + spike);
    const status = timeout ? 504 : ms > 650 && i % 3 === 0 ? 503 : 200;
    return { route, service, ms, status, requestId: j === failing ? id : `${id}-${j}`,
      error: status === 504 ? "Timeout" : status === 503 ? "Unavailable" : undefined };
  });
  const response = calls[failing]!;
  const pool = { route: "/pool/acquire", service: "db", requestId: id,
    ms: response.status === 200 ? 5 + i % 15 : 40, status: response.status,
    error: response.status === 503 ? "PoolFull" : response.error };
  const batch = [...calls, pool].map(row => JSON.stringify(row));
  const first = tick < seedTicks ? 0 : tick % batch.length;
  return batch.slice(first).concat(batch.slice(0, first));
}

export const sample = Array.from({ length: seedTicks }, (_, i) => traffic(i).join("\n")).join("\n");
