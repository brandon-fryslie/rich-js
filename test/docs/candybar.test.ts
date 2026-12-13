import { expect, it } from "vitest";
import { regions } from "../../docs/.vitepress/theme/candybar.js";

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
