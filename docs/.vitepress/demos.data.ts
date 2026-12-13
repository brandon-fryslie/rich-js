import { DEMO_ENTRY } from "./demo-entry.js";
import { workflows, type Demo } from "./workflows.js";

export declare const data: readonly Demo[];

export default {
  watch: [`../../examples/*/${DEMO_ENTRY}`, "./workflows.ts", "../../package.json"],
  load: workflows,
};
