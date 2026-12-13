import { run } from "./app.js";
import { sample } from "./sample.js";

// Add a timeout to the incident. Change false to true,
// then inspect /search and toggle 5xx to find it.
const injectTimeout = false;
const timeout = JSON.stringify({
  route: "/search",
  status: 504,
  ms: 2500,
});

const log = injectTimeout ? [sample, timeout].join("\n") : sample;
await run(log);
