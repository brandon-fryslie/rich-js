// A reproducible incident. Only checkout slows down during the two bursts.
const routes = ["/checkout", "/search", "/products", "/auth/session", "/health"];
export const sample = Array.from({ length: 144 }, (_, i) =>
  routes.map((route, j) => {
    const spike = j === 0 ? 820 * Math.exp(-(((i - 78) / 14) ** 2)) + 470 * Math.exp(-(((i - 33) / 7) ** 2)) : 0;
    const ms = Math.round(12 + (4 - j) * (26 + 14 * Math.sin(i / 3 + j) + 9 * Math.cos(i * 13)) + spike);
    return JSON.stringify({ route, ms, status: ms > 650 && i % 3 === 0 ? 503 : 200 });
  }).join("\n"),
).join("\n");
