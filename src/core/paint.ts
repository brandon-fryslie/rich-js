/**
 * Painting frames over one another on a terminal: the bytes that take it,
 * paint each frame over the last one in place, and hand it back — and, on an
 * output that is not a terminal, the one frame that is left when it is handed
 * back.
 *
 * [LAW:one-source-of-truth] Where the cursor rests between frames, and how
 * many rows the next paint goes back over, is one fact, and a `SurfaceRenderer`
 * is its only owner: `App` holds one, and so does `Live` on a terminal, so
 * they cannot disagree about it. They once did: `Live` wrote a newline after its last row, and on a
 * frame as tall as the terminal that newline scrolled the screen, so every
 * refresh left the frame's top row behind in scrollback. The cursor rests on
 * the last row, and the newline that ends it is written once, when the frame
 * is handed back.
 */

import { asCodePoint, cellLen, nextGrapheme } from "./cells.js";
import type { OutputTarget } from "./color.js";
import type { Height } from "./protocol.js";
import { segmentsToString, shownOn } from "./render.js";
import { Segment } from "./segment.js";
import type { CaretShape } from "./style.js";
import { attemptEach, raised } from "./attempt.js";
import { makeLasting, type Undo } from "./exit-stack.js";
import { decisionWrite, joined, notSent, pick, plainWrite, sender, type SendOutput, type TerminalFeatures, type TerminalSend, type TerminalWrite } from "./terminal-capabilities.js";
import { TITLE_STACK, type TerminalDeclaration } from "./terminal-requests.js";
import { EMPTY_TERMINAL_STATE, NOTHING_COMMITTED, commitTerminalState, declaredState, resendWrapped, type Committed, type TerminalState } from "./terminal-state.js";

/**
 * Where a frame is painted. `alternate` is the whole terminal, in the
 * alternate screen buffer, so the rows printed before it are there again when
 * it is handed back. `inline` starts at the cursor's line, as tall as the
 * frame, and stays on the terminal when it is handed back.
 */
export type Surface = "alternate" | "inline";

/** The terminal a frame is painted on, in cells. */
export interface Screen {
  readonly rows: number;
  readonly cols: number;
}

/**
 * [LAW:dataflow-not-control-flow] The two surfaces differ only in these
 * values; every frame is painted by the same steps on both.
 */
interface Geometry {
  /** A region the frame fills, or a ceiling it keeps its own height under. */
  readonly exact: boolean;
  readonly enter: string;
  readonly leave: string;
  /** Bytes to the frame's first row from the cursor on its row `row`. */
  home(row: number): string;
  /** The rows this frame paints, so a shorter one overwrites the last. */
  painted(frameRows: number, lastRows: number, screenRows: number): number;
  /** Bytes from the cursor on the frame's last row to the line under it. */
  below(rows: number): string;
}

const GEOMETRY: Record<Surface, Geometry> = {
  alternate: {
    exact: true,
    enter: "\x1b[?1049h",
    // Leaving the buffer puts back the cursor the program had.
    leave: "\x1b[?1049l",
    home: () => "\x1b[H",
    // The frame is every row of the screen, so there is nothing left under it
    // — and after the terminal shrinks, painting the old count would scroll.
    painted: (frameRows) => frameRows,
    below: () => "",
  },
  inline: {
    exact: false,
    enter: "",
    leave: "",
    // `ESC[0A` still moves a row on some terminals, so a cursor already on
    // the first row has no move at all.
    home: (row) => up(row),
    // A shorter frame blanks the rows the last one left below it, as far as
    // the screen still reaches after a shrink.
    painted: (frameRows, lastRows, screenRows) => Math.max(frameRows, Math.min(lastRows, screenRows)),
    // Where the program's next line belongs.
    below: (rows) => (rows > 0 ? "\n" : ""),
  },
};

// Each row starts at its line's first cell and is erased as it is reached,
// rather than the frame cleared first, so no blank screen shows between two
// frames. The erase leads its row: after a row that fills the width, the
// cursor sits on its last cell, and an erase there would take it.
const ROW_START = "\r\x1b[2K";
// A frame's bytes between these two are shown at once: a terminal that has
// synchronized output (DEC private mode 2026 — iTerm2, kitty, WezTerm,
// Ghostty, foot, Windows Terminal …) holds the screen until the frame has
// fully arrived, so a repaint can never show a row erased and not yet
// redrawn. Thirty full-screen repaints a second show exactly that on a
// terminal that paints whenever bytes land, as a flicker over the whole
// frame. A terminal without the mode ignores both sequences.
const SYNC_START = "\x1b[?2026h";
const SYNC_END = "\x1b[?2026l";
const HIDE_CURSOR = "\x1b[?25l";
const SHOW_CURSOR = "\x1b[?25h";
const RESET_STYLE = "\x1b[0m";
// DECSCUSR: the cursor's shape, each blinking (odd) or steady (even); 0 is
// the terminal's default shape — its configured one on most, a
// blinking block on xterm. No sequence restores the shape a program before
// the take had set.
const CARET_CODES: Record<CaretShape, number> = { block: 1, underline: 3, bar: 5 };
const caretShape = (shape: CaretShape, destination: OutputTarget): string =>
  `\x1b[${CARET_CODES[shape] + (destination.reducedMotion ? 1 : 0)} q`;
const DEFAULT_SHAPE = "\x1b[0 q";

const up = (rows: number): string => (rows > 0 ? `\x1b[${rows}A` : "");
const down = (rows: number): string => (rows > 0 ? `\x1b[${rows}B` : "");

/**
 * Where a frame asks for the terminal's cursor: its first cell with a `caret`
 * style. A bar stands at the left edge of the column it is moved to, so one
 * marked on its cell's right side is moved past the cell; a block or an
 * underline covers the cell, whichever side the insertion point is on.
 */
interface Caret {
  readonly row: number;
  readonly col: number;
  readonly shape: CaretShape;
}

function caretIn(rows: readonly Segment[][]): Caret | undefined {
  for (const [row, line] of rows.entries()) {
    let col = 0;
    for (const segment of line) {
      const mark = segment.style?.caret;
      if (mark !== undefined && segment.text.length > 0) {
        const past = mark.shape === "bar" && mark.side === "right" ? cellLen(segment.text.slice(0, nextGrapheme(segment.text, asCodePoint(0)))) : 0;
        return { row, col: col + past, shape: mark.shape };
      }
      col += segment.cellLength;
    }
  }
  return undefined;
}

/**
 * `frame` fitted to the screen, and its caret where the terminal can show it.
 * A frame's rows are filled by the screen, so a right-to-left row its text
 * left unplaced stands at its start edge, and the caret is found on the row
 * as placed. It is found before the cut, so one past the screen's edge — a
 * row wider than the screen — stands on the last column rather than going
 * unshown.
 */
function fitted(frame: Segment[][], screen: Screen): { rows: Segment[][]; caret: Caret | undefined } {
  const placed = frame.map((line) => Segment.withLeadingFill(line, screen.cols));
  const caret = caretIn(placed);
  const rows = placed.map((line) => Segment.adjustLineLength(line, screen.cols, undefined, false));
  return { rows, caret: caret && { ...caret, col: Math.min(caret.col, Math.max(screen.cols - 1, 0)) } };
}

/**
 * A frame not yet drawn: the painter calls it when it is about to put the
 * frame on the output, so one that never shows a frame never pays to draw it.
 */
export type FrameSource = () => Segment[][];

/**
 * What paints a run of frames on an output, from `take` to `handBack`.
 */
export interface Renderer {
  /** The budget a frame renders under, on a screen `screenRows` tall. */
  height(screenRows: number): Height;
  /**
   * Whether this painter shows the terminal's cursor where a frame asks for
   * it (`Style.caret`) on `destination`: what a frame is drawn under as
   * `RenderOptions.caret`.
   */
  caret(destination: OutputTarget): boolean;
  /** Take the output. */
  take(): void;
  /**
   * Paint `frame` over the last frame. `frame` is already shaped to its
   * height by whoever set its budget. An empty frame erases the last one.
   */
  paint(frame: FrameSource, screen: Screen, destination: OutputTarget): void;
  /**
   * The write that puts `text` on the output while `frame` is the frame
   * standing on it, for the caller to send in one piece.
   */
  around(text: string, frame: FrameSource, screen: Screen, destination: OutputTarget): TerminalWrite;
  /** Hand the output back. The next `take` starts from wherever it then is. */
  handBack(): void;
  /**
   * What a frame drawn for this painter declares (`RenderOptions.declare`):
   * collected while it is drawn, committed when it is painted.
   */
  readonly declare: (declaration: TerminalDeclaration) => void;
}

/**
 * What a painter's output makes of what a commit decides: a terminal sends
 * each decision as made; an output that is not a terminal sends none of them.
 */
type Decide = (decided: TerminalSend) => TerminalSend;

const ON_A_TERMINAL: Decide = (decided) => decided;

// [LAW:single-enforcer] What a decision is on an output that is not a
// terminal: a decision not to send it. Every decision a painter makes passes
// here, so none of them carries a byte.
const NOT_A_TERMINAL: Decide = (decided) => notSent(decided.feature, `not sent: not a terminal (would be ${decided.reason})`);

/**
 * Whether the terminal's title is saved on its title stack: not saved;
 * saved, with the record that gives it back; or settled for as long as the
 * painter paints, `because` no push saved it or its pop was withheld.
 * Settled is a fact about the terminal, not a take: the program's title has
 * gone over the terminal's unsaved, so a later push would save the program's
 * own title and its pop would put that back.
 */
type TitleSave =
  | { readonly kind: "unsaved" }
  | { readonly kind: "saved"; readonly record: Undo }
  | { readonly kind: "settled"; readonly because: string };

const UNSAVED: TitleSave = { kind: "unsaved" };

// [LAW:one-source-of-truth] Where a saved title stands is its record's state,
// read when it is needed: the write that carries its pop goes out after the
// commit that decided it, so nothing the commit could note would be true yet.
function titleSave(title: TitleSave): TitleSave {
  if (title.kind !== "saved") return title;
  switch (title.record.state) {
    case "undone":
      return UNSAVED;
    case "withheld":
      return { kind: "settled", because: "its pop was withheld" };
    case "held":
    case "attempted":
      return title;
  }
}

/**
 * The one owner of what the terminal is believed to hold between frames:
 * the declarations of the frame being drawn, and the commit that returns the
 * write for what changed, for the painter to send with the frame — no bytes
 * where the output is not a terminal. The commit writes and logs nothing
 * itself: every decision it makes, the title's push and pop included, is in
 * the write it returns, so the send log hears them once they are out.
 */
class DeclaredState {
  private pending: TerminalDeclaration[] = [];
  private committed: Committed = NOTHING_COMMITTED;
  // The writes a commit has decided so far, for the one it returns. Every
  // method that adds to them returns them, so none outlives the call.
  private deciding: TerminalWrite[] = [];
  // [LAW:no-ambient-temporal-coupling] The title's record makes and undoes it
  // through here, so its push and pop go out in the write that carries the
  // commit deciding them, and the record goes `held`, or `undone`, as that
  // write returns.
  private readonly toWrite: SendOutput = (write) => {
    this.deciding.push(write);
  };
  // [LAW:one-source-of-truth] Whoever makes a lasting change holds its
  // record: the painter makes the title push in its commits, its hand-back's
  // included, so it holds the record of saving the terminal's title, and no
  // host's hand-back order can come between them.
  private title: TitleSave = UNSAVED;

  constructor(
    // [LAW:one-source-of-truth] Read from whoever holds them at each commit,
    // so what the terminal is learned to be reaches a painter mid-take.
    private readonly featuresOf: () => TerminalFeatures,
    private readonly decide: Decide,
  ) {}

  readonly declare = (declaration: TerminalDeclaration): void => {
    this.pending.push(declaration);
  };

  /**
   * A paint is over, whether or not it reached its commit: what its frame
   * declared and never committed is dropped, so it cannot join the next
   * frame's. Not at the paint's start, since a host may draw the frame first.
   */
  drop(): void {
    this.pending = [];
  }

  /**
   * The write for the frame's declarations committed, or `wanted`. Saving the
   * terminal's title is a lasting change made through its record, and the
   * push leads the write, ahead of the title it saves the terminal's from.
   */
  commit<P extends keyof TerminalState>(wanted: Pick<TerminalState, P> = declaredState(this.pending.splice(0))): TerminalWrite {
    const features = this.featuresOf();
    const committed = commitTerminalState(this.committed, wanted, features);
    const was = this.committed.sent.title;
    const shown = committed.next.sent.title;
    if (shown === undefined) this.giveBackTitle(was);
    else if (was === undefined) this.saveTitle(features);
    return this.written(committed);
  }

  // [LAW:one-source-of-truth] The terminal's title is saved as the program's
  // goes over it, its push and pop decided together under one read of the
  // features. Once settled it is never saved again.
  private saveTitle(features: TerminalFeatures): void {
    const title = titleSave(this.title);
    const push = this.decide(pick(TITLE_STACK, "push", features));
    switch (title.kind) {
      case "unsaved": {
        const record = makeLasting(
          this.toWrite,
          { made: push, undo: { send: this.decide(pick(TITLE_STACK, "pop", features)), idempotent: false } },
          (held) => (this.title = { kind: "saved", record: held }),
        );
        if (record === undefined) this.title = { kind: "settled", because: `no push saved it (${push.reason})` };
        return;
      }
      // [LAW:nothing-unseen] A push not made is a decision too. Saved while
      // its title is not shown only when the write of its push or pop threw.
      case "saved":
        this.toWrite(decisionWrite(notSent(TITLE_STACK.name, `not sent: the write that saved or gave back the terminal's title did not finish, so a push now might save the program's own (would be ${push.reason})`)));
        return;
      case "settled":
        this.toWrite(decisionWrite(notSent(TITLE_STACK.name, `not sent: the terminal's title is not saved, ${title.because}, so a push now would save the program's own (would be ${push.reason})`)));
        return;
    }
  }

  // The terminal's title given back by its record whenever a commit leaves no
  // title shown, the hand-back's included. The record says what is owed, not
  // the title's last transition, so a push whose write threw is still undone,
  // or withheld, at the hand-back.
  private giveBackTitle(was: string | undefined): void {
    const title = titleSave(this.title);
    switch (title.kind) {
      case "unsaved":
        return;
      case "saved":
        title.record.undo();
        return;
      case "settled":
        // [LAW:nothing-unseen] The pop not sent is a decision too.
        if (was !== undefined) this.toWrite(decisionWrite(notSent(TITLE_STACK.name, `not sent: the terminal's title is not saved, ${title.because}`)));
        return;
    }
  }

  /** What only a passthrough carried, sent again (`resendWrapped`): a reattached tmux client's terminal has forgotten it. */
  resend(): TerminalWrite {
    return this.written(resendWrapped(this.committed, this.featuresOf()));
  }

  // The commit's own sends after whatever the title decided, as one write.
  private written({ next, sends }: ReturnType<typeof commitTerminalState>): TerminalWrite {
    this.committed = next;
    for (const decided of sends) this.toWrite(decisionWrite(this.decide(decided)));
    return joined(this.deciding.splice(0));
  }

  /**
   * The writes that take away what this state set, for the painter to send
   * each whatever another throws: the terminal's title given back by its
   * record, then the empty state committed. Two writes, so a pop whose write
   * throws keeps nothing else from being taken away or logged.
   */
  handBack(): readonly TerminalWrite[] {
    this.giveBackTitle(this.committed.sent.title);
    const pop = joined(this.deciding.splice(0));
    return [pop, this.written(commitTerminalState(this.committed, EMPTY_TERMINAL_STATE, this.featuresOf()))];
  }

  /** The terminal is believed to show nothing, with nothing sent or logged: what was committed never reached it. */
  forget(): void {
    this.pending = [];
    this.committed = NOTHING_COMMITTED;
  }
}

/**
 * Paints frames on one surface of a terminal. It holds the last frame's own
 * rows on the terminal — what the next paint goes back over — from `take` to
 * `handBack`.
 */
export class SurfaceRenderer implements Renderer {
  private readonly geometry: Geometry;
  private rows = 0;
  // The frame's row the cursor stands on: its last, or the caret's.
  private at = 0;
  // Whether the cursor is shown, on the last frame's caret.
  private shown = false;
  // The shape a frame last gave the cursor since the take: written again only
  // when it changes, since a terminal restarts its blink on every DECSCUSR.
  private shaped: CaretShape | undefined;
  private readonly state: DeclaredState;
  private readonly send: SendOutput;
  readonly declare: (declaration: TerminalDeclaration) => void;

  constructor(
    surface: Surface,
    private readonly write: (bytes: string) => void,
    features: () => TerminalFeatures,
    // Whether `write` reaches a terminal: a host's output redirected to a file does not.
    terminal = true,
  ) {
    this.geometry = GEOMETRY[surface];
    this.state = new DeclaredState(features, terminal ? ON_A_TERMINAL : NOT_A_TERMINAL);
    this.send = sender((bytes) => this.write(bytes), (decided) => features().onSend?.(decided));
    this.declare = this.state.declare;
  }

  height(screenRows: number): Height {
    return { rows: screenRows, exact: this.geometry.exact };
  }

  /**
   * Where the terminal puts each glyph itself — a `logical` order, which it
   * reorders — a cell's place in the frame is not its column on the screen,
   * so the cursor would stand off its cell; the caret is drawn there instead.
   */
  caret(destination: OutputTarget): boolean {
    return destination.textOrder !== "logical";
  }

  /**
   * Bring the terminal to `wanted` now, between frames — a pointer shape set
   * while the frame stands — through the same commit a frame's declarations
   * take, so what was sent and what was refused have one record.
   */
  settle<P extends keyof TerminalState>(wanted: Pick<TerminalState, P>): void {
    this.send(this.state.commit(wanted));
  }

  /**
   * Send again, between frames, what the terminal held only through a
   * passthrough: a tmux client that reattached shows none of it.
   */
  resend(): void {
    this.send(this.state.resend());
  }

  /**
   * Take the terminal: the surface entered, the cursor hidden. Nothing is
   * declared yet: what a frame declared after the last take was handed back —
   * a view that suspended its app mid-frame — belongs to no frame of this one.
   */
  take(): void {
    this.state.drop();
    this.write(this.geometry.enter + HIDE_CURSOR);
  }

  /**
   * Paint `frame` over the last frame, and return it as painted. The cursor
   * is left shown on the frame's caret, if it asks for one, and hidden on its
   * last row otherwise. No row is wider than the screen, since one that
   * soft-wrapped would push every row below it down a row the next paint does
   * not go back over. The rows returned are what `destination` shows
   * (`shownOn`): under reduced motion, nothing in them blinks.
   */
  paint(frame: FrameSource, screen: Screen, destination: OutputTarget): Segment[][] {
    try {
      const { rows: fit, caret } = fitted(frame(), screen);
      const rows = fit.map((row) => row.map((segment) => shownOn(segment, destination)));
      // One write, then the send log: a log that prints, or ends the app,
      // finds the frame on the terminal and the painter matching it.
      this.send(joined([plainWrite(SYNC_START + this.over(rows, caret, screen, destination) + SYNC_END), this.state.commit()]));
      return rows;
    } finally {
      this.state.drop();
    }
  }

  /**
   * The frame erased, `text` written, and `frame` painted again on the line
   * under it — in one string, so no terminal ever shows the frame gone. The
   * frame fills whole lines, so text that stops mid-line is ended before it.
   */
  around(text: string, frame: FrameSource, screen: Screen, destination: OutputTarget): TerminalWrite {
    // Drawn before `over` moves the row count, so a frame that throws leaves
    // the painter matching the terminal it left untouched.
    try {
      const { rows, caret } = fitted(frame(), screen);
      const erase = this.over([], undefined, screen, destination);
      const ended = text.endsWith("\n") ? text : `${text}\n`;
      // One synchronized block around all three, so the terminal is released
      // only once the frame is back.
      return joined([plainWrite(SYNC_START + erase + ended + this.over(rows, caret, screen, destination) + SYNC_END), this.state.commit()]);
    } finally {
      this.state.drop();
    }
  }

  // The bytes that paint `rows` over the last frame. They go out in one
  // string, so whatever takes the last frame away arrives with the new one.
  // The cursor is hidden while they are written and shown again on the caret.
  private over(rows: Segment[][], found: Caret | undefined, screen: Screen, destination: OutputTarget): string {
    const caret = this.caret(destination) ? found : undefined;
    const painted = this.paintRows(rows, screen, destination);
    this.shown = caret !== undefined;
    if (caret === undefined) return painted;
    this.at = caret.row;
    const shape = caret.shape === this.shaped ? "" : caretShape(caret.shape, destination);
    this.shaped = caret.shape;
    // From the frame's last row: up to the caret's, then to its cell.
    const to = up(rows.length - 1 - caret.row) + "\r" + (caret.col > 0 ? `\x1b[${caret.col}C` : "");
    return painted + to + shape + SHOW_CURSOR;
  }

  private paintRows(rows: Segment[][], screen: Screen, destination: OutputTarget): string {
    const hide = this.shown ? HIDE_CURSOR : "";
    const painted = this.geometry.painted(rows.length, this.rows, screen.rows);
    const body = Array.from(
      { length: painted },
      (_, row) => ROW_START + segmentsToString(rows[row] ?? [], destination),
    ).join("\n");
    // Rows blanked below the frame are not the frame's: the cursor goes back
    // up to its last row, so the next frame and the program's next line start
    // from the frame's own height.
    const blanked = painted - Math.max(rows.length, 1);
    const back = up(blanked);
    const bytes = hide + this.geometry.home(this.at) + body + back;
    this.rows = rows.length;
    this.at = Math.max(rows.length - 1, 0);
    return bytes;
  }

  /**
   * Hand the terminal back: style reset, then the cursor shown on the
   * program's next line, the surface left, then the terminal's title given
   * back and the empty state committed, so the title's pop lands outside the
   * surface.
   *
   * [LAW:no-silent-failure] Attempted whole: a leave or a pop whose write
   * throws does not keep the rest from being taken away, or the rows from
   * being forgotten.
   */
  handBack(): void {
    const last = down(this.rows - 1 - this.at);
    const shape = this.shaped === undefined ? "" : DEFAULT_SHAPE;
    const errors = attemptEach([
      () => this.write(RESET_STYLE + last + shape + SHOW_CURSOR + this.geometry.below(this.rows) + this.geometry.leave),
      ...this.state.handBack().map((write) => () => this.send(write)),
      () => {
        this.rows = 0;
        this.at = 0;
        this.shown = false;
        this.shaped = undefined;
      },
    ]);
    if (errors.length > 0) throw raised(errors, "SurfaceRenderer: the hand-back");
  }
}

/**
 * Paints on an output that is not a terminal — a file, a pipe, a CI log — as
 * Rich's `Live` does: nothing while the frames change, since every one would
 * stay there for good with the escape sequences that move over it as literal
 * bytes, and the last frame once, printed as plain lines through `print`, when
 * the output is handed back. What is written around the frame goes out as it
 * was given. No frame is drawn but the one handed back.
 */
export class FinalFrameRenderer implements Renderer {
  private last: FrameSource = () => [];
  private readonly state: DeclaredState;
  private readonly send: SendOutput;
  readonly declare: (declaration: TerminalDeclaration) => void;

  constructor(
    private readonly print: (frame: Segment[][]) => void,
    features: () => TerminalFeatures,
  ) {
    this.state = new DeclaredState(features, NOT_A_TERMINAL);
    // Every decision here is one not to send, so no write carries a byte.
    this.send = sender((bytes) => {
      throw new Error(`a painter whose output is not a terminal sends nothing, and was handed ${JSON.stringify(bytes)} to write`);
    }, (decided) => features().onSend?.(decided));
    this.declare = this.state.declare;
  }

  height(screenRows: number): Height {
    return { rows: screenRows, exact: false };
  }

  caret(): boolean {
    return false;
  }

  take(): void {}

  paint(frame: FrameSource): void {
    this.last = frame;
  }

  around(text: string): TerminalWrite {
    return plainWrite(text);
  }

  handBack(): void {
    const frame = this.last;
    this.last = () => [];
    this.state.drop();
    this.print(frame());
    // The one frame drawn, and so the one declaration made: logged as not
    // sent. Nothing was shown, so there is nothing to take away after it, and
    // the next run starts from a terminal showing nothing, as it does.
    this.send(this.state.commit());
    this.state.forget();
  }
}
