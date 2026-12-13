import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { card, cardRows } from "./card-screen.js";

test("a reader can find the inspector and isolate the failing lines without a keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("demos/");
  const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(await noOverflow()).toBe(true);
  await page.getByRole("searchbox", { name: "Search demos" }).fill("latency");
  const results = page.locator(".directory a");
  await expect(results).toHaveCount(1);
  await results.first().click();
  await expect(page).toHaveTitle(/Find a slow API route/);
  const output = async () => (await cardRows(page)).join("\n");
  await expect.poll(output, { timeout: 20_000 }).toContain("/checkout");
  await card(page).getByRole("button", { name: "Toggle 5xx" }).click();
  await expect.poll(output).toContain("Server errors");
  expect(await output()).toContain("line 391  503  952 ms");
  await card(page).getByRole("button", { name: "↓ Next" }).click();
  await expect.poll(output).toContain("No 5xx responses");
  expect(await noOverflow()).toBe(true);
});

test("an agent can read the browser and file entries without executing the site", async ({ request, baseURL }) => {
  const read = async (path: string) => {
    const response = await request.get(path);
    expect(response.ok(), path).toBe(true);
    return response.text();
  };
  const index = await read("llms.txt");
  const context = "code/request-inspector.txt";
  const absolute = (file: string) => new URL(file, baseURL).pathname;
  expect(index).toContain(absolute(context));
  const guide = await read(context);
  for (const file of ["main.ts", "node.ts", "report.ts"]) {
    const source = `examples/request-inspector/${file}`;
    const asset = `code/${source}.txt`;
    expect(guide).toContain(absolute(asset));
    expect(await read(asset)).toBe(readFileSync(source, "utf8"));
  }
  expect(await read("code/right-to-left.md.txt")).toContain(absolute("code/text.md.txt") + "#wrapped-rows");
  expect(await read("code/template-bindings.md.txt")).toContain(absolute("code/adjust.md.txt") + "#harmony-hues");
  expect(await read("code/agents.md.txt")).toContain("Check the installed version");
  expect(await read("code/requests.mjs")).toContain("@promptctl/rich-js");
});

test("Try in playground reaches the editor below a tall running program", async ({ page }) => {
  await page.goto("demos/themes-and-color-studio.html");
  const editor = card(page).locator(".cm-content");
  const trigger = card(page).getByRole("button", { name: "Try in playground" });
  await expect(trigger).toBeVisible({ timeout: 20_000 });
  await expect(editor).toHaveCount(0);
  await trigger.press("Enter");
  await expect(editor).toBeFocused({ timeout: 20_000 });
  await expect(editor).toBeInViewport();
});
