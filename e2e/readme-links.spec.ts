/**
 * Every link the README makes into the docs site lands on something the built
 * site serves: the page, the anchor on it, the hero image. The README is the
 * npm page, and nothing else reads its links — the docs build's dead-link gate
 * reads `docs/` only — so a renamed page or heading would leave the package's
 * storefront pointing at 404s with every other gate green.
 *
 * [LAW:one-source-of-truth] The site's address is `package.json#homepage`, the
 * URL npm links as the package's homepage; a README link is one into the site
 * when it starts with it, and is asked of the preview at the path after it.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { PACKAGE_MANIFEST, REPO_ROOT } from "../scripts/repo-facts.js";

const HOMEPAGE = PACKAGE_MANIFEST.homepage;
if (HOMEPAGE === undefined) throw new Error("package.json has no `homepage`: the README's docs links have no site to resolve against");

const README = readFileSync(path.join(REPO_ROOT, "README.md"), "utf8");
const escaped = HOMEPAGE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LINKS = [...new Set([...README.matchAll(new RegExp(`${escaped}[^\\s)"'<>]*`, "g"))].map((m) => m[0]))];

test("the README links into the docs site", () => {
  expect(LINKS.length).toBeGreaterThan(0);
});

for (const link of LINKS) {
  test(`the site serves ${link.slice(HOMEPAGE.length) || "/"}`, async ({ page }) => {
    const [route = "", anchor] = link.slice(HOMEPAGE.length).split("#");
    const response = await page.goto(route === "" ? "./" : route);
    expect(response?.status(), link).toBe(200);
    if (anchor !== undefined) await expect(page.locator(`[id="${anchor}"]`), link).toHaveCount(1);
  });
}
