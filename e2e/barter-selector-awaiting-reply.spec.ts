// Signs in as the seeded admin before the test: the gondola is behind the session gate and
// restricted to `admin` and `producer` (S2, T5).
import { test, expect } from "./fixtures";

/**
 * The identity selector answers "who still owes an answer".
 *
 * Switching identity is how an operator picks up a pending proposal, so the
 * producer list has to say who is waiting instead of making them open the inbox
 * and remember. The badge is derived from the same rule the inbox uses for its
 * buttons (`getMatchActionAvailability`), which is what this pins: with no
 * counter-offer loop left, the target of a pending proposal owes the only
 * answer there is, and its requester does not.
 */
test("the selector flags the producer that owes an answer", async ({
  page,
}) => {
  test.setTimeout(120000);

  await page.goto("/barter?producerId=sabado");
  // The trade inbox is a tab now, so its panel stays mounted beside the gondola's and
  // renders the same producer header: every header assertion scopes to the gondola's own
  // list instead of matching both panels.
  const gondola = page.getByTestId("gondola-list");
  await expect(gondola.getByTestId("active-producer-name")).toHaveText(
    "Vermut Sabado",
    { timeout: 30000 },
  );

  // Vermut Sabado asks Naturaleza Viva for one PAP of its cheese. A proposal
  // names only the wanted side, so the tapped card is the whole cart.
  await page
    .getByRole("button", {
      name: "Proponer intercambio por Aceite de coco virgen excelente calidad",
      exact: true,
    })
    .click();
  await expect(page.getByTestId("target-package-list")).toBeVisible();
  await page.getByRole("button", { name: "Enviar propuesta" }).click();
  // The sheet closes once the proposal is sent.
  await expect(page.getByTestId("target-package-list")).toHaveCount(0);

  await gondola.getByTestId("producer-switch-row").getByRole("button").click();

  // The target owes the answer; the requester does not.
  await expect(
    page.getByTestId("producer-awaiting-reply-naturaleza-viva"),
  ).toHaveText("1 por responder");
  // `sabado` is #102 of 158, so the row is only rendered once searched for.
  // Asserting its badge is absent without rendering it would pass vacuously:
  // an unrendered row and a row without a badge look the same to `toHaveCount`.
  await page.getByTestId("producer-search-input").fill("vermut");
  await expect(page.getByTestId("producer-option-sabado")).toBeVisible();
  await expect(page.getByTestId("producer-awaiting-reply-sabado")).toHaveCount(
    0,
  );

  // A producer with nothing to answer carries no badge at all.
  await page.getByTestId("producer-search-input").fill("chacra monteflore");
  await expect(
    page.getByTestId("producer-option-chacra-monteflore"),
  ).toBeVisible();
  await expect(
    page.getByTestId("producer-awaiting-reply-chacra-monteflore"),
  ).toHaveCount(0);
});
