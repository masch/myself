// Signs in as the seeded admin before the test: the gondola is behind the session gate
// and restricted to `admin` and `producer` (S2, T5).
import { test, expect } from "./fixtures";

/**
 * Pins the value-preserving token pass for the filter bar: `marginBottom: 4`
 * and `paddingBottom: 2` became `spacing.xs` and `spacing.xxs`. Each value is
 * read from the element that owns the style — the section title and the chip
 * rows — instead of scanning the document for any element that happens to carry
 * it. The rows wrap instead of scrolling, so each one owns its own padding and
 * gap rather than delegating them to a scroll content container.
 */
test("the gondola filter bar renders the token-swapped spacing values", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.goto("/barter?producerId=sabado");
  // The trade inbox is a tab now, so its panel stays mounted beside the gondola's and
  // renders the same producer header: the assertion scopes to the gondola's own list.
  await expect(
    page.getByTestId("gondola-list").getByTestId("active-producer-name"),
  ).toHaveText("Vermut Sabado", { timeout: 30000 });

  // spacing.xs, on the section title itself.
  expect(
    await page
      .getByText("Filtrar por certificación:", { exact: true })
      .evaluate((el) => getComputedStyle(el).marginBottom),
  ).toBe("4px");

  // spacing.xxs and spacing.xs on the chip rows themselves.
  for (const rowTestId of ["gondola-filter-row", "gondola-distance-row"]) {
    expect(
      await page.getByTestId(rowTestId).evaluate((el) => {
        const cs = getComputedStyle(el);
        return { paddingBottom: cs.paddingBottom, gap: cs.gap };
      }),
    ).toEqual({ paddingBottom: "2px", gap: "4px" });
  }
});
