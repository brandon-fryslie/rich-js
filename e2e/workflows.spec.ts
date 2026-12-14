import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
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
  const received = async () => Number((await output()).match(/(\d+) received/)?.[1]);
  const count = await received();
  await expect.poll(received).toBeGreaterThan(count);
  await card(page).getByRole("button", { name: "Peak", exact: true }).click();
  await expect.poll(output).toContain("PAUSED");
  await expect.poll(output).toContain("previous");
  const frozen = await received();
  await card(page).getByRole("button", { name: "Report" }).click();
  await expect(card(page).getByLabel("Exported text")).toHaveValue(/SAMPLE LIVE · Lines[\s\S]*#391 +\/checkout/);
  await card(page).getByRole("button", { name: "Toggle 5xx" }).click();
  await expect.poll(output).toContain("Server errors");
  expect(await output()).toContain("line 391  503  952 ms");
  await card(page).getByRole("button", { name: "↓ Next" }).click();
  await expect.poll(output).toContain("No 5xx responses");
  expect(await received()).toBe(frozen);
  await card(page).getByRole("button", { name: "Pause / resume" }).click();
  await expect.poll(received).toBeGreaterThan(frozen);
  await expect.poll(output).toContain("SAMPLE LIVE");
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

test("tune contrast in the displayed palette and take away both configuration formats", async ({ page }) => {
  await page.goto("demos/theme-studio.html");
  const output = async () => (await cardRows(page)).join("\n");
  const click = (name: string) => card(page).getByRole("button", { name, exact: true }).click();
  await expect.poll(output, { timeout: 20_000 }).toContain("Below 4.5:1");
  await click("Fix contrast");
  await expect.poll(output).toContain("All seven labels meet");
  await click("Fix contrast");
  await expect.poll(output).toContain("already meet");
  await click("Compare");
  await expect.poll(output).toContain("Below 4.5:1");
  await click("Depth");
  await expect.poll(output).toContain("256 colors");
  await click("Export");
  await expect.poll(output).toContain("export default buildPalette");
  const exported = card(page).getByLabel("Exported text");
  await expect(exported).toHaveValue(/export default buildPalette/);
  const download = page.waitForEvent("download");
  await card(page).getByRole("button", { name: "Save text" }).click();
  expect(readFileSync(await (await download).path(), "utf8")).toBe(await exported.inputValue());
  await click("Export");
  await expect.poll(output).toContain("color7 #");
  await expect(exported).toHaveValue(/background #[a-f0-9]+[\s\S]+color7 #/);
});

test("compare a blocked notification with the direct and tmux byte sequences", async ({ page }) => {
  await page.goto("demos/terminal-debugger.html");
  const output = async () => (await cardRows(page)).join("\n");
  const click = (name: string) => card(page).getByRole("button", { name, exact: true }).click();
  await expect.poll(output, { timeout: 20_000 }).toContain("tmux passthrough is unknown");
  await click("Next path");
  await expect.poll(output).toContain("Build failed");
  await click("Next path");
  await expect.poll(output).toContain("No control sequence emitted");
  await click("Next path");
  await expect.poll(output).toContain("tmux wrapping");
  await click("Hex");
  await expect.poll(output).toContain("1b 50 74 6d 75 78");
  await click("Report");
  await expect(card(page).getByLabel("Exported text")).toHaveValue(/SAMPLE · after probe[\s\S]*tmux identified[\s\S]*tmux on[\s\S]*title:/);
});

test("the Node inspector acknowledges a batch while its producer still holds the pipe open", async () => {
  const child = spawn(process.execPath, ["dist-demo/examples/request-inspector/node.js", "--follow", "-"]);
  const result = once(child, "close");
  const timeout = AbortSignal.timeout(10_000);
  let text = "";
  child.stdout.setEncoding("utf8").on("data", (s: string) => { text += s; });
  try {
    child.stdin.write('{"route":"/first","status":200,"ms":39}\n{"ro');
    // [LAW:verifiable-goals] EOF cannot be the event that unlocks the first report.
    await once(child.stdout, "data", { signal: timeout });
    expect(text).toContain("1 received");
    child.stdin.end('ute":"/second","status":503,"ms":707}');
    expect((await result)[0]).toBe(0);
    expect(text).toContain("2 received");
    expect(text).toContain("/second");
  } finally {
    child.kill();
  }
});
