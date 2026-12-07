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

const README = readFileSync(path.join(REPO_ROOT, "README.md"), "utf8");
/** Every absolute URL the README writes on the docs site's origin. */
const ON_SITE = [...new Set((README.match(/https?:\/\/[^\s)"'<>]+/g) ?? []).map((url) => url.replace(/[.,;:!?]+$/, "")))]
  .filter((url) => url.startsWith(new URL(HOMEPAGE).origin));

test("the README links into the docs site, and only under its homepage", () => {
  expect(ON_SITE.length).toBeGreaterThan(0);
  // A link on the site's origin outside the homepage is one this spec could not
  // resolve against the preview, so it is refused rather than left unchecked.
  expect(ON_SITE.filter((url) => !url.startsWith(HOMEPAGE))).toEqual([]);
});

for (const link of ON_SITE.filter((url) => url.startsWith(HOMEPAGE))) {
  test(`the site serves ${link.slice(HOMEPAGE.length) || "/"}`, async ({ page }) => {
    const url = new URL(link);
    const route = url.pathname.slice(new URL(HOMEPAGE).pathname.length);
    const response = await page.goto(route === "" ? "./" : route);
    if (response === null) throw new Error(`${link}: the preview gave no response`);
    expect(response.status(), link).toBe(200);
    if (url.hash === "") return;
    const id = decodeURIComponent(url.hash.slice(1));
    expect(await page.evaluate((target) => document.getElementById(target) !== null, id), `${link}: no element has id "${id}"`).toBe(true);
  });
}
