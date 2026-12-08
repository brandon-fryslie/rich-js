import { describe, expect, it } from "vitest";
import { hash } from "../../src/core/noise.js";

describe("hash", () => {
  /** Pearson's correlation of two equal-length samples. */
  const correlation = (a: number[], b: number[]): number => {
    const mean = (xs: number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;
    const [ma, mb] = [mean(a), mean(b)];
    let [ab, aa, bb] = [0, 0, 0];
    a.forEach((x, i) => {
      const [da, db] = [x - ma, b[i]! - mb];
      ab += da * db;
      aa += da * da;
      bb += db * db;
    });
    return ab / Math.sqrt(aa * bb);
  };
  const N = 2000;

  // Two streams, a whole z apart as a caller numbering its elements makes
  // them, or apart by the steps at which a hash of the one sum
  // `12.9898·n + 78.233·z` replays one stream in another, `m` along in `n`:
  // `12.9898·m / 78.233`, for one draw along and for one event of eight.
  it.each([
    [0, 1],
    [0, 2],
    [3, 4],
    [0, (8 * 12.9898) / 78.233],
    [0, 12.9898 / 78.233],
    [22.6, 47.2],
  ])("streams %s and %s do not replay each other at any lag", (z1, z2) => {
    const a = Array.from({ length: N }, (_, n) => hash(n, z1));
    for (let lag = -64; lag <= 64; lag++) {
      const b = Array.from({ length: N }, (_, n) => hash(n + lag, z2));
      expect(Math.abs(correlation(a, b))).toBeLessThan(0.1);
    }
  });

  it("is uniform over [0, 1) within one stream", () => {
    const counts = new Array<number>(10).fill(0);
    for (let n = 0; n < 10_000; n++) counts[Math.floor(hash(n, 1.7) * 10)]!++;
    for (const count of counts) expect(Math.abs(count - 1000)).toBeLessThan(120);
  });
});
