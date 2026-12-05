import { test, expect } from "@playwright/test";
// The seeded reading, never a hardcoded id: the API seeds `SEED_READINGS`, so this is the
// one entry the browser is guaranteed to find behind `/v1/readings/:id`. The seed's own
// module is imported by path because the package barrel also carries the Drizzle migrations,
// which a browser spec has no transform for.
import {
  SEED_AUTHORS,
  SEED_READINGS,
} from "@myself/shared/src/modules/readings/seed";

/**
 * A shared reading link opens with no session (T7).
 *
 * A meditation reading is curated public content: the API's `GET /v1/readings/:id` needs no
 * session, so the link reveals nothing the server was not already serving. This spec
 * deliberately does not use `./fixtures` — the whole subject is what a browser with no
 * session gets, and the failure it rules out is a shared link that lands on a blank frame or
 * on the sign-in form.
 *
 * The second case is the other half of the decision: reading is free, meditating needs an
 * account, so the action that starts a session asks for one first.
 */
const SHARED = SEED_READINGS[0];
const AUTHOR = SEED_AUTHORS.find((author) => author.id === SHARED.author_id);
const SPANISH = SHARED.translations.es;

if (!AUTHOR) {
  throw new Error("The seeded reading has no seeded author");
}

/** A line of the seeded passage, not the whole markdown blob. */
const A_LINE_OF_THE_TEXT = SPANISH.content
  .split("\n")
  .map((line) => line.trim())
  // A plain line: the markdown markers are gone by the time the passage is rendered, so
  // asserting on `*Tienes poder…*` would assert on text nobody ever sees.
  .find((line) => line.length > 20 && !/[*_>#]/.test(line));

if (!A_LINE_OF_THE_TEXT) {
  throw new Error("The seeded reading has no line long enough to assert on");
}

test.describe("E2E a shared reading link", () => {
  test("opens the reading for a browser with no session", async ({ page }) => {
    test.setTimeout(120000);

    await page.goto(`/reading/${SHARED.id}`);

    // The three things the link promises: what it is, who wrote it, and the text itself.
    await expect(page.getByText(SPANISH.title, { exact: true })).toBeVisible({
      timeout: 30000,
    });
    await expect(page.getByText(AUTHOR.name, { exact: true })).toBeVisible();
    await expect(page.getByText(A_LINE_OF_THE_TEXT)).toBeVisible();

    // Nothing of the app's session gate leaked into the landing: the person is reading, not
    // being asked to sign in, and nothing crashed on the way.
    await expect(page.getByLabel("Email", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
  });

  test("asks for a session before meditating with it", async ({ page }) => {
    test.setTimeout(120000);

    await page.goto(`/reading/${SHARED.id}`);

    const meditate = page.getByRole("button", {
      name: "Meditar con esta lectura",
    });
    await expect(meditate).toBeVisible({ timeout: 30000 });
    await meditate.click();

    // Reading is free; meditating needs an account, and the form is where one comes from,
    // labelled in the Spanish copy the app defaults to (S1, S3).
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByLabel("Contraseña", { exact: true })).toBeVisible();
  });
});
