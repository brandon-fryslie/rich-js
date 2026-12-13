import { analyze } from "../../examples/request-inspector/log.js";
import { sample } from "../../examples/request-inspector/sample.js";

// [LAW:one-source-of-truth] The preview describes the initial selection of
// the actual demo, including the maximum that sets its vertical scale.
function load() {
  const row = analyze(sample).routes[0]!;
  const step = 576 / row.rows.length;
  const bars = row.rows.map(({ ms }, i) =>
    `M${(i + 0.5) * step} 90v-${Math.round(90 * ms / row.slowest[0]!.ms)}`).join("");
  return { route: row.route, p95: row.p95, errors: row.failures.length, bars };
}
export declare const data: ReturnType<typeof load>;
export default { watch: ["../../examples/request-inspector/*.ts"], load };
