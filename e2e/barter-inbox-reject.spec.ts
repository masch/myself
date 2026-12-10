// Signs in as the seeded admin before the test: the inbox is behind the session gate like
// every other app route (T5).
import { test, expect } from "./fixtures";

/**
 * The inbox reject path, end to end: the button reaches the store with the
 * active producer and the rejected match is persisted.
 *
 * The store's reject guard (issue #83, item 1) made this the first E2E that
 * clicks `Rechazar` at all — before it, no committed spec exercised the
 * action, so a green run could not tell whether the button still worked.
 */

const STORAGE_KEY = "p2p_barter_poc_state_v1";

const SEEDED_STATE = {
  packages: [
    {
      id: "cat-890",
      producerId: "sabado",
      title: "Vermut Rosso x 750 ml (muy bueno)",
      productionType: "AGROECOLOGICAL",
      priceArs: 50000,
      papValue: 1,
      stockUnits: 5,
    },
    {
      id: "cat-5",
      producerId: "naturaleza-viva",
      title:
        "Queso Gouda (horma de aprox. 3 kg) en el galpón se arregla dif. de pesajes",
      productionType: "ORGANIC",
      priceArs: 50000,
      papValue: 1,
      stockUnits: 4,
    },
  ],
  matches: [
    {
      id: "match-reject-ui",
      requesterId: "sabado",
      targetProducerId: "naturaleza-viva",
      offeredLines: [{ packageId: "cat-890", units: 1 }],
      targetLines: [{ packageId: "cat-5", units: 1 }],
      round: 0,
      papSnapshotArs: 50000,
      totalPap: 1,
      status: "PENDING",
      deliveryConfirmation: {
        confirmedByRequester: false,
        confirmedByTarget: false,
      },
      expiresAt: "2030-01-01T00:00:00.000Z",
      createdAt: "2026-10-16T12:00:00.000Z",
      updatedAt: "2026-10-16T12:00:00.000Z",
    },
  ],
  papConfigArs: 50000,
};

test.describe("Barter inbox: rejecting a received proposal", () => {
  test("the target producer rejects the pending proposal it received", async ({
    page,
  }) => {
    test.setTimeout(120000);

    await page.addInitScript(
      ([key, state]: [string, string]) => {
        window.localStorage.setItem(key, state);
      },
      [STORAGE_KEY, JSON.stringify(SEEDED_STATE)],
    );

    await page.goto("/barter-inbox?producerId=naturaleza-viva");

    // The Trueques tab counts what the active producer still has to resolve. The proposal is
    // pending and the producer is its target, so the bar's badge appears without the inbox
    // being asked for a number: the bridge publishes the store's count.
    const tradeTab = page.getByRole("tab", { name: "Trueques" });
    await expect(tradeTab).toContainText("1", { timeout: 30000 });

    // The inbox is a tab now, so the gondola's panel stays mounted beside it and renders the
    // same producer header: the assertion scopes to the tab panel it means.
    await expect(
      page
        .getByRole("tabpanel", { name: "Trueques" })
        .getByTestId("active-producer-name"),
    ).toHaveText("Naturaleza Viva", { timeout: 30000 });

    const reject = page.getByRole("button", { name: "Rechazar" });
    await expect(reject).toHaveCount(1);

    await reject.click();

    await expect(page.getByRole("alert")).toContainText("Propuesta rechazada.");

    const persisted = await page.evaluate(
      (key) => window.localStorage.getItem(key),
      STORAGE_KEY,
    );
    const parsed = JSON.parse(persisted ?? "{}");
    expect(parsed.matches?.[0]?.status).toBe("REJECTED");

    // The rejected match offers no action any more.
    await expect(page.getByRole("button", { name: "Rechazar" })).toHaveCount(0);

    // And the match is no longer pending, so the badge that counted it is gone.
    await expect(tradeTab).not.toContainText("1");
  });
});
