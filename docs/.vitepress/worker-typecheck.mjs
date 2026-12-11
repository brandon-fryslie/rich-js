import path from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import ts from "typescript";

/** @type {{ root: string; entries: [string, string][]; environment: string; options: ts.CompilerOptions }} */
const { root, entries, environment, options } = workerData;

/** @param {ts.Diagnostic} diagnostic */
function format(diagnostic) {
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
  if (diagnostic.file === undefined || diagnostic.start === undefined) return message;
  const { line, character } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
  return `${path.relative(root, diagnostic.file.fileName)}:${line + 1}:${character + 1}: ${message}`;
}

const host = ts.createCompilerHost(options);
const readSource = host.getSourceFile.bind(host);
// Each root has its own program. Reuse parsed files without merging the entry
// points' ambient declarations or attributing errors across roots.
/** @type {Map<string, ts.SourceFile>} */
const sources = new Map();
/** @type {ts.CompilerHost["getSourceFile"]} */
const getSourceFile = (file, languageVersion, onError, shouldCreateNewSourceFile) => {
  if (!shouldCreateNewSourceFile) {
    const cached = sources.get(file);
    if (cached !== undefined) return cached;
  }
  const source = readSource(file, languageVersion, onError, shouldCreateNewSourceFile);
  if (source !== undefined) sources.set(file, source);
  return source;
};
host.getSourceFile = getSourceFile;

const diagnostics = new Map(entries.map(([id, file]) => {
  const program = ts.createProgram([path.resolve(root, file), environment], options, host);
  const errors = ts.getPreEmitDiagnostics(program).map(format);
  const nodeTypes = program.getSourceFiles().find((source) => /\/node_modules\/@types\/node\//.test(source.fileName));
  if (nodeTypes !== undefined) {
    errors.push(`${path.relative(root, nodeTypes.fileName)}:1:1: Node ambient declarations enter the worker program through a dependency.`);
  }
  return [id, errors];
}));

if (parentPort === null) throw new Error("The worker compatibility checker requires a parent thread");
parentPort.postMessage(diagnostics);
