// Signs in as the seeded admin before each test: the app tree is behind the session
// gate (S13), so a visitor with no session would assert against the sign-in form.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test, expect, type Page } from "./fixtures";

/**
 * The tab bar is part of the page on the web, not an overlay on top of it.
 *
 * `expo-router`'s web fallback for `NativeTabs` renders `.navigationMenuRoot` as a
 * `position: fixed` pill centred over the screens, so it covers the bottom of every
 * screen and no screen can reserve the space it takes. `tabs-web.css` puts it back in
 * flow as the last row of the tab column, which is what makes the screens adapt on
 * their own: the column hands the content the remaining height instead of the full
 * viewport.
 *
 * The rule this file pins is the geometry the screens depend on. A visual change that
 * quietly returns the bar to an overlay — a new selector, an inline style, a library
 * upgrade — still looks like a tab bar in a screenshot, but the last row of every
 * screen ends up underneath it. Only the numbers say so.
 */
const PHONE = { width: 390, height: 800 };

/** The web sheet that gives the bar its geometry; see the header above. */
const SHEET = join(__dirname, "../apps/mobile/src/app/(tabs)/tabs-web.css");

/** The bar and the screens come from a CSS module, so their classes are hashed. */
const BAR = '[class*="navigationMenuRoot"]';
const CONTENT = '[class*="tabContent"]';

async function box(page: Page, selector: string) {
  const handle = await page.locator(selector).first().elementHandle();
  return handle!.boundingBox();
}

test("the web tab bar spans the bottom edge and the screens end above it", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize(PHONE);
  await page.goto("/");

  const tabs = page.getByRole("tablist", { name: "Main" });
  await expect(tabs.getByRole("tab")).toHaveCount(6, { timeout: 30000 });

  const bar = (await box(page, BAR))!;
  const content = (await box(page, CONTENT))!;

  // Full width, flush with the bottom edge of the viewport.
  expect(Math.round(bar.x)).toBe(0);
  expect(Math.round(bar.width)).toBe(PHONE.width);
  expect(Math.round(bar.y + bar.height)).toBe(PHONE.height);

  // In flow: the screens end where the bar starts, instead of continuing under it.
  expect(Math.round(content.y + content.height)).toBe(Math.round(bar.y));

  // The bar reserves nothing below itself. The page never asks for
  // `viewport-fit=cover` (`src/app/+html.tsx`), so it never draws under the system
  // UI and owes no bottom safe-area inset. Firefox for Android disagrees and applies
  // one anyway — inflated, counting its own toolbar (mozilla bug 2057232) — which is
  // why the inset has to stay out of this arithmetic instead of being trusted.
  expect(Math.round(bar.height)).toBe(56);

  // ...and the sheet cannot opt back into the inset behind this browser's back. This is
  // the part a desktop browser cannot show: `env(safe-area-inset-bottom)` is 0 here, so
  // a stylesheet that trusts it passes on this machine and doubles the bar only on a
  // phone. The rule is that no declaration in the sheet names a safe-area inset; the
  // comments may, and do, explain why.
  const declarations = (await readFile(SHEET, "utf8")).replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  expect(declarations).not.toContain("safe-area-inset");

  // Six destinations still fit an equal share of a phone width.
  for (const tab of await tabs.getByRole("tab").all()) {
    const tabBox = (await tab.boundingBox())!;
    expect(tabBox.x).toBeGreaterThanOrEqual(bar.x - 1);
    expect(tabBox.x + tabBox.width).toBeLessThanOrEqual(bar.x + bar.width + 1);
  }
});
