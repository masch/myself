// Signs in as the seeded admin before each test: barter is behind the session gate (T5).
import { test, expect } from "./fixtures";

/**
 * Reopening the proposal modal after switching producer.
 *
 * The modal stays mounted for the whole screen, so the cart it starts with comes
 * from a `useState` initializer that only runs on the first render. Once the
 * active producer changes, that stale draft belongs to a trade nobody is
 * proposing any more. The call site keys the modal on the producer and the target
 * it is showing, so the selection resets with them.
 *
 * A proposal names one side only: the cart is the packages the requester asks
 * for, the tapped card is its first line, and the modal lists the target's
 * catalog. Every assertion scopes to that one section, never to the whole sheet.
 */
test.describe("E2E barter proposal modal reset on producer switch", () => {
  test("resets the requested cart when the modal is closed and reopened", async ({
    page,
  }) => {
    test.setTimeout(120000);

    await page.goto("/barter?producerId=naturaleza-viva");
    // The trade inbox is a tab now, so its panel stays mounted beside the gondola's and
    // renders the same producer header: every header assertion scopes to the gondola's
    // own list instead of matching both panels.
    const gondola = page.getByTestId("gondola-list");
    await expect(gondola.getByTestId("active-producer-name")).toHaveText(
      "Naturaleza Viva",
      { timeout: 30000 },
    );

    const targetRadios = page
      .getByTestId("target-package-list")
      .getByRole("radio");
    const selectedRadios = page
      .getByTestId("target-package-list")
      .getByRole("radio", { checked: true });
    const radioNamed = (name: string) =>
      page
        .getByTestId("target-package-list")
        .getByRole("radio", { name: `Seleccionar ${name}` });
    const submitProposal = page.getByRole("button", {
      name: "Enviar propuesta",
    });

    // The modal searches the target's inventory, because a printed producer
    // ships up to 77 packages. The vermut is the 890th printed package, so the
    // virtualized gondola only renders it once the search narrows the list.
    await page.getByTestId("gondola-search-input").fill("vermut rosso");
    await page
      .getByRole("button", {
        name: "Proponer intercambio por Vermut Rosso (muy bueno)",
        exact: true,
      })
      .click();

    // The tapped card is the cart's only line: the proposal asks for one unit of
    // it and nothing else.
    await expect(selectedRadios).toHaveCount(1);
    expect(await selectedRadios.getAttribute("aria-label")).toBe(
      "Seleccionar Vermut Rosso (muy bueno)",
    );
    await expect(submitProposal).toBeEnabled();

    // The cart *is* the selection: unchecking the card empties it and the submit
    // waits for at least one package again.
    await radioNamed("Vermut Rosso (muy bueno)").click();
    await expect(selectedRadios).toHaveCount(0);
    await expect(submitProposal).toBeDisabled();
    await radioNamed("Vermut Rosso (muy bueno)").click();
    await expect(selectedRadios).toHaveCount(1);

    // A second product of the same producer joins the cart as its own line, so
    // the reset below has something to discard.
    await page.getByTestId("target-package-search").fill("vermut blanco");
    await expect(targetRadios).toHaveCount(1);
    await targetRadios.first().click();
    // Clearing the search puts the whole inventory back on the list, so both
    // cart lines are checked at once: a filtered-out row is unrendered, not
    // unchecked.
    await page.getByTestId("target-package-search").fill("");
    await expect(selectedRadios).toHaveCount(2);

    await page.getByRole("button", { name: "Cancelar" }).click();
    await expect(targetRadios).toHaveCount(0);

    // The operator becomes Vermut Sabado from the header switcher, without
    // reloading: a reload rebuilds the screen and hides the stale selection.
    // The switcher is a searchable selector because the catalog is 158 long.
    await gondola
      .getByTestId("producer-switch-row")
      .getByRole("button")
      .click();
    await page.getByTestId("producer-search-input").fill("sabado");
    await page.getByTestId("producer-option-sabado").click();
    await expect(gondola.getByTestId("active-producer-name")).toHaveText(
      "Vermut Sabado",
    );

    // Second open, now for a package of another producer: the oil is Naturaleza
    // Viva's, and the modal lists that producer's inventory, not the one it
    // listed before the switch.
    await page.getByTestId("gondola-search-input").fill("aceite de coco");
    await page
      .getByRole("button", {
        name: "Proponer intercambio por Aceite de coco virgen excelente calidad",
        exact: true,
      })
      .click();

    // The modal remounts keyed on the producer+target pair: the cart is the new
    // tapped card alone — the line added before the switch is gone — and the
    // search field starts empty again.
    await expect(selectedRadios).toHaveCount(1);
    expect(await selectedRadios.getAttribute("aria-label")).toBe(
      "Seleccionar Aceite de coco virgen excelente calidad",
    );
    await expect(page.getByTestId("target-package-search")).toHaveValue("");
    await expect(submitProposal).toBeEnabled();

    // The list follows the target producer: the previous one's printed product is
    // not offered any more...
    await page
      .getByTestId("target-package-search")
      .fill("vermut rosso (muy bueno)");
    await expect(targetRadios).toHaveCount(0);
    // ...and the new target's own printed product is, by its unique seed title.
    await page.getByTestId("target-package-search").fill("aceite de coco");
    await expect(targetRadios).toHaveCount(1);
  });
});
