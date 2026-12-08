import path from "node:path";
import { Worker } from "node:worker_threads";
import type ts from "typescript";
import { ENTRY_BY_SPECIFIER, loadCompilerOptions, REPO_ROOT } from "../../scripts/repo-facts.js";

const here = path.join(REPO_ROOT, "docs", ".vitepress");

// [LAW:one-source-of-truth] The compiler and the bundler resolve to the same implementations.
export const WORKER_BUILTINS: ReadonlyMap<string, string> = new Map([
  ["node:fs", path.join(here, "node-fs.ts")],
  ["node:readline", path.join(here, "node-readline.ts")],
]);

export function workerEntryDiagnostics(
  entries: ReadonlyMap<string, string> = ENTRY_BY_SPECIFIER,
): Promise<ReadonlyMap<string, readonly string[]>> {
  const project = loadCompilerOptions();
  const options: ts.CompilerOptions = {
    ...project,
    types: [],
    noUncheckedSideEffectImports: true,
    lib: ["lib.es2022.d.ts", "lib.webworker.d.ts"],
    paths: { ...project.paths, ...Object.fromEntries([...WORKER_BUILTINS].map(([id, file]) => [id, [file]])) },
  };
  // [LAW:effects-at-boundaries] Static examples run with a wall-clock
  // deadline. Type-checking must leave the build's event loop free to run them.
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(here, "worker-typecheck.mjs"), {
      workerData: {
        root: REPO_ROOT,
        entries: [...entries],
        environment: path.join(here, "worker-environment.d.ts"),
        options,
      },
    });
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", (code) => reject(new Error(`Worker compatibility checker exited before reporting (code ${code})`)));
  });
}
