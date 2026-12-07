/*
 * The published declarations, read by a CommonJS TypeScript project: what
 * `npm init -y` and a `tsconfig.json` give a newcomer, importing every entry
 * point by its published specifier.
 *
 * The package is ES modules with a `default` condition, so Node `require()`s
 * it where it has require(esm) (`.github/actions/consumer/probe.mjs` runs
 * that). Whether TypeScript lets a CommonJS file import it is a separate
 * question, answered per `module` setting. `OUTCOMES` below is the answer as
 * the compiler gives it, and `docs/introduction.md`'s Installation section
 * states it to a newcomer by hand: nothing reads the page back, so change the
 * two together.
 *
 * [LAW:verifiable-goals] Each setting compiles the same consumer against the
 * declarations `published-declarations.ts` emits, and the diagnostics are
 * compared per specifier, so a setting that loses one subpath fails naming it.
 *
 * WHAT THIS CANNOT SEE. It runs the TypeScript this checkout installed. The
 * page's claims about older ones (which release added `nodenext`'s require of
 * an ES module, or `node20`; that `commonjs` resolved with `node10` before
 * TypeScript 6) come from TypeScript's release notes and are checked by
 * nothing; only what `node10` resolves is pinned, by its row.
 */

import { describe, it, expect, beforeAll } from "vitest";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { REPO_ROOT, PACKAGE_MANIFEST, ENTRY_BY_SPECIFIER } from "../../scripts/repo-facts.js";
import { consumerProject, tsc, type ConsumerProject } from "./published-declarations.js";

const TIMEOUT_MS = 120_000;
const PACKAGE_NAME = PACKAGE_MANIFEST.name;
const SPECIFIERS = [...ENTRY_BY_SPECIFIER.keys()];

/** The diagnostic a specifier's import gets, or null when it type-checks. */
type Outcome = (specifier: string) => string | null;

const CHECKS: Outcome = () => null;
/** The file is CommonJS and the package ES modules, which this setting will not `require()`. */
const TS1479: Outcome = () => "TS1479";
/** `exports` is not read, so only the main entry point is found, through `types`. */
const MAIN_ONLY: Outcome = (specifier) => (specifier === PACKAGE_NAME ? null : "TS2307");

/** A CommonJS file's two ways to write an import: ES syntax, or TypeScript's `import = require()`. */
const FORMS = {
  "import from": (specifier: string, i: number) => `import * as entry${i} from "${specifier}";`,
  "import = require": (specifier: string, i: number) => `import entry${i} = require("${specifier}");`,
};
type Form = keyof typeof FORMS;

interface Row {
  readonly options: Record<string, string | boolean>;
  readonly form: Form;
  readonly outcome: Outcome;
}

/** What `tsc --init` writes that decides these imports. */
const TSC_INIT = { module: "nodenext", verbatimModuleSyntax: true };

const OUTCOMES: Record<string, Row> = {
  nodenext: { options: { module: "nodenext" }, form: "import from", outcome: CHECKS },
  node20: { options: { module: "node20" }, form: "import from", outcome: CHECKS },
  commonjs: { options: { module: "commonjs" }, form: "import from", outcome: CHECKS },
  node18: { options: { module: "node18" }, form: "import from", outcome: TS1479 },
  node16: { options: { module: "node16" }, form: "import from", outcome: TS1479 },
  "commonjs, node10": {
    options: { module: "commonjs", moduleResolution: "node10", ignoreDeprecations: "6.0" },
    form: "import from",
    outcome: MAIN_ONLY,
  },
  // `verbatimModuleSyntax` refuses ES import syntax in any CommonJS file, whatever it imports.
  "tsc --init, import from": { options: TSC_INIT, form: "import from", outcome: () => "TS1295" },
  "tsc --init, import = require": { options: TSC_INIT, form: "import = require", outcome: CHECKS },
};

/** Every entry point written in `form`, one import per line, so a diagnostic's line names its specifier. */
function consumerSource(form: Form): string {
  return SPECIFIERS.map(FORMS[form]).join("\n");
}

let consumer: ConsumerProject;

/** Each specifier's diagnostic code for `row`, or null where it type-checks. */
function check({ options, form }: Row): Record<string, string | null> {
  const tsconfig = {
    compilerOptions: {
      ...options,
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      types: ["node"],
      typeRoots: [path.join(REPO_ROOT, "node_modules", "@types")],
    },
    files: ["consumer.ts"],
  };
  writeFileSync(path.join(consumer.root, "tsconfig.json"), JSON.stringify(tsconfig));
  writeFileSync(path.join(consumer.root, "consumer.ts"), consumerSource(form));
  const { status, output } = tsc(consumer.root, "-p", ".");
  const errors = output.match(/error TS\d+/g)?.length ?? 0;
  // A compile that died prints no diagnostics, and would read as one that passed.
  if ((status === 0) !== (errors === 0)) throw new Error(`tsc exited ${status} with ${errors} errors:\n${output}`);
  const onImports = [...output.matchAll(/^consumer\.ts\((\d+),\d+\): error (TS\d+)/gm)];
  if (onImports.length !== errors) throw new Error(`tsc reported more than the imports' diagnostics:\n${output}`);
  return Object.fromEntries(
    SPECIFIERS.map((specifier, i) => {
      const codes = onImports.filter((m) => Number(m[1]) === i + 1).map((m) => m[2]);
      return [specifier, codes.length === 0 ? null : codes.join(", ")];
    }),
  );
}

beforeAll(() => {
  consumer = consumerProject("commonjs-types-");
  // What `npm init -y` writes, as far as a resolver reads it: no "type", so CommonJS.
  writeFileSync(path.join(consumer.root, "package.json"), JSON.stringify({ name: "consumer", version: "1.0.0" }));
  return consumer.dispose;
}, TIMEOUT_MS);

describe("a CommonJS TypeScript project importing every entry point", () => {
  for (const [setting, row] of Object.entries(OUTCOMES)) {
    it(
      `under ${setting}`,
      () => {
        expect(check(row)).toEqual(Object.fromEntries(SPECIFIERS.map((s) => [s, row.outcome(s)])));
      },
      TIMEOUT_MS,
    );
  }
});
