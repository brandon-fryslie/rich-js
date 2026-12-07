/*
 * The published declarations, read by a TypeScript project that has no Node.
 *
 * `browser-safe.test.ts` next door walks the runtime graph and skips erased
 * edges, because a browser cannot trip over a type at runtime. A browser's
 * *compiler* can. Public signatures once named `NodeJS.ProcessEnv`, the
 * emitted `.d.ts` carried it verbatim, and a project with no `@types/node` and
 * `skipLibCheck` off — the ordinary browser project, say one driving this
 * library through xterm.js — failed on our types with `Cannot find namespace
 * 'NodeJS'`. Nothing here could see that, because every compiler this
 * repository runs has Node's types loaded. Recorded on ticket rich-types-42o.
 *
 * [LAW:verifiable-goals] The claim is about what a consumer's compiler reads,
 * so the test makes that (`published-declarations.ts`), and a consumer that
 * imports each browser-facing entry by its published specifier type-checks
 * against it with `types: []`, a DOM lib and `skipLibCheck: false`. The next `NodeJS.` or `Buffer` in a public
 * signature fails here, naming the `.d.ts` and the line.
 *
 * [LAW:behavior-not-structure] The second test is the guard on the guard: the
 * same consumer, importing every entry and then naming `NodeJS`, must fail. A consumer that picked up
 * Node's types from anywhere — a dependency's `/// <reference types="node" />`,
 * a relaxed `types` — would pass the first test for the very reason it should
 * not.
 *
 * WHAT THIS CANNOT SEE. It checks the declarations `tsc` emits from this
 * checkout, which are those `npm run build` ships, against the dependency
 * versions this checkout resolved. A consumer resolving a newer peer whose own
 * types need Node would fail where this passes.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { PACKAGE_MANIFEST, ENTRY_BY_SPECIFIER, isBehindNodeAirlock } from "../../scripts/repo-facts.js";
import { consumerProject, tsc, type ConsumerProject } from "./published-declarations.js";

const PACKAGE_NAME = PACKAGE_MANIFEST.name;
const TIMEOUT_MS = 120_000;

/** Every published specifier a consumer may import without opting into Node. */
const BROWSER_SPECIFIERS = [...ENTRY_BY_SPECIFIER]
  .filter(([, source]) => !isBehindNodeAirlock(source))
  .map(([specifier]) => specifier);

/** What a browser project's compiler is told: no Node, and check every `.d.ts`. */
const CONSUMER_TSCONFIG = {
  compilerOptions: {
    target: "ES2022",
    module: "ESNext",
    moduleResolution: "bundler",
    lib: ["ES2022", "DOM"],
    types: [],
    strict: true,
    skipLibCheck: false,
    // An import that resolves nowhere is an error, not a silently unchecked entry.
    noUncheckedSideEffectImports: true,
    noEmit: true,
  },
  files: ["consumer.ts"],
};

let consumer: ConsumerProject;

/** Every browser-facing entry, imported the way a consumer imports it. */
const IMPORT_EVERY_ENTRY = BROWSER_SPECIFIERS.map((specifier) => `import "${specifier}";\n`).join("");

/** Type-check `source` as the consumer's only file. */
function checkConsumer(source: string): { status: number | null; output: string } {
  writeFileSync(path.join(consumer.root, "consumer.ts"), source);
  return tsc(consumer.root, "-p", ".");
}

beforeAll(() => {
  consumer = consumerProject("browser-types-");
  writeFileSync(path.join(consumer.root, "tsconfig.json"), JSON.stringify(CONSUMER_TSCONFIG));
}, TIMEOUT_MS);

afterAll(() => consumer.dispose());

describe("the published declarations in a project with no Node types", () => {
  it("cover every entry outside the node airlock", () => {
    expect(BROWSER_SPECIFIERS).toContain(PACKAGE_NAME);
    expect(BROWSER_SPECIFIERS.length).toBeGreaterThan(1);
    expect(BROWSER_SPECIFIERS.length).toBeLessThan(ENTRY_BY_SPECIFIER.size);
  });

  it(
    "type-check for every browser-facing entry",
    () => {
      expect(checkConsumer(IMPORT_EVERY_ENTRY)).toEqual({ status: 0, output: "" });
    },
    TIMEOUT_MS,
  );

  it(
    "fail on a signature that names Node",
    () => {
      const { status, output } = checkConsumer(`${IMPORT_EVERY_ENTRY}export type Probe = NodeJS.ProcessEnv;\n`);
      expect(status).not.toBe(0);
      expect(output).toContain("Cannot find namespace 'NodeJS'");
    },
    TIMEOUT_MS,
  );
});
