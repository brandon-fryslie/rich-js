/*
 * Every read of node's ambient `process` in a source file, and what each one
 * takes off it.
 *
 * One purpose: the scan — what a file reads off `process`, and which of its
 * events it listens for. Two rules read its answer and judge it differently.
 * `test/seam/ambient-process.ts` holds every read in `src/` to `HOST_ACCESS`,
 * its registry of who may reach the host and why; the docs runner
 * (`docs/.vitepress/live-entries.ts`) keeps an entry point out of the live
 * library when it reads a member the simulated process does not have, or
 * listens for an event it never raises. The scan knows about neither rule.
 *
 * [LAW:effects-at-boundaries] Syntax only: callers hand in a parsed tree.
 */

import ts from "typescript";
import { repoRelative } from "./repo-facts.js";
import { isNameSlot } from "./identifiers.js";

/** The global this scan is about. */
const AMBIENT_HOST = "process";

/**
 * What a read takes off the ambient host.
 *
 * [LAW:types-are-the-program] Two variants rather than a member name that is
 * sometimes absent. A named read is bounded by that name; a read of the object
 * itself is bounded by nothing this scan can see, and the entry that permits
 * one has to argue what bounds it instead. Collapsing them into one optional
 * field would let the weaker claim be written where the stronger one is meant.
 */
export type HostSurface =
  | { readonly kind: "member"; readonly name: string }
  | { readonly kind: "object" };

/** One place in `src/` that reads the ambient host. */
export interface AmbientRead {
  readonly file: string;
  readonly line: number;
  readonly surface: HostSurface;
}

export const member = (name: string): HostSurface => ({ kind: "member", name });
export const WHOLE_OBJECT: HostSurface = { kind: "object" };

/**
 * Every read of the ambient host in `sf`, in source order.
 *
 * `typeof process` is not a read and is skipped. It is the one expression in
 * the language that can mention an unbound name without throwing, and it takes
 * nothing off the host — it asks whether a host is there. Counting it would
 * put a whole-object entry against every file that guards carefully, which
 * inverts the signal this list exists to carry. Nothing hides behind the
 * skip: whatever the guard protects is itself a read, so
 * `typeof process === "undefined" ? {} : process.env` still reports `env`.
 *
 * Its type-query twin — `typeof process.env` in a type position — is pruned as
 * a whole subtree rather than matched on the identifier's parent, which is
 * what makes the dotted spelling come out right: there the parent is the
 * `QualifiedName`. That is the only exemption for a type position. Type nodes
 * are otherwise walked, unlike in `browser-safe.ts`, which prunes them all and
 * pays for it by re-entering class `extends` clauses — a type node that runs.
 *
 * Shadowing is deliberately unanswered. A file that binds its own `process`
 * reports anyway and has to say so in an entry. Answering it properly needs
 * scope resolution, and the strict direction costs nothing while nothing in
 * `src/` shadows the name — where a lenient one would silently excuse a real
 * read the day something did.
 */
export function ambientProcessReads(sf: ts.SourceFile): AmbientRead[] {
  const file = repoRelative(sf.fileName);
  const out: AmbientRead[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isTypeQueryNode(node)) return;
    if (ts.isIdentifier(node) && node.text === AMBIENT_HOST && isHostRead(node)) {
      out.push({
        file,
        line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
        surface: surfaceOf(node),
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** The methods a listener is added to an event emitter with. */
const LISTENS: ReadonlySet<string> = new Set(["on", "once", "addListener", "prependListener", "prependOnceListener"]);

/**
 * Every event `sf` adds a listener for on the ambient host — the `"exit"` of
 * `process.on("exit", …)` — in source order: `null` where the event is named
 * by anything but a string literal, which this scan cannot read.
 */
export function ambientProcessEvents(sf: ts.SourceFile): (string | null)[] {
  const out: (string | null)[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === AMBIENT_HOST &&
      isHostRead(node.expression.expression) &&
      LISTENS.has(node.expression.name.text)
    ) {
      const [event] = node.arguments;
      out.push(event !== undefined && ts.isStringLiteralLike(event) ? event.text : null);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** How a surface is spelled in source, which is how a failure should name it. */
export function describeSurface(surface: HostSurface): string {
  return surface.kind === "member"
    ? `\`process.${surface.name}\``
    : "`process` itself, whole";
}

/** Whether two surfaces take the same thing off the host. */
export function sameSurface(a: HostSurface, b: HostSurface): boolean {
  return a.kind === "member" && b.kind === "member" ? a.name === b.name : a.kind === b.kind;
}

/** Whether this occurrence of the name reads the global rather than naming a slot. */
function isHostRead(id: ts.Identifier): boolean {
  return !ts.isTypeOfExpression(id.parent) && !isNameSlot(id);
}

/**
 * What is taken off the host at this occurrence.
 *
 * An element access resolves to a member only when its key is a literal;
 * `process[name]` could be any property, so it reports as the whole object and
 * has to be argued for as one.
 */
function surfaceOf(id: ts.Identifier): HostSurface {
  const parent = id.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.expression === id) {
    return member(parent.name.text);
  }
  if (ts.isElementAccessExpression(parent) && parent.expression === id) {
    const key = parent.argumentExpression;
    if (ts.isStringLiteralLike(key)) return member(key.text);
  }
  return WHOLE_OBJECT;
}
