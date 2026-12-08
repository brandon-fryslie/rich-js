/**
 * Traceback — renders error tracebacks with formatting.
 *
 * [LAW:effects-at-boundaries] Pure rendering: a caught value in, `Segment`s out.
 * Installing this as the process-wide crash handler touches `process.on` and
 * `process.exit`, so that lives behind the node seam as `installTraceback` in
 * `src/node/traceback.ts` — which is what keeps this module, and therefore the
 * main barrel, importable in a browser.
 *
 * [LAW:types-are-the-program] `TracebackOptions` names only what the renderer
 * reads. There is no `showLocals`: an `Error` carries a stack of locations and
 * nothing of the values in scope at them. The one way to get those in node —
 * an inspector session pausing on exceptions — would have to pause on every
 * throw, caught ones included, to serve `new Traceback(caughtError)`, and it
 * cannot exist in a browser at all. Nor is there a `width` or `theme`: those
 * sized and colored a source-code excerpt this renderer does not produce.
 */

import { Segment } from "../core/segment.js";
import { RichText, RichTextBuilder } from "../core/text.js";
import { Pretty, UNSEEN_DATA_BOUNDS } from "../core/pretty.js";
import { render, type Renderable, type RenderOptions } from "../core/protocol.js";
import { paddedContentWidth } from "./padding.js";
import { pattern, type Pattern } from "../core/pattern.js";

export interface TracebackOptions {
  readonly suppress?: readonly string[];
  readonly maxFrames?: number;
}

/**
 * One line of a stack: where a call was, as the engine wrote it.
 *
 * `location` is a file for most frames, but not for all of them — V8 writes
 * `index 0` for an element of `Promise.all`, `<anonymous>` for a builtin and
 * `native` for native code — so a frame with no line is a frame, not a
 * failure to read one. A line the reader recognises no shape in is also a
 * frame: its whole text is its location, so it shows as written rather than
 * vanishing from the stack.
 */
interface StackFrame {
  readonly function: string | undefined;
  readonly location: string;
  readonly line: number | undefined;
}

/**
 * A caught value as the report reads it: a name, a message, and the stack to
 * read frames from.
 */
interface Caught {
  readonly name: string;
  /**
   * The program's message, or the thrown value itself when it is not an error,
   * laid out at the width left after the name.
   */
  readonly message: (options: RenderOptions) => RichText;
  readonly frames: readonly StackFrame[];
  /**
   * The errors it gathers: the `errors` array an `AggregateError` carries, read
   * off any error carrying one, as `name` and `message` are read off any error
   * presenting them. None for any other value.
   */
  readonly members: Members;
}

/**
 * An error's `errors`, read for at most `max` members, the most the report
 * still has room for: those, and how many there are. The rest are counted,
 * never read, so a group of a million members costs the report what a group
 * of `max` does. A read that throws — a getter, a `Proxy` trap — is what the
 * report shows in their place.
 */
type Members = (max: number) => MembersRead;

type MembersRead =
  | { readonly kind: "read"; readonly shown: readonly unknown[]; readonly total: number }
  | { readonly kind: "threw"; readonly error: unknown };

const NO_MEMBERS: Members = () => ({ kind: "read", shown: [], total: 0 });

/**
 * [LAW:single-enforcer] The one read of `errors`, apart from the reads that
 * decide whether a value is an error at all: a throw here costs the report the
 * members, never the error's own name, message and frames.
 */
function membersOf(record: object): Members {
  return (max) => {
    try {
      const errors = (record as { readonly errors?: unknown }).errors;
      return Array.isArray(errors)
        ? { kind: "read", shown: errors.slice(0, max), total: errors.length }
        : { kind: "read", shown: [], total: 0 };
    } catch (error) {
      return { kind: "threw", error };
    }
  };
}

/**
 * [LAW:parse-dont-validate] The checkpoint between whatever a `catch` caught —
 * JavaScript lets a program throw any value — and the report. Anything with a
 * string `name` and a `message` is reported as the error it presents itself
 * as: that is every native error from any realm, which `instanceof Error`
 * would refuse for one from a `node:vm` context or an iframe, and any thrower
 * shaped like one. A message that is not a string — a native error's, assigned
 * after construction — is formatted by `Pretty` under the error's own name.
 * Anything else is reported as the value it is, under `NonError`, formatted by
 * `Pretty` so it reads the same in a browser as in node — with the frames of a
 * stack it carries, when it carries one.
 */
function readCaught(value: unknown): Caught {
  const fields = readFields(value);
  if (fields !== undefined && typeof fields.name === "string" && fields.hasMessage) {
    const { name, message } = fields;
    const text = typeof message === "string" ? message : undefined;
    return {
      name: name || "Error",
      message: text === undefined
        ? prettyMessage(message)
        : () => new RichText(text, { style: "traceback.text", end: "" }),
      frames: parseStack(fields.stack, name, text),
      members: fields.members,
    };
  }
  return {
    name: "NonError",
    message: prettyMessage(value),
    frames: parseStack(fields?.stack ?? "", undefined, undefined),
    // `Pretty` shows the whole value, `errors` included.
    members: NO_MEMBERS,
  };
}

interface Fields {
  name: unknown;
  hasMessage: boolean;
  message: unknown;
  stack: string;
  members: Members;
}

/**
 * The fields the report reads off a caught object, or `undefined` when it is
 * not an object or reading them throws — a getter that throws, a `Proxy` whose
 * trap does. Such a value is reported under `NonError`, where `Pretty` reads
 * it again and marks the read that threw as `[Threw: …]`, so the fault stays
 * in the report instead of taking the crash handler down with it.
 */
function readFields(value: unknown): Fields | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const record = value as { name?: unknown; message?: unknown; stack?: unknown };
    const stack = record.stack;
    return {
      name: record.name,
      hasMessage: "message" in record,
      message: record.message,
      stack: typeof stack === "string" ? stack : "",
      members: membersOf(record),
    };
  } catch {
    return undefined;
  }
}

function prettyMessage(value: unknown): (options: RenderOptions) => RichText {
  const pretty = new Pretty(value, UNSEEN_DATA_BOUNDS);
  return (options) => pretty.toText(options);
}

/** The first line V8 writes into an error's stack: `String(error)` at the throw. */
function header(name: string, message: string): string {
  if (!name) return message;
  if (!message) return name;
  return `${name}: ${message}`;
}

/**
 * Where the header that opens an error's stack ends, or `undefined` when the
 * stack does not open with the header the error now has.
 *
 * V8 writes `String(error)`; node writes its own errors' code into the name
 * there (`RangeError [ERR_X]: message`), so after the name may come one line of
 * anything before `: ` and the message.
 */
function headerEnd(stack: string, name: string, message: string): number | undefined {
  const endsLine = (at: number): boolean => at === stack.length || stack[at] === "\n";
  const plain = header(name, message);
  if (stack.startsWith(plain) && endsLine(plain.length)) return plain.length;
  if (!name || !stack.startsWith(name)) return undefined;
  const tail = `: ${message}`;
  const at = stack.indexOf(tail, name.length);
  if (at < 0 || stack.slice(name.length, at).includes("\n")) return undefined;
  return endsLine(at + tail.length) ? at + tail.length : undefined;
}

/**
 * Whether a stack line is shaped as V8's header — a name, then `:` or nothing —
 * rather than as a SpiderMonkey or JavaScriptCore frame, whose `@` comes before
 * the first `:` of its location. Read by shape, not by the error's name,
 * because the name may have been reassigned after V8 wrote the header too.
 */
function isHeaderShaped(line: string): boolean {
  const colon = line.indexOf(":");
  return !(colon < 0 ? line : line.slice(0, colon)).includes("@");
}

/**
 * The frames of a stack, in order.
 *
 * V8 opens a stack with the error's header, and a message can span lines that
 * look like frames, so the header comes off first, as the exact text it is.
 * When it does not open the stack, the message was reassigned after the throw
 * and what precedes the first V8 frame is that stale header — all of it, when
 * V8 recorded no frame, as under `Error.stackTraceLimit = 0`. SpiderMonkey and
 * JavaScriptCore write no header, so a stack that opens with one of their
 * frames is all frames. A value that is not an error has no name, so its stack is
 * read from its first V8 frame, or whole when it has none.
 */
function parseStack(stack: string, name: string | undefined, message: string | undefined): StackFrame[] {
  const end = name !== undefined && message !== undefined ? headerEnd(stack, name, message) : undefined;
  const lines = stack.slice(end ?? 0).split("\n").map((line) => line.trim()).filter((line) => line !== "");
  if (end !== undefined) return lines.map(parseFrame);
  const firstV8 = lines.findIndex((line) => V8_FRAME.test(line));
  if (firstV8 >= 0) return lines.slice(firstV8).map(parseFrame);
  return name !== undefined && lines[0] !== undefined && isHeaderShaped(lines[0]) ? [] : lines.map(parseFrame);
}

/**
 * V8 writes `at [async] [fn (]location[)]`. The `async` marker is not part of
 * any name, so it is read and dropped; the lookahead keeps `at async (…)` — a
 * function named `async` — a name.
 */
const V8_FRAME = pattern(/^at\s+(?:async\s+(?!\())?(.*)$/);
/**
 * SpiderMonkey and JavaScriptCore write `[fn]@location`, Firefox prefixing an
 * awaited call's name with a cause up to a `*` (`async*`, `promise callback*`),
 * which is dropped as V8's `async` is.
 */
const AT_SIGN_FRAME = pattern(/^(?:[^@]*\*)?([^@]*)@(.*)$/);

function parseFrame(text: string): StackFrame {
  const v8 = V8_FRAME.exec(text);
  if (v8) {
    const body = v8[1]!;
    const open = openingParen(body);
    return open > 0
      ? locate(body.slice(0, open).trim() || undefined, body.slice(open + 1, -1))
      : locate(undefined, body);
  }
  const atSign = AT_SIGN_FRAME.exec(text);
  if (atSign) return locate(atSign[1] || undefined, atSign[2]!);
  return { function: undefined, location: text, line: undefined };
}

/**
 * Where the parenthesised location that closes a V8 frame opens, or -1 when
 * the frame does not end in one. Matched from the end, because an eval
 * frame's location nests parentheses: `eval (eval at f (file:8:22), …)`.
 */
function openingParen(body: string): number {
  if (!body.endsWith(")")) return -1;
  let depth = 0;
  for (let i = body.length - 1; i >= 0; i--) {
    if (body[i] === ")") depth++;
    else if (body[i] === "(" && --depth === 0) return i;
  }
  return -1;
}

/**
 * The shapes a location takes, each read as its file and line, first match
 * wins. Code run by `eval` or `new Function` has no file of its own, so its
 * frame is placed at the call that ran it, which is where the source is: V8
 * nests that site inside the location (`eval at f (file:8:22), <anonymous>:1:1`,
 * innermost first-parenthesised for an eval inside an eval), and Firefox appends
 * the code to it (`file line 8 > eval:1:1`).
 */
const LOCATIONS: readonly Pattern[] = [
  pattern(/^eval at [^]*?\(([^()]+):(\d+):\d+\)/),
  pattern(/^(.*?) line (\d+) > (?:eval|Function)/),
  pattern(/^(.*?):(\d+)(?::\d+)?$/),
];

function locate(fn: string | undefined, location: string): StackFrame {
  for (const shape of LOCATIONS) {
    const match = shape.exec(location);
    if (match) return { function: fn, location: match[1]!, line: parseInt(match[2]!, 10) };
  }
  return { function: fn, location, line: undefined };
}

export class Traceback implements Renderable {
  /** What was caught, as it was handed in. */
  readonly error: unknown;
  readonly maxFrames: number;
  readonly suppress: readonly string[];
  private readonly reported: Reported;

  constructor(error: unknown, options?: TracebackOptions) {
    this.error = error;
    this.reported = reportedAs(error, [error], { left: UNSEEN_DATA_BOUNDS.maxLength });
    this.maxFrames = options?.maxFrames ?? 100;
    this.suppress = options?.suppress ?? [];
  }

  render(options: RenderOptions): Iterable<Segment> {
    return report(this.reported, this, options);
  }
}

/** A caught value as the report shows it: the value read, and its group. */
interface Reported {
  readonly caught: Caught;
  readonly group: Group;
}

/**
 * The members the report shows, and how many it counts instead, cut for one
 * of two reasons — `length`, the report's budget of members ran out, or
 * `depth`, the value sits too many groups deep for its members to be shown —
 * or the throw that reading them ended in.
 */
type Group =
  | {
      readonly kind: "read";
      readonly members: readonly Member[];
      readonly unshown: { readonly count: number; readonly cut: "length" | "depth" };
    }
  | { readonly kind: "threw"; readonly error: unknown };

/** A member shown under its index in `errors`: its own report, or `[Circular]` when it is a group it sits inside. */
type Member =
  | { readonly kind: "circular"; readonly index: number }
  | { readonly kind: "shown"; readonly index: number; readonly reported: Reported };

/**
 * `value` read for the report, and every member it shows, depth first.
 *
 * [LAW:single-enforcer] `budget` is the one bound on members, held for the
 * whole report: `UNSEEN_DATA_BOUNDS.maxLength` of them in all, however they are
 * spread among groups. A bound per group alone multiplies down the nesting — a
 * group holding one member a hundred times, nested sixteen deep, is seventeen
 * objects and 100^16 reports. `lineage` is the value and every group above it,
 * outermost first: a member in it is a cycle, and its length is the depth.
 */
function reportedAs(value: unknown, lineage: readonly unknown[], budget: { left: number }): Reported {
  const caught = readCaught(value);
  const cut = lineage.length < UNSEEN_DATA_BOUNDS.maxDepth ? "length" : "depth";
  const read = caught.members(cut === "length" ? budget.left : 0);
  if (read.kind === "threw") return { caught, group: read };
  const members: Member[] = [];
  for (const [index, member] of read.shown.entries()) {
    if (budget.left === 0) break;
    budget.left -= 1;
    members.push(
      lineage.includes(member)
        ? { kind: "circular", index }
        : { kind: "shown", index, reported: reportedAs(member, [...lineage, member], budget) },
    );
  }
  return { caught, group: { kind: "read", members, unshown: { count: read.total - members.length, cut } } };
}

/** The options that hold for an error and every member it gathers. */
type Settings = Pick<Traceback, "maxFrames" | "suppress">;

/** A part of the report, drawn at the width it is offered. */
type Block = (options: RenderOptions) => Iterable<Segment>;

/**
 * The narrowest width a member's report is set in at. A member and its label
 * step in from the group they belong to while that leaves this much; past it,
 * deeper members stop stepping in rather than narrow until their text has no
 * room, and the labels still say which group each belongs to.
 */
const MEMBER_MIN_WIDTH = 20;

// [LAW:single-enforcer] The report is `RichText`, so fitting it to the width
// is the one fitting every text in the library gets: a line wider than the
// report wraps, and a location wider than the report folds across lines
// whole, as Rich's does. Written as bare segments, each line was cropped at
// the edge instead, and a frame lost its file and line to a long path.
//
// The report is its blocks — the header, the frames, each member, the count of
// members not shown — with a blank line between each two, so the spacing is
// the same whichever of them a report has.
function* report(reported: Reported, settings: Settings, options: RenderOptions): Iterable<Segment> {
  const { caught, group } = reported;
  const header: Block = function* (options) {
    const text = new RichTextBuilder("", { end: "" });
    text.append(caught.name, "traceback.exc_type");
    text.append(": ");
    // The message starts after the name, so a value `Pretty` lays out fits the
    // width that is left on that line rather than overrunning it.
    text.append(caught.message({ ...options, maxWidth: Math.max(1, options.maxWidth - text.cellLength) }));
    text.append("\n");
    // The report sets its own lines: a right-to-left message line stays after the name it follows (`Segment.settled`).
    yield* Segment.settled(render(text.finish(), options));
  };

  // A suppressed frame keeps its place and shows its file and line only: it
  // is the same frame with no function name to show.
  const frames = caught.frames.map((frame) =>
    settings.suppress.some((s) => frame.location.includes(s)) ? { ...frame, function: undefined } : frame,
  );

  let entries: RichText[];
  const { maxFrames } = settings;
  if (maxFrames > 0 && frames.length > maxFrames) {
    // Spend the budget exactly: the tail takes `maxFrames - head` rather than
    // a second `head`, so an odd budget shows every frame it counts, and it
    // slices from an index because `slice(-0)` is the whole array.
    const head = Math.floor(maxFrames / 2);
    const omitted = frames.length - maxFrames;
    entries = [
      ...frames.slice(0, head).map(frameEntry),
      new RichText(`... ${omitted} frames omitted ...`, { style: "traceback.text", end: "" }),
      ...frames.slice(frames.length - (maxFrames - head)).map(frameEntry),
    ];
  } else {
    entries = frames.map(frameEntry);
  }
  // One row per entry, so a report with no frames has no frame block: empty
  // text is one line, as in Rich, and a block built as one text drew a blank
  // indented row under every frameless report.
  const frameBlocks: Block[] = entries.length > 0
    ? [(options) => indented(entries.map((entry) => (inner) => render(entry, inner)), 2, options)]
    : [];

  // An `AggregateError`'s members follow its frames, each a report of its own
  // set in under a label naming it as JavaScript does, `errors[i]` — Rich's
  // sub-exceptions of an exception group.
  const groupBlocks = group.kind === "read" ? readGroupBlocks(group, settings) : [unreadGroupBlock(group.error)];

  for (const [i, block] of [header, ...frameBlocks, ...groupBlocks].entries()) {
    if (i > 0) yield Segment.line();
    yield* block(options);
  }
}

/** Each member shown, then the count of those that are not. */
function readGroupBlocks(group: Extract<Group, { kind: "read" }>, settings: Settings): Block[] {
  const memberBlocks = group.members.map((member): Block => function* (options) {
    const room = Math.max(0, options.maxWidth - MEMBER_MIN_WIDTH);
    yield* indented([(inner) => render(memberLabel(member), inner)], Math.min(2, room), options);
    if (member.kind === "shown") {
      yield* indented([(inner) => report(member.reported, settings, inner)], Math.min(4, room), options);
    }
  });

  const { count, cut } = group.unshown;
  const countBlocks: Block[] = count > 0
    ? [(options) => indented([(inner) => render(new RichText(
        cut === "length" ? `... ${count} more errors` : `... ${count} errors nested too deep to show`,
        { style: "traceback.text", end: "" },
      ), inner)], 2, options)]
    : [];
  return [...memberBlocks, ...countBlocks];
}

/** Where the members would be, what reading `errors` threw, laid out by `Pretty`. */
function unreadGroupBlock(error: unknown): Block {
  const thrown = prettyMessage(error);
  return (options) => indented([(inner) => {
    const label = new RichTextBuilder("errors:", { style: "traceback.title", end: "" });
    label.append(" reading them threw ", "traceback.text");
    label.append(thrown({ ...inner, maxWidth: Math.max(1, inner.maxWidth - label.cellLength) }));
    return render(label.finish(), inner);
  }], 2, options);
}

function memberLabel(member: Member): RichText {
  const label = new RichText(`errors[${member.index}]:`, { style: "traceback.title", end: "" });
  return member.kind === "circular" ? label.append(" [Circular]", "traceback.text") : label;
}

/**
 * Blocks set in `by` columns from the report's edge, so a line that wraps
 * continues under itself instead of at the edge, where it read as a line of
 * its own. The width is divided as `Padding` divides it; the rows are not
 * padded out on the right, as `Padding`'s are, because trailing blanks on
 * every line of a crash report are bytes nobody asked for.
 */
function* indented(
  blocks: readonly Block[],
  by: number,
  options: RenderOptions,
): Iterable<Segment> {
  const inner = { ...options, maxWidth: paddedContentWidth(options.maxWidth, by, 0) };
  const indent = new Segment(" ".repeat(by));
  for (const block of blocks) {
    for (const line of Segment.splitLines(block(inner))) {
      // A blank line stays empty rather than becoming the indent alone.
      if (line.length > 0) yield indent;
      yield* line;
      yield Segment.line();
    }
  }
}

function frameEntry(frame: StackFrame): RichText {
  const entry = new RichTextBuilder("", { end: "" });
  if (frame.function) {
    entry.append(frame.function, "bold");
    entry.append(" ");
  }
  entry.append(frame.location, "dim");
  if (frame.line !== undefined) {
    entry.append(":");
    entry.append(String(frame.line), "traceback.offset");
  }
  return entry.finish();
}
