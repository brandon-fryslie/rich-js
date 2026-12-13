/// <reference lib="dom" />
import { expect, test } from "@playwright/test";
import type { Frame } from "../docs/.vitepress/theme/candybar.js";
import { pageErrors } from "./page-errors.js";

// [LAW:behavior-not-structure] Pin the worker boundary so CI doesn't need
// jsDelivr. Show each render path the same frame. Only the worker can advance
// the event, and a new worker always starts back at the first event.
test("the bar preserves its event and inspected region when switching renderers", async ({ page }) => {
  const errors = pageErrors(page);
  const sample: Frame = {
    kind: "frame", index: 0, playing: false, columns: 64,
    steps: [{ turn: 1, at: 0, caption: "Read files" }, { turn: 1, at: 0.5, caption: "Edit cache" }],
    rows: [[
      { text: " 🍫 ", fg: "#17182b", bg: "#8fb6ff" },
      { text: "", fg: "#8fb6ff", bg: "#ffb277" },
      { text: "◔ ", fg: "#17182b", bg: "#ffb277" },
      { text: "18,000", fg: "#17182b", bg: "#ffb277" },
    ]],
  };
  await page.route(/\/assets\/candybar-worker-[\w-]+\.js$/, route => route.fulfill({
    contentType: "text/javascript",
    body: `const frame = ${JSON.stringify(sample)};
      onmessage = ({ data }) => {
        if (data.kind === "width") frame.columns = data.width;
        if (data.kind === "seek") {
          frame.index = data.index;
          frame.rows[0][3].text = data.index ? "48,000" : "18,000";
        }
        postMessage(frame);
      };`,
  }));
  await page.goto("status-line.html");
  const bar = page.getByRole("region", { name: "cc-candybar session" });
  const terminal = bar.locator(".xterm-rows");
  await expect(terminal).toContainText("18,000");
  await bar.getByRole("button", { name: "Next event" }).click();
  await expect(terminal).toContainText("48,000");
  const line = (await terminal.innerText()).replaceAll("\u00a0", " ").trimEnd();
  const arrow = bar.getByRole("button", { name: /Inspect Powerline separator/ });
  await arrow.click();
  await expect(arrow).toHaveCSS("box-shadow", /rgb\(255, 255, 255\).*2px/);
  await bar.getByText("Inspect the encoding").click();
  await expect(bar.locator("samp").first()).toContainText("38;2;143;182;255");
  await bar.getByRole("button", { name: "Direct DOM" }).click();
  await expect(terminal).toHaveCount(0);
  const span = bar.locator(".dom-row span").filter({ hasText: "" });
  const style = await span.getAttribute("style");
  expect(style).toContain("width: 1ch");
  await expect(bar.locator("samp").last()).toContainText(`style="${style}"`);
  expect(await bar.locator(".dom-row").textContent()).toBe(line);
  await expect(bar.getByRole("combobox").locator("option:checked")).toContainText("Powerline separator");
  await expect(bar.getByText("Edit cache", { exact: false })).toBeVisible();
  await bar.getByRole("button", { name: "xterm.js" }).click();
  await expect(terminal).toContainText("48,000");
  await bar.getByRole("link", { name: /rich-js 0\.16\.0/ }).click();
  await expect(page.getByText("Both ends of a row got a shape.")).toBeInViewport();
  expect(errors).toEqual([]);
});
