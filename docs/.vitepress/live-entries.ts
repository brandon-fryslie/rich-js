/**
 * Which of this package's entry points a live program can run, read off each
 * entry's own code: a live program runs in a browser worker, where the only
 * parts of Node are the stand-ins the docs runner supplies, so an entry point
 * whose code reaches any other part of Node is kept out of the live library.
 *
 * [LAW:one-source-of-truth] The answer is derived, never listed. It was a hand
 * list of the two entry points left out (`node/save` and `node/traceback`),
 * which nothing checked: a new subpath reaching `node:fs` would have been
 * bundled into the library, and a live example importing it would build and
 * then fail in a reader's browser. Now an entry point is out the moment its
 * import graph reaches what the worker lacks, and the reason says what.
 */

import path from "node:path";
import { isBuiltin } from "node:module";
import ts from "typescript";
import { REPO_ROOT } from "../../scripts/repo-facts.js";
import { parseSourceFile, reachableSourceModules, runtimeModuleSpecifiers } from "../../scripts/module-graph.js";
import { ambientProcessEvents, ambientProcessReads } from "../../scripts/process-reads.js";
import { PROCESS_EVENTS, PROCESS_MEMBERS } from "./simulated-process.js";

/** What the worker a live program runs in supplies in Node's place. */
export interface StandIns {
  /**
   * Each Node builtin a program may import, by the specifier it is imported
   * as, and the file that answers it. A program may take from it only what
   * that file exports.
   */
  readonly builtins: ReadonlyMap<string, string>;
  /** The members of `process` the simulated process has. */
  readonly processMembers: ReadonlySet<string>;
  /** The events the simulated process raises. */
  readonly processEvents: ReadonlySet<string>;
}

const standIn = (file: string): string => path.join(REPO_ROOT, "docs", ".vitepress", file);

/** The stand-ins the docs runner supplies: the files its bundles resolve builtins to, and the process its programs run on. */
export const STAND_INS: StandIns = {
  builtins: new Map([
    ["node:readline", standIn("node-readline.ts")],
    ["node:fs", standIn("node-fs.ts")],
  ]),
  processMembers: PROCESS_MEMBERS,
  processEvents: PROCESS_EVENTS,
};

/**
 * An entry point, by the file under `src/` it is, and what its code reaches
 * that the worker lacks, each after the import chain that reaches it. A live
 * program can run it exactly when `lacks` is empty.
 */
export interface EntryReach {
  readonly file: string;
  readonly lacks: readonly string[];
}

/**
 * What each entry point in `entries` (specifier → file under `src/`, relative
 * to the repository) reaches that `standIns` does not supply, anywhere in its
 * runtime graph: a builtin it imports, or a name it takes from one that the
 * builtin's stand-in does not export; a member of `process` it reads; an event
 * it listens for on `process`.
 *
 * A read of `process` whole is no lack. It hands the object to code typed
 * against an interface (`ConsoleEnvironment`, `NodeTerminalHost`'s
 * `NodeProcess`), the bound `HOST_ACCESS` in `test/seam/ambient-process.ts`
 * requires each such read to argue, and the stand-in is that object.
 */
export function entryReaches(entries: ReadonlyMap<string, string>, standIns: StandIns): ReadonlyMap<string, EntryReach> {
  // [LAW:carrying-cost] Entry points share most of their graph; each file is parsed and scanned once.
  const parse = perFile(parseSourceFile);
  const supplied = perFile((file) => exportedNames(parse(file)));
  const builtinLacks = (literal: ts.StringLiteral): string[] => {
    const specifier = literal.text;
    if (!isBuiltin(specifier)) return [];
    const file = standIns.builtins.get(specifier);
    if (file === undefined) return [`imports ${specifier}`];
    return takenNames(literal)
      .filter((name) => !supplied(file).has(name))
      .map((name) => (name === WHOLE ? `imports ${specifier} whole` : `imports ${name} from ${specifier}`));
  };
  const lacksOf = perFile((file): readonly string[] => [
    ...new Set([
      ...runtimeModuleSpecifiers(parse(file)).flatMap(builtinLacks),
      ...ambientProcessReads(parse(file)).flatMap(({ surface }) =>
        surface.kind === "member" && !standIns.processMembers.has(surface.name) ? [`reads process.${surface.name}`] : [],
      ),
      ...ambientProcessEvents(parse(file)).flatMap((event) =>
        event === null ? ["listens on process for an event it names at run time"]
        : standIns.processEvents.has(event) ? []
        : [`listens for process "${event}"`],
      ),
    ]),
  ]);
  return new Map(
    [...entries].map(([specifier, file]) => [
      specifier,
      {
        file,
        lacks: reachableSourceModules([path.join(REPO_ROOT, file)], parse).flatMap(({ file: reached, via }) =>
          lacksOf(reached).map((lack) => `${via.join(" → ")} ${lack}`),
        ),
      },
    ]),
  );
}

/** What an import takes when it takes the module whole: a namespace, `export *`, `import()`. */
const WHOLE = "*";

/**
 * The names a runtime import takes from the module it names: each named
 * binding, `default`, or `WHOLE`; none for one run only for its effects.
 */
function takenNames(literal: ts.StringLiteral): readonly string[] {
  const statement = literal.parent;
  const named = (elements: ts.NodeArray<ts.ImportSpecifier | ts.ExportSpecifier>): string[] =>
    elements.filter((element) => !element.isTypeOnly).map((element) => (element.propertyName ?? element.name).text);
  if (ts.isImportDeclaration(statement)) {
    const clause = statement.importClause;
    const bindings = clause?.namedBindings;
    return [
      ...(clause?.name === undefined ? [] : ["default"]),
      ...(bindings === undefined ? [] : ts.isNamespaceImport(bindings) ? [WHOLE] : named(bindings.elements)),
    ];
  }
  if (ts.isExportDeclaration(statement)) {
    const clause = statement.exportClause;
    return clause !== undefined && ts.isNamedExports(clause) ? named(clause.elements) : [WHOLE];
  }
  return [WHOLE];
}

/**
 * The names a stand-in exports, read off its declarations. [LAW:no-silent-failure]
 * A statement exporting in a shape this does not read throws, naming the
 * file, rather than leaving out a name the stand-in supplies.
 */
function exportedNames(sf: ts.SourceFile): ReadonlySet<string> {
  return new Set(
    sf.statements.flatMap((statement): string[] => {
      const exported = ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
      if (!exported && !ts.isExportDeclaration(statement) && !ts.isExportAssignment(statement)) return [];
      if (ts.isVariableStatement(statement)) {
        return statement.declarationList.declarations.map(({ name }) => {
          if (!ts.isIdentifier(name)) throw new Error(`live-entries: ${sf.fileName} exports a destructured declaration, whose names this does not read`);
          return name.text;
        });
      }
      if (
        (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) &&
        statement.name !== undefined
      ) {
        return [statement.name.text];
      }
      throw new Error(`live-entries: ${sf.fileName} exports a ${ts.SyntaxKind[statement.kind]}, whose names this does not read`);
    }),
  );
}

/** `compute`, asked once per file. */
function perFile<T>(compute: (file: string) => T): (file: string) => T {
  const known = new Map<string, T>();
  return (file) => {
    if (!known.has(file)) known.set(file, compute(file));
    return known.get(file)!;
  };
}
