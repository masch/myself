import { test, expect } from "@playwright/test";

/**
 * A producer link is not a way in (T5).
 *
 * The barter screens used to open in an "ungated" shell: a tab loaded with
 * `?producerId=` (or `?producer=`) rendered the app tree with no `SessionProvider`
 * and no local database, so anyone holding the link reached the gondola, the inbox
 * and every other app route without a session. That mode is gone: the parameter
 * still chooses which producer the gondola operates as, but only inside a session.
 *
 * This spec deliberately does not use `./fixtures`: the whole subject is what a
 * browser with no session gets.
 */
test.describe("E2E producer links and the session gate", () => {
  test("sends a browser with no session from a producer link to the sign-in form", async ({
    page,
  }) => {
    test.setTimeout(120000);

    await page.goto("/barter?producerId=sabado");

    // The authenticated tree is not registered without a session, so the address
    // resolves to the sign-in form instead of the gondola behind it. The form's labels are
    // the Spanish ones the app renders by default (S1, S3).
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible({
      timeout: 30000,
    });
    await expect(page.getByLabel("Contraseña", { exact: true })).toBeVisible();
    await expect(page.getByTestId("active-producer-name")).toHaveCount(0);
    await expect(page.getByText(/Góndola de Productores/)).toHaveCount(0);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
  });

  test("sends a browser with no session from a producer inbox link to the sign-in form", async ({
    page,
  }) => {
    test.setTimeout(120000);

    // The `?producer=` spelling was the other half of the removed mode.
    await page.goto("/barter-inbox?producer=naturaleza-viva");

    await expect(page.getByLabel("Email", { exact: true })).toBeVisible({
      timeout: 30000,
    });
    await expect(page.getByTestId("active-producer-name")).toHaveCount(0);
    await expect(page.getByText("Bandeja de Trueques")).toHaveCount(0);
  });
});
