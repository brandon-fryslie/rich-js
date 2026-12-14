// A repeating load test with a new incident every 48 seconds. The seed and
// incoming rows have the same arrival order and global source line numbers.
const routes = ["/checkout", "/search", "/products", "/auth/session", "/health"];

export function traffic(tick: number, injectTimeout = false) {
  const i = tick % 144;
  const failing = tick < 144 ? 0 : [1, 0, 3][(Math.floor(tick / 144) - 1) % 3]!;
  const id = `req-${tick}`;
  const batch = routes.map((route, j) => {
    const spike = j === failing ? 820 * Math.exp(-(((i - 78) / 14) ** 2)) + 470 * Math.exp(-(((i - 33) / 7) ** 2)) : 0;
    const timeout = injectTimeout && j === 1 && i % 9 === 0;
    const ms = timeout ? 2500 : Math.round(12 + (4 - j) * (26 + 14 * Math.sin(i / 3 + j) + 9 * Math.cos(i * 13)) + spike);
    const status = timeout ? 504 : ms > 650 && i % 3 === 0 ? 503 : 200;
    return JSON.stringify({ route, ms, status, service: ["orders", "catalog", "catalog", "identity", "gateway"][j],
      requestId: j === failing || j === 4 ? id : `${id}-${j}`,
      error: status === 504 ? "Timeout" : status === 503 ? (i % 2 ? "PoolFull" : "Unavailable") : undefined });
  });
  const first = tick < seedTicks ? 0 : tick % batch.length;
  return batch.slice(first).concat(batch.slice(0, first));
}

export const seedTicks = 144;
export const sample = Array.from({ length: seedTicks }, (_, i) => traffic(i).join("\n")).join("\n");
