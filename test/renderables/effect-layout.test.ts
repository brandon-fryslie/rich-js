import { describe, expect, it, vi } from "vitest";
import { Animation, ColorDepth, Effected, FlexStrip, FrameSequence, GlyphEffected, RichText, SEPARATOR_STYLES, Segment, Strip, Style, Theme, CATPPUCCIN_MOCHA, DEFAULT_TERMINAL_THEME } from "../../src/index.js";
import { afterPass, render, type Renderable, type RenderOptions } from "../../src/core/protocol.js";
import type { Effect } from "../../src/renderables/effect.js";
import type { GlyphEffect } from "../../src/renderables/glyph-effect.js";

const color: Effect = () => Animation.constant((look) => look);
const glyph: GlyphEffect = () => Animation.constant((cell) => cell.glyph);
const colored = (child: Renderable) => new Effected(child, color, { key: "bar" });
const glyphed = (child: Renderable) => new GlyphEffected(child, glyph, { key: "letters" });
const host = {};
const draw = (view: Renderable, time: number, options: Partial<RenderOptions> = {}) =>
  [...render(view, { maxWidth: 50, frame: { host, time }, ...options })].map((segment) => segment.text).join("");

describe("layout retained while only the effect moves", () => {
  it.each([colored, glyphed, (child: Renderable) => colored(glyphed(child))])("renders the same strip once across wrappers and frames", (wrap) => {
    const strip = new FlexStrip([new RichText("abc")], { separator: SEPARATOR_STYLES.powerline });
    const child = vi.spyOn(strip, "render");
    for (let i = 0; i < 60; i++) expect(draw(wrap(strip), i / 30)).toContain("abc");
    expect(child).toHaveBeenCalledTimes(1);
  });

  it("invalidates on each layout option and host change", () => {
    const child = new RichText("abc");
    const view = colored(child);
    const count = vi.spyOn(child, "render");
    const opts: RenderOptions = { maxWidth: 50 };
    const changes: Partial<RenderOptions>[] = [{ maxWidth: 10 }, { theme: new Theme() }, { colorSystem: ColorDepth.STANDARD }, { asciiOnly: true }, { terminal: CATPPUCCIN_MOCHA }, { terminal: DEFAULT_TERMINAL_THEME }];
    draw(view, 0, opts);
    for (const [i, change] of changes.entries()) {
      Object.assign(opts, change);
      draw(view, i + 1, opts);
      draw(view, i + 2, opts);
      expect(count).toHaveBeenCalledTimes(i + 2);
    }
    draw(view, 2, { ...opts, frame: { host: {}, time: 2 } });
    expect(count).toHaveBeenCalledTimes(changes.length + 2);
  });

  it("reads appended text, new spans and replaced items in an unbounded strip", () => {
    let text = new RichText("a");
    const items = [text];
    const strip = new Strip(items, SEPARATOR_STYLES.powerline);
    const count = vi.spyOn(strip, "render");
    draw(colored(strip), 0);
    items[0] = text = text.append("b");
    expect(draw(colored(strip), 1)).toContain("ab");
    items[0] = text.stylize("bold");
    draw(colored(strip), 2);
    items[0] = new RichText("other");
    expect(draw(colored(strip), 3)).toContain("other");
    expect(count).toHaveBeenCalledTimes(4);
    expect(draw(colored(new RichText("new child")), 3)).toContain("new child");
  });

  it("expires in either direction at the child's own frame boundary", () => {
    const frames = new FrameSequence([{ seconds: 1, text: new RichText("a") }, { seconds: 1, text: new RichText("b") }]);
    const count = vi.spyOn(frames, "render");
    const view = colored(frames);
    expect([0, 0.8, 1, 1.9, 0.9].map((t) => draw(view, t))).toEqual(["a", "a", "b", "b", "a"]);
    expect(count).toHaveBeenCalledTimes(3);
  });

  it("reports to the current observers and honors validity from an empty layout", () => {
    const child: Renderable = { layoutSnapshot: () => () => true, render: vi.fn((options: RenderOptions) => {
      options.onValidity?.({ validFrom: 0, validUntil: 2 });
      return options.frame!.time < 2 ? [] : [new Segment("visible", Style.null())];
    }) };
    const first = vi.fn(), second = vi.fn(), visible = vi.fn();
    const view = colored(child);
    draw(view, 0, { onValidity: first, onVisibility: vi.fn() });
    draw(view, 1, { onValidity: second, onVisibility: visible });
    expect(second).toHaveBeenCalledWith({ validFrom: 0, validUntil: 2 });
    expect(visible).toHaveBeenCalledWith(child, "visible");
    expect(child.render).toHaveBeenCalledTimes(1);
    expect(draw(view, 2, { onValidity: second, onVisibility: visible })).toBe("visible");
  });

  it("draws untracked mutable renderables and executes commits each frame", () => {
    let value = "before";
    const mutable = { render: () => [new Segment(value)] };
    expect(draw(colored(mutable), 0)).toBe("before");
    value = "after";
    expect(draw(colored(mutable), 1)).toBe("after");
    const commit = vi.fn();
    const live = { layoutSnapshot: () => () => true, render: () => { afterPass(commit); return []; } };
    for (let i = 0; i < 4; i++) draw(glyphed(live), i);
    expect(commit).toHaveBeenCalledTimes(4);
  });
});
