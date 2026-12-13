/// <reference lib="dom" />
/**
 * The effects playground page (docs/effects-playground.md): a card for every
 * effect, each running its program, with a slider over each named number in
 * its code (docs/.vitepress/tunables.ts).
 *
 * [LAW:verifiable-goals] A slider is a view of a literal, so what is checked
 * is the literal: moving one changes the number in the editor, the program
 * runs that code (its heading says the frame rate it plays at), and reset
 * puts the code, the slider and the output back. The kit accepts edits
 * (examples/effects-playground/kit.ts), so an edit runs in place: the frame
 * its heading counts carries on rather than starting again from 0.
 */
import { test, expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { EFFECTS } from "../examples/effects-feel/vocabulary.js";
import { decodeProgram } from "../docs/.vitepress/playground-hash.js";
import { pageErrors } from "./page-errors.js";

// The editor and the library load with the card; its terminal brings xterm.js from its CDN.
const LOADED = { timeout: 20_000 };

/** The page, and every error it raised. */
async function openPage(page: Page): Promise<string[]> {
  const errors = pageErrors(page);
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.goto("effects-playground.html");
  return errors;
}

/** The card under the heading that names `effect`. */
const cardOf = (page: Page, effect: string): Locator => page.locator(`h2#${effect} + p + .rich-example-card`);

/** What a card's terminal shows, scrolled into view first: a live terminal off screen is stopped. */
const shown = async (card: Locator): Promise<string> => {
  await card.locator(".rich-live").scrollIntoViewIfNeeded();
  return (await card.locator(".rich-live .xterm-rows").allInnerTexts()).join("").replaceAll(" ", " ");
};

const slider = (card: Locator, name: string): Locator => card.getByRole("slider", { name, exact: true });

/**
 * The code of a card's entry as the card holds it, read off its playground
 * link, which carries every edit: the editor draws only the lines in view.
 */
const code = async (card: Locator): Promise<string> =>
  (await decodeProgram((await card.getByRole("link", { name: "Open in playground" }).getAttribute("href"))!.split("#")[1]!)).files[0].code;

test("the page lists every effect, each card running its own program with its own sliders", async ({ page }) => {
  const errors = await openPage(page);
  await expect(page.locator(".vp-doc h2")).toHaveText([...EFFECTS]);
  for (const effect of EFFECTS) {
    const card = cardOf(page, effect);
    await expect(card.getByRole("tab").first()).toHaveText(`${effect}.ts`);
    await expect.poll(() => shown(card), LOADED).toContain("curve time");
    await expect(slider(card, "CURVE.seconds")).toBeVisible();
    await expect(card.locator(".rich-example-failure")).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test("a slider changes the literal in the code, the output follows, and reset restores both", async ({ page }) => {
  const errors = await openPage(page);
  const card = cardOf(page, "pulse");
  await expect(slider(card, "FPS")).toHaveValue("30", LOADED);
  expect(await code(card)).toContain('"FPS": 30,');
  await expect.poll(() => shown(card), LOADED).toContain("· 30 fps");

  await slider(card, "FPS").fill("12");
  await expect.poll(() => code(card)).toContain('"FPS": 12,');
  expect(await code(card)).not.toContain('"FPS": 30,');
  await expect.poll(() => shown(card), LOADED).toContain("· 12 fps");

  // An ease is a list of every curve the library names, and choosing one is an edit too.
  const ease = slider(card, "CURVE.ease");
  await ease.press("Home");
  await ease.press("ArrowRight");
  await ease.press("ArrowRight");
  await expect(ease).toHaveAttribute("aria-valuetext", "ease-in");
  await expect.poll(() => code(card)).toContain('"CURVE.ease": "ease-in"');
  await expect(card.locator(".rich-example-edited")).toContainText("● edited");

  await card.locator(".rich-example-reset").click();
  await expect(card.locator(".rich-example-edited")).toContainText("unedited");
  await expect.poll(() => code(card)).toContain('"FPS": 30,');
  expect(await code(card)).not.toContain('"CURVE.ease": "ease-in"');
  await expect(slider(card, "FPS")).toHaveValue("30");
  await expect.poll(() => shown(card), LOADED).toContain("· 30 fps");
  expect(errors).toEqual([]);
});

test("typing a number in the code moves its slider", async ({ page }) => {
  await openPage(page);
  const card = cardOf(page, "shimmer");
  const editor = card.locator(".cm-content");
  await expect(editor).toContainText('"STEP": 0.25,', LOADED);
  await expect(slider(card, "STEP")).toHaveValue("0.25");
  await editor.getByText('"STEP": 0.25,').click();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  for (let i = 0; i < 4; i++) await page.keyboard.press("Backspace");
  await page.keyboard.insertText("0.5");
  await expect(editor).toContainText('"STEP": 0.5,');
  await expect(slider(card, "STEP")).toHaveValue("0.5");
});

test("compact fields expose help on focus and support absolute and fine pointer gestures", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await openPage(page);
  const card = cardOf(page, "pulse");
  const fps = slider(card, "FPS");
  const field = card.locator(".rich-field").filter({ has: page.getByRole("slider", { name: "FPS", exact: true }) });
  await expect(fps).toBeVisible(LOADED);
  await expect(card.getByRole("spinbutton")).toHaveCount(0);
  await expect(field.locator(".rich-field-name")).toBeVisible();
  await fps.scrollIntoViewIfNeeded();
  const before = await fps.boundingBox();
  const rect = (await fps.boundingBox())!;
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.click(x, y);
  await expect(fps).toBeFocused();
  await expect(field.locator(".rich-field-name")).toBeHidden();
  await expect(field.locator(".rich-field-value")).toHaveText("61");
  await expect(card.locator(".rich-controls-description .selected")).toContainText("Frames drawn");
  expect(await fps.boundingBox()).toEqual(before);
  await expect(card.locator(".rich-live-screen")).toBeInViewport();
  await page.keyboard.down("Alt");
  await page.mouse.move(rect.x + 2, y);
  await page.mouse.down();
  await expect(fps).toHaveValue("61");
  await page.mouse.move(rect.x + rect.width * 0.5 + 2, y, { steps: 8 });
  await page.mouse.up();
  await expect(fps).toHaveValue("67");
  await page.mouse.click(rect.x + rect.width - 2, y);
  await expect(fps).toHaveValue("68");
  await page.mouse.click(rect.x + 2, y);
  await page.keyboard.up("Alt");
  await expect.poll(() => code(card)).toContain('"FPS": 67,');
  await fps.press("ArrowLeft");
  await expect(fps).toHaveValue("66");
  await fps.press("Tab");
  await expect(card.locator(".rich-controls-description .selected")).toContainText("STEP");
  await expect(field.locator(".rich-field-name")).toBeVisible();
});

test("a held drag updates the running animation using only control messages", async ({ page }) => {
  // Inspect the public page-to-worker boundary, including any restart or code edit.
  await page.addInitScript(() => {
    const send = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (message: unknown, ...rest: unknown[]) {
      const kind = (message as { kind?: string } | null)?.kind;
      if (kind && ["run", "edit", "controls"].includes(kind)) {
        window.dispatchEvent(new CustomEvent("playground-message", { detail: kind }));
      }
      return Reflect.apply(send, this, [message, ...rest]);
    };
  });
  await openPage(page);
  const card = cardOf(page, "pulse");
  await expect.poll(() => shown(card), LOADED).toContain("30 fps");
  const fps = slider(card, "FPS");
  await fps.scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    window.addEventListener("playground-message", (event) => {
      document.body.dataset["messages"] = (document.body.dataset["messages"] ?? "") + (event as CustomEvent).detail + " ";
    });
  });
  const rect = (await fps.boundingBox())!;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(rect.x + rect.width * 0.4, y);
  await page.mouse.down();
  for (const level of [0.5, 0.7, 0.35]) {
    await page.mouse.move(rect.x + rect.width * level, y);
    const value = await fps.inputValue();
    await expect(card.locator(".rich-example-output")).not.toHaveClass(/rich-example-stale/);
    await expect.poll(async () => (await card.locator(".xterm-rows").innerText()).replaceAll(" ", " ")).toContain(value + " fps");
  }
  await page.mouse.up();
  expect(await page.locator("body").getAttribute("data-messages")).toMatch(/^(controls )+$/);
  const current = await fps.inputValue();
  await card.getByRole("button", { name: "Restart", exact: true }).click();
  await expect.poll(() => shown(card), LOADED).toContain(current + " fps");
  await card.locator(".rich-example-reset").click();
  await expect.poll(() => shown(card), LOADED).toContain("30 fps");
});

test.describe("touch controls", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("a horizontal drag sets the touched level with the animation in view", async ({ page }) => {
    await openPage(page);
    const card = cardOf(page, "tide");
    const swing = slider(card, "CURVE.swing");
    await expect.poll(() => shown(card), LOADED).toContain("Strip RGB change");
    await swing.scrollIntoViewIfNeeded();
    const bar = (await swing.boundingBox())!;
    const session = await page.context().newCDPSession(page);
    const point = (fraction: number) => [{ x: bar.x + fraction * bar.width, y: bar.y + bar.height / 2 }];
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(0.3) });
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(0.8) });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    // A physical pixel can span more than one step on a narrow field.
    expect(Math.abs(Number(await swing.inputValue()) - 0.8)).toBeLessThan(0.03);
    await expect(card.locator(".rich-live-screen")).toBeInViewport({ ratio: 1 });
  });
});

/** The frame, curve time and frame rate a card's heading says it plays at; null before it has drawn. */
const clock = async (card: Locator): Promise<{ readonly frame: number; readonly t: number; readonly fps: number } | null> => {
  const heading = /frame (\d+) · curve time ([\d.]+) · (\d+) fps/.exec(await shown(card));
  return heading === null ? null : { frame: Number(heading[1]), t: Number(heading[2]), fps: Number(heading[3]) };
};

test("an edit, by a slider or typed, runs in place: the clock carries on rather than starting over", async ({ page }) => {
  // The whole card in view: a terminal scrolled out of view is stopped, and runs from the start when it is back.
  await page.setViewportSize({ width: 1280, height: 1600 });
  const errors = await openPage(page);
  const card = cardOf(page, "pulse");
  await expect.poll(async () => (await clock(card))?.frame ?? 0, LOADED).toBeGreaterThan(30);
  const before = (await clock(card))!;

  await slider(card, "FPS").fill("12");
  await expect.poll(async () => (await clock(card))?.fps, LOADED).toBe(12);
  const slid = (await clock(card))!;
  expect(slid.frame).toBeGreaterThan(before.frame);
  expect(slid.t).toBeGreaterThan(before.t);

  const editor = card.locator(".cm-content");
  await editor.getByText('"FPS": 12,').click();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  for (let i = 0; i < 2; i++) await page.keyboard.press("Backspace");
  await page.keyboard.insertText("20");
  await expect(editor).toContainText('"FPS": 20,');
  await expect.poll(async () => (await clock(card))?.fps, LOADED).toBe(20);
  const typed = (await clock(card))!;
  expect(typed.frame).toBeGreaterThan(slid.frame);
  expect(typed.t).toBeGreaterThan(slid.t);
  expect(errors).toEqual([]);
});
