/**
 * The claude-sessions demo in its card on the demo page: the sidebar lists the
 * staged projects, a real session opens in the viewer, and `q` ends it.
 */
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { card, cardRows } from "./card-screen.js";

const screen = async (page: Page) => (await cardRows(page)).join("\n");
const LOADED = { timeout: 20_000 };

const press = async (page: Page, key: string) => {
  await card(page).locator(".xterm-helper-textarea").focus();
  await page.keyboard.press(key);
};

test.beforeEach(async ({ page }) => {
  await page.goto("demos/claude-sessions.html");
  await expect.poll(() => screen(page), LOADED).toContain("home-demo-code-rich-js");
});

test("a staged session opens in the viewer", async ({ page }) => {
  await press(page, "Tab"); // switch from the open sample to the projects
  await press(page, "Enter"); // into the project
  await press(page, "Enter"); // open its session
  await expect.poll(() => screen(page), LOADED).toMatch(/Loaded \d+ blocks/);
  expect(await screen(page)).toContain("🧑 user");
});

test("jump to a failed tool, replay later events and take a handoff", async ({ page }) => {
  const button = (name: string) => card(page).getByRole("button", { name, exact: true }).click();
  await button("Next failure");
  await expect.poll(() => screen(page)).toContain("FAILED  Bash");
  const step = async () => Number((await screen(page)).match(/(\d+)\/66/)?.[1]);
  const failure = await step();
  await button("Speed");
  await expect.poll(() => step()).toBeGreaterThan(failure);
  await button("Replay / pause");
  await expect.poll(() => screen(page)).toContain("STEP");
  await button("Handoff");
  await expect.poll(() => screen(page)).toContain("Failures and the next recorded tool call");
  expect(await screen(page)).toContain("lines 47");
  await expect(card(page).getByLabel("Exported text")).toHaveValue(/Bash   FAILED[\s\S]*Last three tool calls/);
});

test("q ends the program", async ({ page }) => {
  await press(page, "q");
  await expect.poll(() => screen(page), LOADED).toContain("claude-sessions has quit.");
});

// Its link carries every staged session, the largest program a link carries
// (MAX_PROGRAM_BYTES, playground-hash.ts): the playground opens and runs it.
test("Share program carries even the largest demo", async ({ page }) => {
  await page.getByRole("button", { name: "Try in playground" }).click(LOADED);
  const link = page.getByRole("link", { name: "Share program" });
  expect((await link.getAttribute("href"))!.length, "the link carries the program").toBeGreaterThan(100_000);
  await link.click();
  await expect(page).toHaveURL(/\/playground#program\..+/);
  await expect.poll(() => screen(page), LOADED).toContain("home-demo-code-rich-js");
});
