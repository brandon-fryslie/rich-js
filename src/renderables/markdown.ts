/**
 * Markdown — renders Markdown content to the terminal.
 *
 * `markdown-parse.ts` reads the source, once, when a `Markdown` is made; this
 * module draws what it read. A blockquote and a list item are drawn beside a
 * gutter — the quote's bar, the item's marker then its hang — and a table as
 * Rich draws one. Where CommonMark leaves the drawing open, Rich's is
 * followed: HTML, a block of it or a tag inline, is drawn as Rich draws it,
 * not at all.
 */

import { withoutExplicit } from "../core/bidi.js";
import { cellCount, cellLen } from "../core/cells.js";
import { Segment } from "../core/segment.js";
import { Style } from "../core/style.js";
import { RichText, resolveStyle, RichTextBuilder } from "../core/text.js";
import { Rule } from "./rule.js";
import { Padding } from "./padding.js";
import { pyRstrip } from "./python-space.js";
import { Syntax } from "./syntax.js";
import { Table } from "./table.js";
import { parseMarkdown, type CellAlign, type HeadingLevel, type Inline, type MdToken } from "./markdown-parse.js";
import { SIMPLE } from "../core/box.js";
import type {
  Justify,
  Renderable,
  Measurable,
  RenderOptions,
} from "../core/protocol.js";
import { drawable, getStyle, groundedStyle, render, stackedHeight, withCellWidth } from "../core/protocol.js";

export interface MarkdownOptions {
  /** The style of `inline code`: a theme name or a style definition. Default `markdown.code`. */
  inlineCodeStyle?: string | Style;
  /**
   * Whether a link's text is the link. `false` writes the URL after the text
   * in parentheses, for a reader who cannot click it. Default `true`.
   */
  hyperlinks?: boolean;
  /** How body text — paragraphs, list items, quotes — is placed in its width. Default `"start"`; headings keep their own. */
  justify?: Justify;
}

/** What the options say about inline text, which every block's text is drawn with. */
interface InlineSettings {
  readonly inlineCodeStyle: string | Style;
  readonly hyperlinks: boolean;
}

/** What the options say about every block: its inline text, and where body text sits. */
interface BlockSettings extends InlineSettings {
  readonly justify: Justify;
}

/** An inline holding inlines of its own. */
type Container = Extract<Inline, { readonly children: readonly Inline[] }>;

/** A step of `walk`: an inline holding none, or the end of the container whose frame that was. */
type WalkStep<Frame> =
  | { readonly kind: "leaf"; readonly inline: Exclude<Inline, Container> }
  | { readonly kind: "leave"; readonly frame: Frame };

/**
 * Every inline in `inlines` holding none, in document order, and each
 * container's `leave` after its last, carrying the frame `open` made for it
 * as `walk` reached it. A loop over a stack, not recursion: emphasis nests as
 * deep as its source does, and Rich, walking markdown-it's flat token stream,
 * draws ten thousand levels of it.
 */
function* walk<Frame>(inlines: readonly Inline[], open: (container: Container) => Frame): Iterable<WalkStep<Frame>> {
  // The containers open here, innermost last; `outside` is the level outside them all.
  const outside = { inlines, next: 0 };
  const stack: { readonly inlines: readonly Inline[]; next: number; readonly frame: Frame }[] = [];
  for (;;) {
    const top = stack[stack.length - 1] ?? outside;
    const inline = top.inlines[top.next++];
    if (inline === undefined) {
      const left = stack.pop();
      if (left === undefined) return;
      yield { kind: "leave", frame: left.frame };
      continue;
    }
    if ("children" in inline) stack.push({ inlines: inline.children, next: 0, frame: open(inline) });
    else yield { kind: "leaf", inline };
  }
}

/** The styles Rich enters for a link with hyperlinks on, outermost first. */
function linkStyles(url: string): (string | Style)[] {
  return [new Style({ link: url }), "markdown.link_url"];
}

/**
 * Rich's one inline HTML tag that draws: `<kbd>` exactly as written pushes
 * `entry()` onto `stack`, and `</kbd>` pops the top of it — whatever is
 * there, as Rich's style stack pops, so a close that crosses an emphasis
 * ends that emphasis's style and the emphasis ends the key's. Every other tag
 * draws nothing. `stack` is one block's, or one table cell's: a key left open
 * ends with it, and a close with no key open in it pops nothing. Rich's one
 * stack spans the document, so there a key left open styles every block after
 * it, a block's own close pops the key's entry and leaves the block's style
 * behind for the rest, and a stray close pops whatever is left or, with
 * nothing left, raises. An HTML parser closes an inline element where its
 * block ends, and that is the reading kept here.
 */
function kbdTags<T>(stack: T[], entry: () => T): (tag: string) => void {
  let open = 0;
  return (tag) => {
    if (tag === "<kbd>") {
      open++;
      stack.push(entry());
    } else if (tag === "</kbd>" && open > 0) {
      open--;
      stack.pop();
    }
  };
}

const KBD_STYLE = "markdown.kbd";

/** The style a quote draws its bar in and lays under everything it holds. */
const QUOTE_STYLE = "markdown.block_quote";

function headingStyle(options: RenderOptions, level: HeadingLevel): Style {
  return getStyle(options, `markdown.h${level}`);
}

/**
 * `inlines` appended to `result` as Rich draws each: emphasis, code and
 * `<kbd>` in their styles, other inline HTML as nothing, an image as nothing
 * where it sits — `drawImage` draws it, ahead of the block — and text as it is. A link's text
 * is the link; or, without hyperlinks, nothing is, and its text is written
 * plain with the URL after it, for a reader who cannot click it.
 */
function appendInline(result: RichTextBuilder, inlines: readonly Inline[], settings: InlineSettings, options: RenderOptions): void {
  // Rich's style stack: each open construct's style laid over the styles it
  // sits in, so every piece of text takes one span, the style on top, and a
  // nest ten thousand deep costs one combination a level.
  const stack = [Style.null()];
  // Inside a link drawn without hyperlinks, whose text is styled whole as it closes, nothing is styled.
  let plain = false;
  // The style on top with `styles` laid over it.
  const over = (styles: readonly (string | Style)[]): Style =>
    styles.reduce<Style>((under, style) => under.add(resolveStyle(options, style)), stack[stack.length - 1]!);
  const kbd = kbdTags(stack, () => over([KBD_STYLE]));
  // The text from `start` to the end in the style on top, with `styles` over it.
  const paint = (start: number, styles: readonly (string | Style)[] = []): void => {
    if (!plain) result.stylize(over(styles), start);
  };
  const write = (text: string, styles?: readonly (string | Style)[]): void => {
    const start = result.length;
    // Each inline node is its own content, so what it holds open ends with it.
    result.append(new RichText(text));
    paint(start, styles);
  };
  const enter = (styles: readonly (string | Style)[]): (() => void) => {
    stack.push(over(styles));
    return () => stack.pop();
  };
  // A link to `url` opened here: its text is the link, or without hyperlinks
  // is written plain, in `markdown.link`, with the URL after it when it closes.
  const openLink = (url: string): (() => void) => {
    if (settings.hyperlinks) return enter(linkStyles(url));
    const [start, outer] = [result.length, plain];
    plain = true;
    return () => {
      plain = outer;
      paint(start, ["markdown.link"]);
      write(" (");
      write(url, ["markdown.link_url"]);
      write(")");
    };
  };
  // Each construct's frame is what closing it does.
  const open = (container: Container): (() => void) => {
    switch (container.kind) {
      case "emphasis":
        return enter([`markdown.${container.tag}`]);
      case "link":
        return openLink(container.url);
    }
  };
  for (const step of walk(inlines, open)) {
    if (step.kind === "leave") {
      step.frame();
      continue;
    }
    const inline = step.inline;
    switch (inline.kind) {
      case "text":
        write(inline.text);
        break;
      // Rich writes a soft break as a space and a hard one as a newline.
      case "softbreak":
        write(" ");
        break;
      case "hardbreak":
        write("\n");
        break;
      case "code":
        write(withoutExplicit(inline.code), [groundedStyle(options, resolveStyle(options, settings.inlineCodeStyle))]);
        break;
      case "html":
        kbd(inline.content);
        break;
      case "image":
        break;
      case "autolink": {
        const close = openLink(inline.url);
        write(inline.text);
        close();
        break;
      }
    }
  }
}

/** The styles of every construct something sits in, outermost first. */
type Enclosing = readonly (string | Style)[];

/** An image, with the styles of every construct it sits in. */
interface Image {
  readonly alt: string;
  readonly src: string;
  readonly styles: Enclosing;
}

/**
 * What Rich's render loop meets, in its order: an image, drawn the moment it
 * is met; a block at the top of the document, drawn as it exits; and each
 * element exiting, with its `new_line` — whether Rich puts a blank row ahead
 * of whatever it draws next. That flag is the only source of blank rows
 * between blocks: Rich reads no blank line of the source.
 */
type Step = Readonly<
  | { kind: "image"; image: Image }
  | { kind: "block"; token: MdToken }
  | { kind: "exit"; newLine: boolean }
>;

const EXIT: Step = { kind: "exit", newLine: true };

/**
 * The steps in a block's text. An image is an element, Rich's `ImageItem`,
 * which sets no `new_line`. Text with no inlines is one too: markdown-it
 * leaves an empty inline token unflattened, and Rich exits it as an element
 * it draws nothing for.
 */
function* inlineSteps(inlines: readonly Inline[], within: Enclosing, settings: InlineSettings): Iterable<Step> {
  if (inlines.length === 0) yield EXIT;
  // Rich's style stack: what each open construct entered, innermost last, one entry each as Rich pushes one.
  const stack: Enclosing[] = [within];
  const kbd = kbdTags(stack, () => [KBD_STYLE]);
  // Each construct's frame is how many entries it pushed.
  const open = (container: Container): number => {
    switch (container.kind) {
      case "emphasis":
        stack.push([`markdown.${container.tag}`]);
        return 1;
      case "link": {
        // Without hyperlinks Rich enters no style for a link.
        const entered = settings.hyperlinks ? [linkStyles(container.url)] : [];
        stack.push(...entered);
        return entered.length;
      }
    }
  };
  for (const step of walk(inlines, open)) {
    if (step.kind === "leave") stack.length -= step.frame;
    else if (step.inline.kind === "html") kbd(step.inline.content);
    else if (step.inline.kind === "image") {
      yield { kind: "image", image: { alt: step.inline.alt, src: step.inline.src, styles: stack.flat() } };
      yield { kind: "exit", newLine: false };
    }
  }
}

/**
 * The step Rich takes exiting `token`'s element: every element sets
 * `new_line` but a rule, which draws its own blank row after it.
 */
function exitStep(token: MdToken): Step {
  return { kind: "exit", newLine: token.type !== "hr" };
}

/**
 * The steps inside `token`, up to and not including its own exit: Rich
 * checks `new_line` ahead of drawing a block before it exits it. A table's
 * cells are elements of their own, the header's first.
 */
function* stepsInside(token: MdToken, within: Enclosing, options: RenderOptions, settings: InlineSettings): Iterable<Step> {
  const children = function* (blocks: readonly MdToken[], inner: Enclosing): Iterable<Step> {
    for (const child of blocks) {
      yield* stepsInside(child, inner, options, settings);
      yield exitStep(child);
    }
  };
  switch (token.type) {
    case "paragraph":
      yield* inlineSteps(token.text, within, settings);
      break;
    case "heading":
      yield* inlineSteps(token.text, [...within, headingStyle(options, token.level)], settings);
      break;
    case "list":
      for (const item of token.items) {
        yield* children(item, within);
        yield EXIT;
      }
      break;
    case "blockquote":
      yield* children(token.children, [...within, QUOTE_STYLE]);
      break;
    case "table":
      for (const cell of [...token.columns.map(({ header }) => header), ...token.rows.flat()]) {
        yield* inlineSteps(cell, within, settings);
        yield EXIT;
      }
      break;
    case "code_block":
    case "html_block":
    case "hr":
      break;
  }
}

/**
 * The steps of the whole document. Rich draws a block at the top of it as it
 * exits, so a block is drawn where its exit is.
 */
function* documentSteps(tokens: readonly MdToken[], options: RenderOptions, settings: InlineSettings): Iterable<Step> {
  for (const token of tokens) {
    yield* stepsInside(token, [], options, settings);
    yield { kind: "block", token };
    yield exitStep(token);
  }
}

/**
 * An image drawn as Rich's `ImageItem` draws one: a picture glyph, then the
 * alt text in the styles it sits in — or, with none, the image's file name,
 * unstyled — linked to the link those styles carry or else to the image, then a
 * space, at the full width, ending no row — so whatever is drawn next carries
 * on after it.
 */
function drawImage(image: Image, options: RenderOptions, settings: InlineSettings): Iterable<Segment> {
  // Rich reads the link off its style stack, so a link a crossed `</kbd>` left open still holds.
  const style = image.styles.reduce<Style>((under, over) => under.add(resolveStyle(options, over)), Style.null());
  let title = image.alt ? new RichText(image.alt).stylize(style) : new RichText(image.src.replace(/\/+$/, "").split("/").pop() ?? "");
  if (settings.hyperlinks) title = title.stylize(new Style({ link: style.link || image.src || undefined }));
  return render(new RichText("", { end: "" }).append(drawable(options, "🌆 ", "")).append(title).append(" "), options);
}

/**
 * What `content` renders in what is left of the width beside a gutter, each of
 * its rows ended. The first row's gutter is `first` and every later row's is
 * `rest`, so a list item's text hangs clear of its bullet and a quote's bar
 * runs its full height. A block with no gutter passes two empty segments:
 * every block is laid out the same way. A gutter that leaves its content no
 * column draws nothing beside it, since that content draws no rows.
 */
function* guttered(content: Renderable, options: RenderOptions, first: Segment, rest: Segment): Iterable<Segment> {
  const rows = Segment.splitLines(render(content, { ...options, maxWidth: options.maxWidth - cellLen(first.text) }));
  for (const [row, line] of rows.entries()) {
    yield row === 0 ? first : rest;
    yield* line;
    yield Segment.line();
  }
}

/**
 * `text` as inline Markdown, placed by `justify` in `style`, wrapped, with
 * every row ended. `style` is a span under the inline spans, as Rich's
 * element style is, not the text's base: placement pads in the base style,
 * and a heading's padding is not underlined.
 */
function inline(
  text: readonly Inline[],
  settings: InlineSettings,
  justify: Justify,
  style?: Style,
): Renderable {
  return {
    *render(options) {
      const body = new RichTextBuilder("", { end: "", style });
      appendInline(body, text, settings, options);
      // `append` lays the body's base style down as the first span.
      yield* render(new RichText("", { end: "", justify }).append(body.finish()), options);
      yield Segment.line();
    },
  };
}

const NO_GUTTER = new Segment("");

/**
 * `tokens` drawn as Rich's `render_lines` draws a quote's or an item's
 * content: in `style`, every row padded to the width in it and ended.
 */
function* renderLines(tokens: readonly MdToken[], options: RenderOptions, settings: BlockSettings, style: Style): Iterable<Segment> {
  for (const line of Segment.splitLines(Segment.applyStyle(renderTokens(tokens, options, settings), style))) {
    yield* Segment.adjustLineLength(line, options.maxWidth, style);
    yield Segment.line();
  }
}

/**
 * Each block in `tokens`, every row it draws ended, body text placed by
 * `settings.justify`. A heading keeps its own placement whatever `settings`
 * or `options` say — Rich's `Heading.LEVEL_ALIGN`: an h1 centred, every other
 * level left, each row padded to the width — and its style stops where its
 * text does.
 */
function* renderTokens(tokens: readonly MdToken[], options: RenderOptions, settings: BlockSettings): Iterable<Segment> {
  for (const token of tokens) yield* renderBlock(token, options, settings);
}

function* renderBlock(token: MdToken, options: RenderOptions, settings: BlockSettings): Iterable<Segment> {
  switch (token.type) {
    case "heading": {
      const draw = inline(token.text, settings, token.level === 1 ? "center" : "left", headingStyle(options, token.level));
      yield* guttered(draw, options, NO_GUTTER, NO_GUTTER);
      break;
    }

    case "paragraph": {
      yield* guttered(inline(token.text, settings, settings.justify), options, NO_GUTTER, NO_GUTTER);
      break;
    }

    case "code_block": {
      // Rich's CodeBlock: the code, its trailing whitespace dropped, handed to
      // `Syntax` word-wrapped inside a padding of one cell all round — every
      // cell of the block, padding and all, in the code's style.
      const style = groundedStyle(options, getStyle(options, "markdown.code"));
      const syntax = new Syntax(pyRstrip(token.code), "text", { wordWrap: true });
      yield* render(new Padding(syntax, 1, { style }), options);
      break;
    }

    case "hr": {
      // Rich's HorizontalRule: the rule, drawn in `-` rather than Rule's own
      // glyph, then a blank row of its own.
      const rule = new Rule(undefined, { characters: "-", style: "markdown.hr" });
      yield* render(rule, options);
      yield Segment.line();
      break;
    }

    case "list": {
      // Rich's ListItem: a bullet, or the number without its `.` or `)`,
      // right-aligned in a column sized for the number one past the last
      // item's — Rich's `last_number` — and the hang under it in the marker's
      // style.
      const { start } = token;
      const markerStyle = getStyle(options, start === undefined ? "markdown.item.bullet" : "markdown.item.number");
      const width = start === undefined ? 3 : String(start + token.items.length).length + 2;
      const hang = new Segment(" ".repeat(width), markerStyle);
      for (const [n, item] of token.items.entries()) {
        const marker = start === undefined ? drawable(options, " • ", " * ") : `${String(start + n).padStart(width - 1)} `;
        const body = { render: (inner: RenderOptions) => renderLines(item, inner, settings, getStyle(options, "markdown.item")) };
        yield* guttered(body, options, new Segment(marker, markerStyle), hang);
      }
      break;
    }

    case "blockquote": {
      // Rich's BlockQuote: the bar and everything the quote holds in the one
      // style, the content laid out four cells short of the width beside a
      // bar of two, so every row of a quote ends two cells short.
      const style = getStyle(options, QUOTE_STYLE);
      const bar = new Segment(drawable(options, "▌ ", "| "), style);
      const body = { render: (inner: RenderOptions) => renderLines(token.children, inner, settings, style) };
      yield* guttered(body, { ...options, maxWidth: cellCount(options.maxWidth - 2) }, bar, bar);
      break;
    }

    case "table": {
      // Rich's TableElement: each cell inline Markdown placed by its
      // column's alignment, the header's in `markdown.table.header` on top.
      const cell = (text: readonly Inline[], justify: CellAlign): RichText => {
        const content = new RichTextBuilder("", { justify });
        appendInline(content, text, settings, options);
        return content.finish();
      };
      const table = new Table({ box: SIMPLE, padEdge: false, style: "markdown.table.border", showEdge: true, collapsePadding: true });
      for (const { header, align } of token.columns) table.addColumn(cell(header, align).stylize("markdown.table.header"));
      for (const row of token.rows) table.addRow(...row.map((text, n) => cell(text, token.columns[n]!.align)));
      yield* render(table, options);
      break;
    }

    case "html_block":
      // Rich draws nothing for it.
      break;
  }
}

export class Markdown implements Renderable, Measurable {
  readonly markdown: string;
  readonly inlineCodeStyle: string | Style;
  readonly hyperlinks: boolean;
  readonly justify: Justify;
  // Read once, as Rich's Markdown parses its markup when it is made: nothing a
  // render is asked for changes how the source reads, and a Live redraws it
  // every frame.
  private readonly parsed: readonly MdToken[];

  constructor(markdown: string, options?: MarkdownOptions) {
    this.markdown = markdown;
    this.parsed = parseMarkdown(markdown);
    this.inlineCodeStyle = options?.inlineCodeStyle ?? "markdown.code";
    this.hyperlinks = options?.hyperlinks !== false;
    this.justify = options?.justify ?? "start";
  }

  *render(rawOptions: RenderOptions): Iterable<Segment> {
    // The width parsed once, for every block below, each one of a stack.
    const options = { ...withCellWidth(rawOptions), height: stackedHeight(rawOptions.height) };
    // Rich's `new_line`: set by each element as it exits, read before anything is drawn.
    let newLine = false;
    for (const step of documentSteps(this.parsed, options, this)) {
      if (step.kind === "exit") {
        newLine = step.newLine;
        continue;
      }
      if (newLine) yield Segment.line();
      yield* step.kind === "image" ? drawImage(step.image, options, this) : renderBlock(step.token, options, this);
    }
  }

  measure(options: RenderOptions): { minimum: number; maximum: number } {
    // Rich's Markdown has no `__rich_measure__`, so Rich measures it as nothing up to the width.
    return { minimum: 0, maximum: options.maxWidth };
  }
}
