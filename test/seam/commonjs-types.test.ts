/*
 * The published declarations, read by a CommonJS TypeScript project: what
 * `npm init -y` and a `tsconfig.json` give a newcomer, importing every entry
 * point by its published specifier.
 *
 * The package is ES modules with a `default` condition, so Node `require()`s
 * it where it has require(esm) (`.github/actions/consumer/probe.mjs` runs
 * that). Whether TypeScript lets a CommonJS file import it is a separate
 * question, answered per tsconfig and per import form. `SETTINGS` below is
 * the answer as the compiler gives it, and `docs/introduction.md`'s
 * Installation section states it to a newcomer. The page must name exactly
 * the diagnostic codes these settings produce, checked at the end of this
 * file; which setting and form each belongs to is prose kept by hand, so
 * change the two together.
 *
 * [LAW:verifiable-goals] Each setting compiles every entry point, written in
 * each import form, against the declarations `published-declarations.ts`
 * emits, and the diagnostics are compared per specifier, so a setting that
 * loses one subpath fails naming it. The `tsc --init` setting is the file the
 * installed compiler's own `tsc --init` writes, unedited.
 *
 * WHAT THIS CANNOT SEE. It runs the TypeScript this checkout installed. The
 * page's claims about older ones (which release added `nodenext`'s require of
 * an ES module, `node20`, or the `tsc --init` that writes `nodenext` and
 * `verbatimModuleSyntax`; that `commonjs` resolved with `node10` before
 * TypeScript 6) come from TypeScript's release notes and are checked by
 * nothing; only what `node10` resolves is pinned, by its setting.
 */

import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { REPO_ROOT, PACKAGE_MANIFEST, ENTRY_BY_SPECIFIER } from "../../scripts/repo-facts.js";
import { consumerProject, tsc, type ConsumerProject } from "./published-declarations.js";

const TIMEOUT_MS = 120_000;
const PACKAGE_NAME = PACKAGE_MANIFEST.name;
const SPECIFIERS = [...ENTRY_BY_SPECIFIER.keys()];

/** A CommonJS file's two ways to write an import: ES syntax, or TypeScript's `import = require()`. */
const FORMS = {
  "import from": (specifier: string, i: number) => `import * as entry${i} from "${specifier}";`,
  "import = require": (specifier: string, i: number) => `import entry${i} = require("${specifier}");`,
};
type Form = keyof typeof FORMS;

/** The diagnostic a specifier's import gets, or null when it type-checks. */
type Outcome = (specifier: string) => string | null;

const CHECKS: Outcome = () => null;
/** The file is CommonJS and the package ES modules, which this setting will not `require()`. */
const TS1479: Outcome = () => "TS1479";
/** The same refusal, reported against `import = require()`: the specifier resolves only to an ES module. */
const TS1471: Outcome = () => "TS1471";
/** `exports` is not read, so only the main entry point is found, through `types`. */
const MAIN_ONLY: Outcome = (specifier) => (specifier === PACKAGE_NAME ? null : "TS2307");
/** `verbatimModuleSyntax` refuses a value import in ES syntax in any CommonJS file, whatever it imports. */
const TS1295: Outcome = () => "TS1295";

/** A tsconfig, and what each import form gets under it. */
interface Setting {
  readonly tsconfig: object;
  readonly outcomes: Readonly<Record<Form, Outcome>>;
}

/** Where the installed compiler's `tsc --init` output is kept, for its setting to extend. */
const TSC_INIT = "tsconfig.init.json";

/** A hand-written CommonJS project's tsconfig around the options that decide these imports. */
const written = (options: Record<string, string>): object => ({
  compilerOptions: {
    ...options,
    strict: true,
    skipLibCheck: true,
    types: ["node"],
    typeRoots: [path.join(REPO_ROOT, "node_modules", "@types")],
  },
});

const SETTINGS: Readonly<Record<string, Setting>> = {
  nodenext: { tsconfig: written({ module: "nodenext" }), outcomes: { "import from": CHECKS, "import = require": CHECKS } },
  node20: { tsconfig: written({ module: "node20" }), outcomes: { "import from": CHECKS, "import = require": CHECKS } },
  commonjs: { tsconfig: written({ module: "commonjs" }), outcomes: { "import from": CHECKS, "import = require": CHECKS } },
  node18: { tsconfig: written({ module: "node18" }), outcomes: { "import from": TS1479, "import = require": TS1471 } },
  node16: { tsconfig: written({ module: "node16" }), outcomes: { "import from": TS1479, "import = require": TS1471 } },
  "commonjs, node10": {
    tsconfig: written({ module: "commonjs", moduleResolution: "node10", ignoreDeprecations: "6.0" }),
    outcomes: { "import from": MAIN_ONLY, "import = require": MAIN_ONLY },
  },
  "tsc --init": {
    tsconfig: { extends: `./${TSC_INIT}` },
    outcomes: { "import from": TS1295, "import = require": CHECKS },
  },
};

/** Every setting with every form, in one list, so each case's index names its files. */
const CASES = Object.entries(SETTINGS).flatMap(([setting, { tsconfig, outcomes }]) =>
  (Object.entries(outcomes) as [Form, Outcome][]).map(([form, outcome]) => ({ setting, tsconfig, form, outcome })),
);

let consumer: ConsumerProject;

/**
 * Each specifier's diagnostic code when `form` is compiled under `tsconfig`,
 * or null where it type-checks. Case `n` has a file pair of its own, so no
 * compile reads what another wrote. The consumer holds imports and nothing
 * else, so every diagnostic tsc reports must sit on an import's line.
 */
function check(n: number, tsconfig: object, form: Form): Record<string, string | null> {
  const source = `consumer-${n}.ts`;
  const project = `tsconfig-${n}.json`;
  writeFileSync(path.join(consumer.root, project), JSON.stringify({ ...tsconfig, files: [source] }));
  writeFileSync(path.join(consumer.root, source), SPECIFIERS.map(FORMS[form]).join("\n"));
  // Named relative to the root tsc runs in, so it reports `consumer-<n>.ts` and not a path through a symlinked tmpdir.
  const { status, output } = tsc(consumer.root, "-p", project, "--noEmit");
  const errors = output.match(/error TS\d+/g)?.length ?? 0;
  // A compile that died prints no diagnostics, and would read as one that passed.
  if ((status === 0) !== (errors === 0)) throw new Error(`tsc exited ${status} with ${errors} errors:\n${output}`);
  const onImports = [...output.matchAll(new RegExp(`^consumer-${n}\\.ts\\((\\d+),\\d+\\): error (TS\\d+)`, "gm"))];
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
  return consumer.dispose;
}, TIMEOUT_MS);

// A step of its own, so the teardown above is registered whether or not this one throws.
beforeAll(() => {
  // What `npm init -y` writes, as far as a resolver reads it: no "type", so CommonJS.
  writeFileSync(path.join(consumer.root, "package.json"), JSON.stringify({ name: "consumer", version: "1.0.0" }));
  const init = tsc(consumer.root, "--init");
  if (init.status !== 0) throw new Error(`tsc --init failed:\n${init.output}`);
  renameSync(path.join(consumer.root, "tsconfig.json"), path.join(consumer.root, TSC_INIT));
}, TIMEOUT_MS);

describe("a CommonJS TypeScript project importing every entry point", () => {
  CASES.forEach(({ setting, tsconfig, form, outcome }, n) => {
    it(
      `under ${setting}, as ${form}`,
      () => {
        expect(check(n, tsconfig, form)).toEqual(Object.fromEntries(SPECIFIERS.map((s) => [s, outcome(s)])));
      },
      TIMEOUT_MS,
    );
  });
});

/** The Installation section of the page that states these outcomes to a newcomer. */
function installationSection(): string {
  const page = readFileSync(path.join(REPO_ROOT, "docs", "introduction.md"), "utf8");
  const section = /^## Installation\n([\s\S]*?)^## /m.exec(page)?.[1];
  if (section === undefined) throw new Error("docs/introduction.md has no `## Installation` section followed by another");
  return section;
}

describe("the Installation page", () => {
  it("names exactly the diagnostics these settings produce", () => {
    const produced = new Set(CASES.flatMap(({ outcome }) => SPECIFIERS.map(outcome)).filter((c) => c !== null));
    const named = new Set(installationSection().match(/\bTS\d+\b/g));
    expect([...named].sort()).toEqual([...produced].sort());
  });
});
