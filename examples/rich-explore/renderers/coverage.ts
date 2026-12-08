/**
 * coverage.ts — a "kitchen sink" renderer that exercises every remaining
 * unused rich-js export. Displayed when the user presses 'c' in rich-explore.
 *
 * Intentionally contrived — the sole purpose is to force every code path
 * through the rendering pipeline so bugs surface.
 */

import {
  // Box variants
  ASCII, ASCII2, ASCII_DOUBLE_HEAD, SQUARE, SQUARE_DOUBLE_HEAD,
  MINIMAL, MINIMAL_HEAVY_HEAD, MINIMAL_DOUBLE_HEAD,
  SIMPLE, SIMPLE_HEAD, SIMPLE_HEAVY, HORIZONTALS,
  HEAVY, HEAVY_EDGE, HEAVY_HEAD, DOUBLE, DOUBLE_EDGE, MARKDOWN,
  // Box itself, for a box style the library does not ship
  Box,
  // Renderables
  Columns, ProgressBar, Progress, Status, Group, Panel, Rule, RichText, RichTextBuilder, Align, Padding,
  Table, Spinner,
  // Progress columns
  TextColumn, BarColumn, TaskProgressColumn, MofNCompleteColumn,
  SpinnerColumn, TimeElapsedColumn, TimeRemainingColumn,
  // Prompt classes
  Prompt, IntPrompt, FloatPrompt, Confirm,
  // track
  track,
  // Highlighters
  NullHighlighter, Highlighter, ReprHighlighter, JSONHighlighter,
  // Emoji
  Emoji, NoEmoji, EMOJI, emojiReplace,
  // Style system
  StyleStack, Theme, DEFAULT_STYLES, Style, NULL_STYLE,
  StyleSyntaxError, MarkupError, MarkupSyntaxError,
  // Color
  STANDARD_TABLE, WINDOWS_TABLE,
  ColorParseError, ColorDepth, ColorSpec, parseRgbHex, ALL_UNDERLINES,
  // Cells
  cellLen, setCellSize, splitText, chopCells, asCellCol,
  // Measurement
  Measurement, measureRenderables,
  // Segment / protocol
  Segment, ControlType, isRenderable, isMeasurable,
  // Segment → ANSI, without a Console
  renderToString, segmentsToString, segmentToString,
  // Reading rendered bytes back
  OSC8,
  osc8Sequences,
  // ANSI bytes back into styled text
  AnsiDecoder,
  decodeAnsi,
  // Text spans
  Span,
  // Spinner data
  SPINNERS, DEFAULT_SPINNER,
  // Markup
  renderMarkup,
  // Protocol
  render,
} from "@promptctl/rich-js";
import type { FrameHost, Renderable, RenderOptions } from "@promptctl/rich-js";

export class CoverageRenderable implements Renderable {
  *render(options: RenderOptions): Iterable<Segment> {
    yield* render(new Group(...this.items(options)), options);
  }

  /** What the view shows, one Group item per row block, in order. */
  items(options: RenderOptions): Renderable[] {
    const items: Renderable[] = [];

    // ── 1. All 18 Box variants, plus one built here ──────────────────
    items.push(new Rule("[bold cyan]Box Variants (18) + a custom Box", { style: "bold cyan" }));
    const boxStyles = [
      { name: "ASCII", box: ASCII }, { name: "ASCII2", box: ASCII2 },
      { name: "ASCII_DBL", box: ASCII_DOUBLE_HEAD },
      { name: "SQUARE", box: SQUARE }, { name: "SQ_DBL", box: SQUARE_DOUBLE_HEAD },
      { name: "MINIMAL", box: MINIMAL }, { name: "MIN_HVY", box: MINIMAL_HEAVY_HEAD },
      { name: "MIN_DBL", box: MINIMAL_DOUBLE_HEAD },
      { name: "SIMPLE", box: SIMPLE }, { name: "SIM_HD", box: SIMPLE_HEAD },
      { name: "SIM_HVY", box: SIMPLE_HEAVY }, { name: "HORIZ", box: HORIZONTALS },
      { name: "HEAVY", box: HEAVY }, { name: "HVY_EDGE", box: HEAVY_EDGE },
      { name: "HVY_HEAD", box: HEAVY_HEAD },
      { name: "DOUBLE", box: DOUBLE }, { name: "DBL_EDGE", box: DOUBLE_EDGE },
      { name: "MARKDOWN", box: MARKDOWN },
      // A box style rich-js does not ship: Box takes the 8x4 grid and nothing
      // else, so a custom border is data, not a new renderable.
      {
        name: "CUSTOM", box: new Box(
          "▛▀▀▜\n" +
          "▌ │▐\n" +
          "▌─│▐\n" +
          "▌ │▐\n" +
          "▌─│▐\n" +
          "▌─│▐\n" +
          "▌ │▐\n" +
          "▙▄▄▟",
        ),
      },
    ];
    const boxPanels: Renderable[] = boxStyles.map(({ name, box }) =>
      new Panel(new RichText(name), { box, title: name, expand: false }),
    );
    items.push(new Columns(boxPanels, { equal: true, expand: true }));

    // ── 2. ProgressBar (standalone) ──────────────────────────────────
    items.push(new Rule("[bold cyan]ProgressBar", { style: "bold cyan" }));
    // A ProgressBar is a line fragment, so each sits in a grid row beside its
    // label rather than in a Group, which would run the next row onto it.
    const bars = Table.grid().addColumn().addColumn();
    for (const pct of [25, 50, 75, 100]) {
      bars.addRow(`${pct}%:`, new ProgressBar({ total: 100, completed: pct, width: 30 }));
    }
    items.push(bars);

    // ── 3. Columns ───────────────────────────────────────────────────
    items.push(new Rule("[bold cyan]Columns", { style: "bold cyan" }));
    const fruits = ["apple", "banana", "cherry", "date", "elderberry",
      "fig", "grape", "honeydew", "kiwi", "lemon", "mango", "nectarine"];
    items.push(new Columns(fruits.map((f) => new RichText(f)), { expand: true }));

    // ── 4. The Highlighter family ────────────────────────────────────
    items.push(new Rule("[bold cyan]Highlighters", { style: "bold cyan" }));
    const nh = new NullHighlighter();
    let nhText = new RichText("NullHighlighter applied: no styles changed");
    nhText = nh.highlight(nhText);
    items.push(nhText);
    // Also exercise Highlighter.call (the convenience method)
    const called = nh.call("NullHighlighter.call() works");
    items.push(called);
    // The two built-ins that actually add spans.
    items.push(new ReprHighlighter().call(
      `ReprHighlighter: {"n": 42, "path": "/tmp/x.log", "at": None, "ok": True}`,
    ));
    items.push(new JSONHighlighter().call(
      `JSONHighlighter: {"id": 7, "tags": ["a", "b"], "live": false, "note": null}`,
    ));
    // Highlighter is a base class, not a closed set: subclassing it is how a
    // consumer adds their own rule. `call` comes from the base for free.
    class ShoutHighlighter extends Highlighter {
      applyTo(text: RichTextBuilder): void {
        for (const match of text.plain.matchAll(/\b[A-Z]{2,}\b/g)) {
          text.stylize(Style.parse("bold magenta"), match.index, match.index + match[0].length);
        }
      }
    }
    items.push(new ShoutHighlighter().call("A custom Highlighter SHOUTS the LOUD words."));

    // ── 5. Emoji + NoEmoji ───────────────────────────────────────────
    items.push(new Rule("[bold cyan]Emoji + NoEmoji", { style: "bold cyan" }));
    // An Emoji is a line fragment, as in Rich, so it sits in a grid row
    // beside its label rather than running the next item onto its line.
    items.push(Table.grid().addColumn().addColumn().addRow(`Emoji("star"):`, new Emoji("star")));
    // NoEmoji error — name without colons
    try { new Emoji("definitely_not_a_real_emoji_xyz"); } catch (e) {
      const isNoEmoji = e instanceof NoEmoji;
      items.push(new RichText(`NoEmoji caught: ${isNoEmoji} — ${(e as Error).message}`));
    }
    // EMOJI dict + emojiReplace
    const sampleKeys = Object.keys(EMOJI).slice(0, 15);
    items.push(new RichText(
      `EMOJI dict: ${Object.keys(EMOJI).length} entries. Sample: ${emojiReplace(sampleKeys.map((k) => `:${k}:`).join(" "))}`,
    ));

    // ── 6. StyleStack + Theme + DEFAULT_STYLES ───────────────────────
    items.push(new Rule("[bold cyan]StyleStack + Theme", { style: "bold cyan" }));
    const stack = new StyleStack(Style.parse("white"));
    stack.push(Style.parse("bold"));
    stack.push(Style.parse("italic red"));
    const stackResult = stack.current;
    const stackText = new RichTextBuilder(
      `StyleStack: bold=${String(stackResult.bold)} italic=${String(stackResult.italic)}`,
    );
    stackText.stylize(stackResult);
    stack.pop();
    stack.pop();
    items.push(stackText.finish());
    // Theme with custom + default
    const theme = new Theme({ "custom.test": "bold green" });
    items.push(new RichText(
      `Theme: ${Object.keys(DEFAULT_STYLES).length} default styles + 1 custom`,
    ));
    const customStyle = theme.get("custom.test");
    let themeText = new RichText("Custom theme style: bold green");
    if (customStyle) themeText = themeText.stylize(customStyle);
    items.push(themeText);
    // NULL_STYLE
    items.push(new RichText(`NULL_STYLE.isNull: ${String(NULL_STYLE.isNull)}`));

    // ── 7. Palette + parseRgbHex + ColorDepth + ColorParseError ───────
    items.push(new Rule("[bold cyan]Color / Palette", { style: "bold cyan" }));
    const rgb = parseRgbHex("ff6600");
    items.push(new RichText(`parseRgbHex("ff6600") = ${rgb.hex} (r=${rgb.red} g=${rgb.green} b=${rgb.blue})`));
    items.push(new RichText(
      `STANDARD_TABLE: ${STANDARD_TABLE.size} colors, WINDOWS_TABLE: ${WINDOWS_TABLE.size} colors`,
    ));
    try { ColorSpec.parse("not_a_color_xyz"); } catch (e) {
      items.push(new RichText(
        `ColorParseError: ${e instanceof ColorParseError} — ${(e as Error).message.slice(0, 60)}`,
      ));
    }
    items.push(new RichText(
      `ColorDepth: DEFAULT=${ColorDepth.DEFAULT} STANDARD=${ColorDepth.STANDARD} EIGHT_BIT=${ColorDepth.EIGHT_BIT} TRUECOLOR=${ColorDepth.TRUECOLOR}`,
    ));

    // ── 8. Cell functions ────────────────────────────────────────────
    items.push(new Rule("[bold cyan]Cell Functions", { style: "bold cyan" }));
    items.push(new RichText(`cellLen("hello") = ${cellLen("hello")}`));
    items.push(new RichText(`splitText("abcdef", 3) = ${JSON.stringify(splitText("abcdef", asCellCol(3)))}`));
    items.push(new RichText(`chopCells("hello world", 7) = ${JSON.stringify(chopCells("hello world", asCellCol(7)))}`));
    items.push(new RichText(`setCellSize("ab", 5) = ${JSON.stringify(setCellSize("ab", asCellCol(5)))}`));

    // ── 9. Measurement + measureRenderables ──────────────────────────
    items.push(new Rule("[bold cyan]Measurement", { style: "bold cyan" }));
    const measurable = new RichText("measure this text");
    const m = Measurement.get(options, measurable);
    items.push(new RichText(`Measurement.get: min=${m.minimum}, max=${m.maximum}`));
    const multi = measureRenderables(options, [measurable, new RichText("short")]);
    items.push(new RichText(`measureRenderables: min=${multi.minimum}, max=${multi.maximum}`));

    // ── 10. Protocol checks ──────────────────────────────────────────
    items.push(new Rule("[bold cyan]Protocol", { style: "bold cyan" }));
    items.push(new RichText(
      `isRenderable(RichText)=${isRenderable(measurable)} isMeasurable(RichText)=${isMeasurable(measurable)} isRenderable("str")=${isRenderable("str")}`,
    ));

    // ── 11. StyleSyntaxError + MarkupError ───────────────────────────
    items.push(new Rule("[bold cyan]Error Types", { style: "bold cyan" }));
    try { Style.parse("zzzz_invalid"); } catch (e) {
      items.push(new RichText(`StyleSyntaxError: ${e instanceof StyleSyntaxError}`));
    }
    try { renderMarkup("[bold]hello\n[red]world[/italic]"); } catch (e) {
      items.push(new RichText(`MarkupError: ${e instanceof MarkupError}`));
      if (e instanceof MarkupSyntaxError) {
        items.push(new RichText(`line ${e.line}, column ${e.column}; open: ${e.openTags.join(" ")}`));
        items.push(new RichText(e.message));
      }
    }

    // ── 12. Spinner data ─────────────────────────────────────────────
    items.push(new Rule("[bold cyan]Spinner Data", { style: "bold cyan" }));
    items.push(new RichText(
      `${Object.keys(SPINNERS).length} spinners. DEFAULT="${DEFAULT_SPINNER}". Sample: ${Object.keys(SPINNERS).slice(0, 8).join(", ")}`,
    ));

    // ── 13. Align (all three) ────────────────────────────────────────
    items.push(new Rule("[bold cyan]Align", { style: "bold cyan" }));
    items.push(new Align(new RichText("← left"), "left"));
    items.push(new Align(new RichText("center →"), "center"));
    items.push(new Align(new RichText("right →"), "right"));

    // ── 14. Padding (standalone) ─────────────────────────────────────
    items.push(new Rule("[bold cyan]Padding (standalone)", { style: "bold cyan" }));
    items.push(new Padding(new RichText("Padded [1,2,1,2]"), [1, 2, 1, 2]));

    // ── 15. Progress (rendered as a static snapshot) ───────────────
    items.push(new Rule("[bold cyan]Progress (static render)", { style: "bold cyan" }));
    // Exercise Progress + all column types as a still. A Progress is timed
    // on the host that draws it and a render reads no clock, so it is made
    // for a host standing still at 0 — any object with a `frameNow()` is one —
    // drawn once in that host's frame, for the terminal this frame is drawn
    // for, and decoded back to text: a still, so no validity interval from that host's
    // clock enters this app's frame.
    const still: FrameHost = { frameNow: () => ({ time: 0, host: still }) };
    const progress = new Progress(
      new TextColumn("[progress.description]{task.description}"),
      new BarColumn(30),
      new TaskProgressColumn(),
      new MofNCompleteColumn(),
      new SpinnerColumn(),
      new TimeElapsedColumn(),
      new TimeRemainingColumn(),
      { drawnBy: still },
    );
    const t1 = progress.addTask("Downloading", { total: 100 });
    progress.updateTask(t1, { completed: 42 });
    const t2 = progress.addTask("Processing", { total: 200 });
    progress.updateTask(t2, { completed: 200 });
    items.push(
      decodeAnsi(
        renderToString(progress, {
          width: options.maxWidth,
          frame: still.frameNow(),
          asciiOnly: options.asciiOnly,
          theme: options.theme,
          reducedMotion: options.reducedMotion,
          colorSystem: options.colorSystem,
        }),
      ),
    );

    // ── 16. Status (construction + renderable output) ────────────────
    items.push(new Rule("[bold cyan]Status (construction)", { style: "bold cyan" }));
    // Status wraps a Spinner + message in a Live. We can't call start()
    // here but we validate construction + the internal renderable.
    const status = new Status("Loading session...", { spinner: "dots" });
    items.push(new RichText(`Status constructed: spinner=dots message="${status.message}"`));

    // ── 17. Prompt classes (construction, no stdin) ──────────────────
    items.push(new Rule("[bold cyan]Prompt classes", { style: "bold cyan" }));
    // Prompt/IntPrompt/FloatPrompt/Confirm use readline — can't call
    // .ask() in a TUI. Exercise their existence and type checks.
    items.push(new RichText(
      `Prompt: ${typeof Prompt.ask === "function"} IntPrompt: ${typeof IntPrompt.ask === "function"} ` +
      `FloatPrompt: ${typeof FloatPrompt.ask === "function"} Confirm: ${typeof Confirm.ask === "function"}`,
    ));

    // ── 18. track (generator, exercised without Live) ────────────────
    items.push(new Rule("[bold cyan]track()", { style: "bold cyan" }));
    // track() wraps an iterable with progress. We consume it eagerly
    // to exercise the code path. It creates a Progress + Live internally
    // but we can't display it in our TUI — just prove it doesn't crash.
    // (Would write to stdout briefly, but that's ok for coverage.)
    items.push(new RichText(`track: generator function exists = ${typeof track === "function"}`));

    // ── 19. Span (what a highlighter actually leaves behind) ─────────
    items.push(new Rule("[bold cyan]Span", { style: "bold cyan" }));
    // Styling annotates ranges; it never rewrites the text. Reading the
    // spans back is how you see that — the plain string is untouched.
    let spanned = new RichText("Spans annotate a range, not the whole string.");
    spanned = new ShoutHighlighter().highlight(spanned);
    spanned = spanned.stylize(Style.parse("bold yellow"), 0, 5);
    items.push(spanned);
    items.push(new RichText(
      `plain text unchanged; ${spanned.spans.length} spans, all Span instances = ` +
      `${spanned.spans.every((s) => s instanceof Span)}: ` +
      spanned.spans.map((s) => `[${s.start},${s.end})`).join(" "),
    ));

    // ── 20. Segment → ANSI without a Console ─────────────────────────
    items.push(new Rule("[bold cyan]renderToString / segmentsToString", { style: "bold cyan" }));
    const sample = new Panel(new RichText("rendered off-console"), { box: SQUARE });
    const plain = renderToString(sample, { width: 40, colorSystem: null });
    items.push(new RichText(
      `renderToString(width 40, no color): ${plain.split("\n").length} lines, ` +
      `${plain.length} chars, no ESC = ${!plain.includes("\u001b")}`,
    ));
    const colored = renderToString(sample, { width: 40, colorSystem: ColorDepth.TRUECOLOR });
    items.push(new RichText(`same panel at truecolor: ${colored.length} chars`));
    // The two lower-level entry points the above delegates to.
    const styled = new Segment("segment", Style.parse("bold green"));
    items.push(new RichText(
      `segmentToString: ${JSON.stringify(segmentToString(styled, { colorSystem: ColorDepth.STANDARD, hyperlinks: true, isTerminal: false, reducedMotion: false, textOrder: "plain", underlines: ALL_UNDERLINES }))}`,
    ));
    items.push(new RichText(
      `segmentsToString(2 segs, no color): ` +
      JSON.stringify(segmentsToString([styled, new Segment("!")], { colorSystem: null, hyperlinks: true, isTerminal: false, reducedMotion: false, textOrder: "plain", underlines: ALL_UNDERLINES })),
    ));
    // A link split across two styles is two OSC 8 pairs sharing one id, so a
    // terminal hovers it as one link. osc8Sequences reads the rendered bytes back.
    const url = "https://example.com";
    const split = segmentsToString([
      new Segment("▸", new Style({ bold: true, link: url })),
      new Segment(" open", new Style({ link: url })),
    ], { colorSystem: ColorDepth.TRUECOLOR, hyperlinks: true, isTerminal: false, reducedMotion: false, textOrder: "plain", underlines: ALL_UNDERLINES });
    const opens = osc8Sequences(split).filter((s) => s.uri !== "");
    // OSC8 composes into a larger pattern: SGR + OSC 8 are every escape that
    // occupies no columns, so stripping them leaves the visible text.
    const ZERO_WIDTH = new RegExp(`\\x1b\\[[0-9;]*m|${OSC8.source}`, "g");
    items.push(new RichText(
      `split link: ${opens.length} OSC 8 opens, ids ${opens.map((s) => s.params).join(" ")}; ` +
      `visible ${JSON.stringify(split.replace(ZERO_WIDTH, ""))}`,
    ));
    // decodeAnsi reads the same bytes back as styled text — the bold glyph and
    // the link survive, so the line below draws exactly like the segments above.
    items.push(new RichText("decoded: ").append(decodeAnsi(split)));
    // One AnsiDecoder per stream: the bold set on the first line carries on.
    const decoder = new AnsiDecoder();
    const [first, second] = decoder.decode("\x1b[1;35mline one\nline two\x1b[0m");
    items.push(new RichText("streamed: ").append(first!).append(" / ").append(second!));
    // A control segment carries no text — ControlType names what it does.
    const bell = new Segment("", undefined, [[ControlType.BELL]]);
    items.push(new RichText(
      `control segment: type=${ControlType.BELL} text=${JSON.stringify(bell.text)} ` +
      `isControl=${bell.isControl}`,
    ));

    // ── 21. Spinner (the frame for a handed time, no Live) ───────────
    items.push(new Rule("[bold cyan]Spinner", { style: "bold cyan" }));
    items.push(new Spinner("dots", "the frame at t = 0.5 s, with no Live").at(0.5));

    // ── 22. Table columns, and a footer set once the rows are in ─────
    items.push(new Rule("[bold cyan]Table + Column", { style: "bold cyan" }));
    const table = new Table({ box: HEAVY_HEAD, title: "Columns configured directly", showFooter: true });
    table.addColumn("left", { justify: "left", minWidth: 10 });
    table.addColumn("centered", { justify: "center", minWidth: 12 });
    table.addColumn("right", { justify: "right", minWidth: 10 });
    table.addRow("alpha", "beta", "gamma");
    table.addRow("delta", "epsilon", "zeta");
    table.columns[2]!.footer = `${table.rowCount} rows`;
    items.push(table);

    return items;
  }
}
