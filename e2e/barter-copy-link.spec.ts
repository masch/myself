// Signs in as the seeded admin before the test: barter is restricted to `admin` and
// `producer` (S2), and the producer link no longer opens the app on its own (T5).
import { test, expect } from "./fixtures";

/**
 * Copying a producer's link.
 *
 * The link is the barter address with the producer reference in the URL, so the
 * screen hands it out per producer instead of making the operator build it by hand.
 * Following it needs a session like any other entry into the app (T5): the URL
 * selects which producer the gondola operates as, it is not a way in.
 */
test.describe("E2E barter producer link copy", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("copies the link of a producer other than the active one", async ({
    page,
  }) => {
    test.setTimeout(120000);

    await page.goto("/barter?producerId=sabado");
    // The trade inbox is a tab now, so its panel stays mounted beside the gondola's and
    // renders the same producer header: each assertion scopes to the surface it means.
    const gondola = page.getByTestId("gondola-list");
    await expect(gondola.getByTestId("active-producer-name")).toHaveText(
      "Vermut Sabado",
      { timeout: 30000 },
    );

    const origin = new URL(page.url()).origin;

    // The catalog holds 158 producers, so the affordance lives inside the
    // searchable identity selector instead of in a chip row.
    await gondola
      .getByTestId("producer-switch-row")
      .getByRole("button")
      .click();
    await page.getByTestId("producer-search-input").fill("naturaleza");
    await page.getByTestId("copy-link-naturaleza-viva").click();

    await expect(
      page.getByText("Link de Naturaleza Viva copiado"),
    ).toBeVisible();

    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(`${origin}/barter?producerId=naturaleza-viva`);

    // Copying is not switching: the operator keeps its own identity.
    await expect(gondola.getByTestId("active-producer-name")).toHaveText(
      "Vermut Sabado",
    );
  });
});
