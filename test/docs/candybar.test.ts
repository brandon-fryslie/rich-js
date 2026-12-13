import { expect, it, vi } from "vitest";
import { startSession, type Transport } from "../../docs/.vitepress/theme/candybar-session.js";
import { regions, type Session } from "../../docs/.vitepress/theme/candybar.js";

it("the hit regions measure terminal cells, including a wide glyph, and restart at the next row", () => {
  const sections = regions([
    [{ text: "", fg: "#648ee1", attrs: ["reverse"] }, { text: " 🍫 ", action: "menu" },
      { text: "", fg: "#648ee1", bg: "#8fb6ff" }, { text: "◔ " }, { text: "18,000" }],
    [{ text: " next " }],
  ]);
  expect(sections.map(g => [g.y, g.start, g.width, g.name])).toEqual([
    [0, 0, 1, "Powerline cap"],
    [0, 1, 4, "Interactive region"],
    [0, 5, 1, "Powerline separator"],
    [0, 6, 8, "Context window"],
    [1, 0, 6, "Styled segment"],
  ]);
  expect(sections[1]!.why).toContain("menu");
  expect(sections[3]!.text).toBe("◔ 18,000");
});

it("one run supplies both the terminal ink and the corresponding CSS, including reversed caps", () => {
  const [open, join] = regions([[
    { text: "", fg: "#648ee1", attrs: ["reverse"] },
    { text: "", fg: "#648ee1", bg: "#8fb6ff" },
  ]]);
  expect(open!.parts[0]!.css.backgroundColor).toBe("#648ee1");
  expect(join!.parts[0]!.css).toMatchObject({ color: "#648ee1", backgroundColor: "#8fb6ff" });
  expect(join!.parts[0]!.ansi).toContain("38;2;100;142;225");
  expect(join!.parts[0]!.ansi).toContain("48;2;143;182;255");
});

it("a selected join follows its segment as a line wraps, and the two usage windows remain distinct", () => {
  const five = { text: "◱ 83%" };
  const week = { text: "◑ 52%" };
  const arrow = { text: "", fg: "#123456", bg: "#abcdef" };
  const cap = { text: "", fg: "#123456" };
  const wide = regions([[{ text: "◴ 2m" }, arrow, five, arrow, week, cap]]);
  const narrow = regions([[{ text: "◴ 2m" }, cap], [five, cap], [week, cap]]);
  expect(wide[3]!.id).toBe(narrow[3]!.id);
  expect(wide[2]!.name).toBe("Five-hour usage");
  expect(wide[4]!.name).toBe("Weekly usage");
  expect(narrow[4]!.id).toBe(wide[4]!.id);
});

it("a seek and resize supersede an in-flight frame, and hidden sessions stop reading", async () => {
  vi.useFakeTimers();
  try {
    const steps = Array.from({ length: 10 }, (_, i) => ({ turn: 1, at: i / 10, caption: String(i) }));
    let index = 0;
    let notify = () => {};
    const scenario: Transport["scenario"] = {
      steps,
      subscribe(listener) {
        notify = () => listener({ index, playing: false });
        notify();
      },
      pause: () => notify(),
      seek(at) { index = Math.floor(at * 10); notify(); },
      play() { throw Error("unexpected play"); },
    };
    // [LAW:behavior-not-structure] Hold the old reply until a new request is pending.
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const frame = vi.fn<Transport["frame"]>(async () => {
      const text = String(index);
      await gate;
      return { rows: [{ runs: [{ text, link: "private", region: { name: "menu" } }] }], pending: [] };
    });
    const messages: Session[] = [];
    const command = startSession({ scenario, frame }, 96, true, message => messages.push(message));
    await vi.advanceTimersByTimeAsync(0);
    expect(frame).toHaveBeenCalledTimes(1);
    command({ kind: "seek", index: 2 });
    command({ kind: "width", width: 44 });
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(messages).toEqual([{
      kind: "frame", index: 2, playing: false, steps, columns: 44, rows: [[{ text: "2", action: "menu" }]],
    }]);
    command({ kind: "visible", visible: false });
    const reads = frame.mock.calls.length;
    await vi.advanceTimersByTimeAsync(2000);
    expect(frame).toHaveBeenCalledTimes(reads);
    frame.mockRejectedValueOnce(Error("offline"));
    command({ kind: "visible", visible: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(messages.at(-1)).toMatchObject({ kind: "error", reason: expect.stringContaining("offline") });
  } finally {
    vi.useRealTimers();
  }
});
