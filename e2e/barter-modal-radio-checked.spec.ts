// Signs in as the seeded admin before the test: barter is behind the session gate (T5).
import { test, expect } from "./fixtures";

/**
 * The requested side of the proposal modal is a cart: each of the target's
 * packages is an independently toggleable option, and choosing one does not
 * uncheck the others. Every checked radio is a cart line; unchecking removes the
 * line.
 *
 * The checked state is asserted two ways: through `aria-checked="true"`, which
 * react-native-web 0.21 exposes only when the component passes the `aria-checked`
 * prop (`accessibilityState` alone is dropped, so assistive tech reported no
 * selection), and through the raw attribute of every radio in the list.
 *
 * The list is narrowed with the modal's own search so every radio fits in the
 * scroll viewport: the assertions read real toggles, not scroll acrobatics. A
 * row the search filters out is unrendered, not unchecked, so the cart-line
 * counts are read with the whole narrowed set on screen.
 */
test("the proposal radios toggle the requested cart lines independently", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.goto("/barter?producerId=naturaleza-viva");
  // The trade inbox is a tab now, so its panel stays mounted beside the gondola's and
  // renders the same producer header: the assertion scopes to the gondola's own list.
  await expect(
    page.getByTestId("gondola-list").getByTestId("active-producer-name"),
  ).toHaveText("Naturaleza Viva", { timeout: 30000 });

  // The vermut is the 890th printed package, so the virtualized gondola only
  // renders it once the search narrows the list.
  await page.getByTestId("gondola-search-input").fill("vermut rosso");

  await page
    .getByRole("button", {
      name: "Proponer intercambio por Vermut Rosso (muy bueno)",
      exact: true,
    })
    .click();

  // The modal lists the target's inventory (a proposal names one side only).
  // Narrow it to the rosso packages so every radio is in the sheet's viewport.
  await page.getByTestId("target-package-search").fill("vermut rosso");

  const list = page.getByTestId("target-package-list");
  const radioNamed = (name: string) =>
    list.getByRole("radio", { name: `Seleccionar ${name}` });
  const checked = list.getByRole("radio", { checked: true });

  const rossoOneLiter = radioNamed("Vermut Rosso x 1 litro");
  const tappedCard = radioNamed("Vermut Rosso (muy bueno)");
  await expect(rossoOneLiter).toBeVisible();
  await expect(tappedCard).toBeVisible();

  // The tapped card is the cart's first line; nothing else is selected.
  await expect(checked).toHaveCount(1);
  expect(await checked.getAttribute("aria-label")).toBe(
    "Seleccionar Vermut Rosso (muy bueno)",
  );

  // Choosing a package adds it to the cart: the radio checks.
  await rossoOneLiter.click();
  await expect(checked).toHaveCount(2);
  await expect(rossoOneLiter).toHaveAttribute("aria-checked", "true");
  await expect(tappedCard).toHaveAttribute("aria-checked", "true");

  // Unchecking removes the line: back to one line, still the tapped card.
  await rossoOneLiter.click();
  await expect(checked).toHaveCount(1);
  expect(await checked.getAttribute("aria-label")).toBe(
    "Seleccionar Vermut Rosso (muy bueno)",
  );

  const raw = await page.evaluate(() =>
    Array.from(
      document
        .querySelector('[data-testid="target-package-list"]')
        ?.querySelectorAll('[role="radio"]') ?? [],
    ).map((el) => el.getAttribute("aria-checked")),
  );
  expect(raw.filter((value) => value === "true")).toHaveLength(1);
});
