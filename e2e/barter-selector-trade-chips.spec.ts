// Signs in as the seeded admin before the test: the gondola is behind the session gate and
// restricted to `admin` and `producer` (S2, T5).
import { test, expect } from "./fixtures";

/** The key the barter store persists its own state under. */
const STORAGE_KEY = "p2p_barter_poc_state_v1";

const now = new Date("2026-10-17T12:00:00.000Z");
const iso = (offsetHours: number) =>
  new Date(now.getTime() + offsetHours * 3600 * 1000).toISOString();

/**
 * Each row says what that producer still has on its plate, stage by stage: an
 * answer owed, a delivery to coordinate, a receipt to confirm, and the trades
 * that actually happened. A trade only counts as done once both parties
 * confirmed delivery, so a merely accepted one must not become a completed one.
 */
test("the selector shows each producer's trade chips", async ({ page }) => {
  test.setTimeout(120000);

  const baseMatch = {
    offeredLines: [{ packageId: "cat-890", units: 1 }],
    targetLines: [{ packageId: "cat-5", units: 1 }],
    round: 0,
    papSnapshotArs: 50000,
    totalPap: 1,
    deliveryConfirmation: {
      confirmedByRequester: true,
      confirmedByTarget: true,
    },
    createdAt: iso(0),
    updatedAt: iso(1),
    expiresAt: iso(48),
  };

  await page.addInitScript(
    ([key, state]: [string, string]) => {
      window.localStorage.setItem(key, state);
    },
    [
      STORAGE_KEY,
      JSON.stringify({
        packages: [],
        matches: [
          {
            ...baseMatch,
            id: "match-completed-1",
            requesterId: "sabado",
            targetProducerId: "naturaleza-viva",
            status: "COMPLETED",
          },
          {
            ...baseMatch,
            id: "match-completed-2",
            requesterId: "naturaleza-viva",
            targetProducerId: "sabado",
            status: "COMPLETED",
          },
          {
            ...baseMatch,
            id: "match-only-accepted",
            requesterId: "naturaleza-viva",
            targetProducerId: "granja-nova",
            status: "ACCEPTED",
            deliveryConfirmation: {
              confirmedByRequester: false,
              confirmedByTarget: false,
            },
          },
          {
            ...baseMatch,
            id: "match-waiting-on-target",
            requesterId: "granja-nova",
            targetProducerId: "campo-claro",
            status: "WAITING_DELIVERY",
            deliveryConfirmation: {
              confirmedByRequester: true,
              confirmedByTarget: false,
            },
          },
        ],
        papConfigArs: 50000,
      }),
    ],
  );

  await page.goto("/barter?producerId=sabado");
  // The trade inbox is a tab now, so its panel stays mounted beside the gondola's and
  // renders the same producer header: every header assertion scopes to the gondola's own
  // list instead of matching both panels.
  const gondola = page.getByTestId("gondola-list");
  await expect(gondola.getByTestId("active-producer-name")).toHaveText(
    "Vermut Sabado",
    { timeout: 30000 },
  );

  await gondola.getByTestId("producer-switch-row").getByRole("button").click();

  // The type badge says what a producer reads, not the value the app stores,
  // and it is the same word the gondola filter uses.
  await expect(
    page.getByTestId("producer-option-chacra-monteflore"),
  ).toContainText("Agroecológico");
  await expect(page.getByText("AGROECOLOGICAL", { exact: true })).toHaveCount(
    0,
  );

  // A screen reader gets the same word the badge shows, never the stored enum.
  const rowLabel = await page
    .getByTestId("producer-option-chacra-monteflore")
    .getAttribute("aria-label");
  expect(rowLabel).toContain("Agroecológico");
  expect(rowLabel).not.toContain("AGROECOLOGICAL");

  // Two delivered and confirmed trades, counted for both parties; the accepted
  // one that never got delivered does not add to the number. The list is
  // virtualized over 158 producers, so each row is reached by searching.
  await expect(
    page.getByTestId("producer-completed-trades-naturaleza-viva"),
  ).toHaveText("2 trueques");

  await page.getByTestId("producer-search-input").fill("vermut");
  await expect(page.getByTestId("producer-completed-trades-sabado")).toHaveText(
    "2 trueques",
  );

  // The stages in between are chips of their own: an agreed trade is not a
  // completed one, and a delivery waiting on this producer is its own to-do.
  await page.getByTestId("producer-search-input").fill("granja nova");
  await expect(
    page.getByTestId("producer-to-coordinate-granja-nova"),
  ).toHaveText("1 por coordinar entrega");
  await expect(
    page.getByTestId("producer-completed-trades-granja-nova"),
  ).toHaveCount(0);

  await page.getByTestId("producer-search-input").fill("campo claro");
  await expect(page.getByTestId("producer-to-confirm-campo-claro")).toHaveText(
    "1 por confirmar llegada",
  );

  // The filter narrows the list to the producers that actually have something
  // to do: the seeded state leaves `sabado` with two finished trades and
  // nothing pending, and a producer with history only must drop out.
  // The filter composes with the search, so the query from the step above has
  // to be cleared before it can be read on its own.
  await page.getByTestId("producer-search-input").fill("");

  // The control says how many producers it would leave even while it is off,
  // so it reads as a filter and not as a caption.
  // `toContainText`: the chip carries an icon, and its node makes an exact
  // text match fail on whitespace the user cannot see.
  await expect(page.getByTestId("producer-filter-actions")).toContainText(
    "Sólo con acciones (3)",
  );

  await page.getByTestId("producer-filter-actions").click();
  await expect(page.getByTestId("producer-filter-actions")).toContainText(
    "Con acciones (3)",
  );
  await expect(
    page.getByTestId("producer-to-coordinate-granja-nova"),
  ).toBeVisible();

  // Same query, only the filter differs: a producer whose trades are all
  // finished has nothing to do, so it drops out while the filter is on.
  await page.getByTestId("producer-search-input").fill("vermut");
  await expect(page.getByTestId("producer-option-sabado")).toHaveCount(0);
  await page.getByTestId("producer-filter-actions").click();
  await expect(page.getByTestId("producer-option-sabado")).toBeVisible();

  await page.getByTestId("producer-search-input").fill("");

  // A producer with no completed trade shows nothing at all.
  await page.getByTestId("producer-search-input").fill("granja nova");
  await expect(page.getByTestId("producer-option-granja-nova")).toBeVisible();
  await expect(
    page.getByTestId("producer-completed-trades-granja-nova"),
  ).toHaveCount(0);
});
