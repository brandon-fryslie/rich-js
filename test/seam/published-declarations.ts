/*
 * A consumer project with this package installed as its declarations: what a
 * consumer's compiler reads. `browser-types.test.ts` and
 * `commonjs-types.test.ts` each type-check a different consumer against it.
 *
 * The real `tsconfig.json` emits declarations into a package laid out in a temp
 * `node_modules`, under the real `package.json`, beside every dependency and
 * peer the manifest names. It emits declarations only, so `dist/` need not be
 * built, and what is checked is what `npm run build` ships.
 */

import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { REPO_ROOT, PACKAGE_MANIFEST } from "../../scripts/repo-facts.js";

const TSC = path.join(REPO_ROOT, "node_modules", "typescript", "bin", "tsc");

/** Run tsc, returning its exit status and everything it printed. */
export function tsc(cwd: string, ...args: string[]): { status: number | null; output: string } {
  const run = spawnSync(process.execPath, [TSC, ...args], { cwd, encoding: "utf8" });
  if (run.error !== undefined) throw run.error;
  return { status: run.status, output: `${run.stdout}${run.stderr}` };
}

/** A temp project root whose `node_modules` holds the package and what installs beside it. */
export interface ConsumerProject {
  readonly root: string;
  readonly dispose: () => void;
}

/**
 * Build the project. A step that throws removes what was made before it
 * rethrows, so a caller holds a `ConsumerProject` only once it exists, and
 * returns `dispose` from its `beforeAll` as the teardown.
 */
export function consumerProject(prefix: string): ConsumerProject {
  const root = mkdtempSync(path.join(tmpdir(), prefix));
  const dispose = (): void => rmSync(root, { recursive: true, force: true });
  try {
    install(path.join(root, "node_modules"));
  } catch (error) {
    dispose();
    throw error;
  }
  return { root, dispose };
}

function install(modules: string): void {
  const pkg = path.join(modules, ...PACKAGE_MANIFEST.name.split("/"));
  mkdirSync(pkg, { recursive: true });
  copyFileSync(path.join(REPO_ROOT, "package.json"), path.join(pkg, "package.json"));

  const emit = tsc(REPO_ROOT, "-p", "tsconfig.json", "--emitDeclarationOnly", "--outDir", path.join(pkg, "dist"));
  if (emit.status !== 0) throw new Error(`declaration emit failed\n${emit.output}`);

  // What a consumer who installed every peer has beside the package.
  const installed = Object.keys({ ...PACKAGE_MANIFEST.dependencies, ...PACKAGE_MANIFEST.peerDependencies });
  for (const name of installed) {
    const link = path.join(modules, ...name.split("/"));
    mkdirSync(path.dirname(link), { recursive: true });
    symlinkSync(path.join(REPO_ROOT, "node_modules", name), link, "dir");
  }
}
