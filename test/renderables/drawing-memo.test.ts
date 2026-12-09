import { describe, expect, it, vi } from "vitest";
import { ColorRgba, ColorSpec } from "../../src/core/color.js";
import type { Renderable } from "../../src/core/protocol.js";
import { Segment } from "../../src/core/segment.js";
import { Style } from "../../src/core/style.js";
import { DrawingMemo } from "../../src/renderables/drawing-memo.js";

const element = {} as Renderable;
const effect = {};
const bold = () => Style.parse("bold");

describe("DrawingMemo — the same finished drawing", () => {
  it("prepares once for fresh segments under equal styles", () => {
    const memo = new DrawingMemo<object>();
    const prepare = vi.fn(() => ({}));
    const first = memo.get(element, effect, [new Segment("ab", bold())], [], prepare);
    const second = memo.get(element, effect, [new Segment("ab", bold())], [], prepare);
    expect(second).toBe(first);
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it("prepares once when a box frame is drawn again under a new name, partitioning the segments as before", () => {
    const memo = new DrawingMemo<object>();
    const prepare = vi.fn(() => ({}));
    const framed = (frame: object) => [
      new Segment("╭─╮", bold().withBoxFrame(frame)),
      new Segment("ab", bold()),
      new Segment("╰─╯", bold().withBoxFrame(frame)),
    ];
    const first = memo.get(element, effect, framed({}), [], prepare);
    const second = memo.get(element, effect, framed({}), [], prepare);
    expect(second).toBe(first);
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it("prepares again when the segments regroup under other box frames", () => {
    const memo = new DrawingMemo<object>();
    const prepare = vi.fn(() => ({}));
    const [one, two] = [{}, {}];
    const drawn = (a: object, b: object, c: object) => [
      new Segment("╭─╮", bold().withBoxFrame(a)),
      new Segment("ab", bold().withBoxFrame(b)),
      new Segment("╰─╯", bold().withBoxFrame(c)),
    ];
    memo.get(element, effect, drawn(one, one, two), [], prepare);
    // The first two segments shared a frame; now the last two do.
    memo.get(element, effect, drawn(one, two, two), [], prepare);
    expect(prepare).toHaveBeenCalledTimes(2);
  });

  it("prepares again when a segment shared with the last drawing regroups beside fresh siblings", () => {
    const memo = new DrawingMemo<object>();
    const prepare = vi.fn(() => ({}));
    const [one, two] = [{}, {}];
    // One segment kept as it was, framed with the first segment before and
    // with the second now: the partition changed even though it did not move.
    const shared = new Segment("ab", bold().withBoxFrame(one));
    memo.get(element, effect, [new Segment("╭─╮", bold().withBoxFrame(one)), shared], [], prepare);
    memo.get(element, effect, [new Segment("╭─╮", bold().withBoxFrame(one)), new Segment("ab", bold().withBoxFrame(two))], [], prepare);
    // Repeat with the shared segment reused literally, bypassing nothing:
    const reuse = new DrawingMemo<object>();
    const prepareReuse = vi.fn(() => ({}));
    const kept = new Segment("ab", bold().withBoxFrame(one));
    reuse.get(element, effect, [kept, new Segment("╰─╯", bold().withBoxFrame(one))], [], prepareReuse);
    reuse.get(element, effect, [kept, new Segment("╰─╯", bold().withBoxFrame(two))], [], prepareReuse);
    expect(prepareReuse).toHaveBeenCalledTimes(2);
    expect(prepare).toHaveBeenCalledTimes(2);
  });

  it("prepares again when meta's keys differ, though every value on both sides is undefined", () => {
    const memo = new DrawingMemo<object>();
    const prepare = vi.fn(() => ({}));
    memo.get(element, effect, [new Segment("ab", Style.fromMeta({ owner: undefined }))], [], prepare);
    memo.get(element, effect, [new Segment("ab", Style.fromMeta({ holder: undefined }))], [], prepare);
    expect(prepare).toHaveBeenCalledTimes(2);
  });

  it("prepares again when two colours share a spelling but differ a hair in alpha", () => {
    const memo = new DrawingMemo<object>();
    const prepare = vi.fn(() => ({}));
    const translucent = (alpha: number) => new Style({ color: ColorSpec.fromRgba(new ColorRgba(255, 0, 0, alpha)) });
    memo.get(element, effect, [new Segment("ab", translucent(0.5))], [], prepare);
    memo.get(element, effect, [new Segment("ab", translucent(0.501))], [], prepare);
    expect(prepare).toHaveBeenCalledTimes(2);
  });

  it("prepares again when a segment gains or loses its box frame", () => {
    const memo = new DrawingMemo<object>();
    const prepare = vi.fn(() => ({}));
    memo.get(element, effect, [new Segment("ab", bold().withBoxFrame({}))], [], prepare);
    memo.get(element, effect, [new Segment("ab", bold())], [], prepare);
    expect(prepare).toHaveBeenCalledTimes(2);
  });

  it("prepares again when a style's colour or meta changes, though its text stands", () => {
    const memo = new DrawingMemo<object>();
    const prepare = vi.fn(() => ({}));
    memo.get(element, effect, [new Segment("ab", bold())], [], prepare);
    memo.get(element, effect, [new Segment("ab", Style.parse("red"))], [], prepare);
    memo.get(element, effect, [new Segment("ab", Style.fromMeta({ owner: "a" }))], [], prepare);
    memo.get(element, effect, [new Segment("ab", Style.fromMeta({ owner: "b" }))], [], prepare);
    expect(prepare).toHaveBeenCalledTimes(4);
  });

  it("prepares again when an input changes", () => {
    const memo = new DrawingMemo<object>();
    const prepare = vi.fn(() => ({}));
    memo.get(element, effect, [new Segment("ab", bold())], ["a"], prepare);
    memo.get(element, effect, [new Segment("ab", bold())], ["b"], prepare);
    expect(prepare).toHaveBeenCalledTimes(2);
  });
});
