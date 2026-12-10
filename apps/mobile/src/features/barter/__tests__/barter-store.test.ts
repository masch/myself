import { describe, expect, it, beforeEach } from "bun:test";
import type { TradeMatch } from "@myself/shared";
import {
  buildProducerLink,
  createBarterStore,
  migratePersistedState,
  migrateProducerId,
  PRODUCER_IDS,
  resolveProducerId,
  SEED_PRODUCERS,
  SEED_PACKAGES,
} from "../barter-store";
import { FIXTURE_PACKAGES } from "./fixture-packages";
import { calculateDistanceKm } from "../geo-utils";

/** One fixture package per side, so a test never indexes into the list. */
const VERMUT_PACK = "pkg-fixture-vermut-pack4";
const VERMUT_MIEL = "pkg-fixture-vermut-miel";
const QUESO_GOUDA = "pkg-fixture-queso-gouda";
const QUESO_PROVOLETA = "pkg-fixture-queso-provoleta";

describe("Barter Store & Concurrency Engine", () => {
  let store: ReturnType<typeof createBarterStore>;

  beforeEach(() => {
    store = createBarterStore({
      initialProducers: SEED_PRODUCERS,
      initialPackages: [...FIXTURE_PACKAGES, ...SEED_PACKAGES],
      initialMatches: [],
      defaultActiveProducerId: PRODUCER_IDS.VERMUT, // Vermut Sabado
      broadcastEnabled: false, // Isolated in unit tests
    });
  });

  it("initializes with default seed state and active producer", () => {
    const state = store.getState();
    expect(state.producers.length).toBeGreaterThanOrEqual(2);
    expect(state.packages.length).toBeGreaterThanOrEqual(3);
    expect(state.activeProducerId).toBe("sabado");
  });

  it("keeps every seeded package pointing at a seeded producer", () => {
    const state = store.getState();
    const producerIds = state.producers.map((producer) => producer.id);

    // use-barter.ts resolves this link with a non-null assertion, so a package
    // naming an unknown producer would crash the gondola at render time.
    for (const pkg of state.packages) {
      expect(producerIds).toContain(pkg.producerId);
    }
  });

  it("calculates geographical distance accurately with Haversine formula", () => {
    // Vermut Sabado (Umepay, Calamuchita) to Naturaleza Viva (Guadalupe Norte)
    // is ~900 km: both producers are selected by id, because the seed list is
    // the printed catalog and its order is the catalog's, not this test's.
    const vermut = SEED_PRODUCERS.find(
      (producer) => producer.id === PRODUCER_IDS.VERMUT,
    );
    const queso = SEED_PRODUCERS.find(
      (producer) => producer.id === PRODUCER_IDS.QUESO,
    );

    if (!vermut || !queso) {
      throw new Error("The seeded producers this test measures were not found");
    }
    const distanceKm = calculateDistanceKm(
      vermut.latitude,
      vermut.longitude,
      queso.latitude,
      queso.longitude,
    );
    expect(distanceKm).toBeGreaterThan(600);
    expect(distanceKm).toBeLessThan(1000);
  });

  it("creates a one-sided proposal that reserves only the target's stock (S1)", () => {
    const requesterStockBefore = stockOf(store, VERMUT_PACK);
    const goudaStockBefore = stockOf(store, QUESO_GOUDA);
    const provoletaStockBefore = stockOf(store, QUESO_PROVOLETA);

    const match = store.createTradeProposal({
      requesterId: PRODUCER_IDS.VERMUT,
      targetProducerId: PRODUCER_IDS.QUESO,
      targetLines: [
        { packageId: QUESO_GOUDA, units: 2 },
        { packageId: QUESO_PROVOLETA, units: 1 },
      ],
      papConfigArs: 50000,
      ttlHours: 48,
    });

    expect(match.status).toBe("PENDING");
    // The requester names only what it wants: the offered side does not exist
    // yet, and `totalPap` is that request.
    expect(match.offeredLines).toEqual([]);
    expect(match.targetLines).toHaveLength(2);
    expect(match.totalPap).toBe(3);
    expect(match.acceptedAt).toBeUndefined();

    // Proposing deducts nothing: the truth is the stock at accept (S5).
    expect(stockOf(store, VERMUT_PACK)).toBe(requesterStockBefore);
    expect(stockOf(store, QUESO_GOUDA)).toBe(goudaStockBefore);

    // The target's units are reserved while it answers...
    expect(store.availableUnits(QUESO_GOUDA)).toBe(goudaStockBefore - 2);
    expect(store.availableUnits(QUESO_PROVOLETA)).toBe(
      provoletaStockBefore - 1,
    );
    // ...and none of the requester's own units are (S5).
    expect(store.availableUnits(VERMUT_PACK)).toBe(requesterStockBefore);
  });

  it("accepts with the offered cart the target builds and consumes both sides (S4, S5, S9)", () => {
    const match = store.createTradeProposal({
      requesterId: PRODUCER_IDS.VERMUT,
      targetProducerId: PRODUCER_IDS.QUESO,
      targetLines: [{ packageId: QUESO_GOUDA, units: 2 }],
    });

    const packStockBefore = stockOf(store, VERMUT_PACK);
    const mielStockBefore = stockOf(store, VERMUT_MIEL);
    const goudaStockBefore = stockOf(store, QUESO_GOUDA);

    const accepted = store.acceptTradeMatch({
      matchId: match.id,
      producerId: PRODUCER_IDS.QUESO,
      offeredLines: [
        { packageId: VERMUT_PACK, units: 1 },
        { packageId: VERMUT_MIEL, units: 1 },
      ],
    });

    expect(accepted.status).toBe("WAITING_DELIVERY");
    // The accepted cart is the match's offered side: one fact, not a copy.
    expect(accepted.offeredLines).toEqual([
      { packageId: VERMUT_PACK, units: 1 },
      { packageId: VERMUT_MIEL, units: 1 },
    ]);
    expect(accepted.targetLines).toEqual(match.targetLines);
    expect(accepted.totalPap).toBe(2);
    expect(typeof accepted.acceptedAt).toBe("string");
    expect(Number.isNaN(Date.parse(accepted.acceptedAt ?? ""))).toBe(false);
    expect(accepted.acceptedAt).toBe(accepted.updatedAt);
    // What acceptance consumed travels with the trade, so a rollback restores
    // exactly these units.
    expect(accepted.consumedUnits).toEqual({
      [VERMUT_PACK]: 1,
      [VERMUT_MIEL]: 1,
      [QUESO_GOUDA]: 2,
    });

    expect(stockOf(store, VERMUT_PACK)).toBe(packStockBefore - 1);
    expect(stockOf(store, VERMUT_MIEL)).toBe(mielStockBefore - 1);
    expect(stockOf(store, QUESO_GOUDA)).toBe(goudaStockBefore - 2);
  });

  it("rejects a proposal that would oversell a package already reserved by an open proposal", () => {
    // Set stock of queso to exactly 1
    store.updatePackageStock(QUESO_GOUDA, 1);

    // Producer A reserves the only unit of Queso Gouda.
    store.createTradeProposal({
      requesterId: PRODUCER_IDS.VERMUT,
      targetProducerId: PRODUCER_IDS.QUESO,
      targetLines: [{ packageId: QUESO_GOUDA, units: 1 }],
    });

    // A second competing proposal cannot reserve the same unit: the sum of
    // open reservations against a package must not exceed its stock.
    expect(() =>
      store.createTradeProposal({
        requesterId: PRODUCER_IDS.VERMUT,
        targetProducerId: PRODUCER_IDS.QUESO,
        targetLines: [{ packageId: QUESO_GOUDA, units: 1 }],
      }),
    ).toThrow(/available 0/);
  });

  it("cascades cancellation (CANCELLED_INSUFFICIENT_STOCK) to a live match the accepted trade starves", () => {
    // Two units of stock: both proposals fit side by side, each reserving one.
    store.updatePackageStock(QUESO_GOUDA, 2);

    const match1 = store.createTradeProposal({
      requesterId: PRODUCER_IDS.VERMUT,
      targetProducerId: PRODUCER_IDS.QUESO,
      targetLines: [{ packageId: QUESO_GOUDA, units: 1 }],
    });

    const match2 = store.createTradeProposal({
      requesterId: PRODUCER_IDS.VERMUT,
      targetProducerId: PRODUCER_IDS.QUESO,
      targetLines: [{ packageId: QUESO_GOUDA, units: 1 }],
    });

    // The operator edits the stock down to 1: two live reservations now
    // compete for one unit. The physical stock is the truth at accept — the
    // accepted trade consumes the unit and the cascade cancels the starved
    // competitor.
    store.updatePackageStock(QUESO_GOUDA, 1);
    store.acceptTradeMatch({
      matchId: match1.id,
      producerId: PRODUCER_IDS.QUESO,
      offeredLines: [{ packageId: VERMUT_PACK, units: 1 }],
    });

    const matches = store.getState().matches;
    expect(matches.find((m) => m.id === match1.id)!.status).toBe(
      "WAITING_DELIVERY",
    );
    expect(matches.find((m) => m.id === match2.id)!.status).toBe(
      "CANCELLED_INSUFFICIENT_STOCK",
    );
  });

  it("cancels overlapping live matches when an accept consumes below their demand", () => {
    // Overlapping live matches can only exist through an external write (a
    // peer sync or a reload across builds): creation itself refuses the
    // overlap. The cascade is the safety net that keeps the catalog honest.
    const overlap = (id: string): TradeMatch => ({
      id,
      requesterId: PRODUCER_IDS.VERMUT,
      targetProducerId: PRODUCER_IDS.QUESO,
      // A live proposal carries the requested side only (S1).
      offeredLines: [],
      targetLines: [{ packageId: QUESO_GOUDA, units: 1 }],
      papSnapshotArs: 50000,
      totalPap: 1,
      status: "PENDING",
      deliveryConfirmation: {
        confirmedByRequester: false,
        confirmedByTarget: false,
      },
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const overlapStore = createBarterStore({
      initialProducers: SEED_PRODUCERS,
      initialPackages: FIXTURE_PACKAGES,
      initialMatches: [overlap("match-a"), overlap("match-b")],
      broadcastEnabled: false,
    });

    // One unit of the shared target package: consuming it starves match-b.
    overlapStore.updatePackageStock(QUESO_GOUDA, 1);
    overlapStore.acceptTradeMatch({
      matchId: "match-a",
      producerId: PRODUCER_IDS.QUESO,
      offeredLines: [{ packageId: VERMUT_PACK, units: 1 }],
    });

    const matches = overlapStore.getState().matches;
    expect(matches.find((m) => m.id === "match-a")!.status).toBe(
      "WAITING_DELIVERY",
    );
    expect(matches.find((m) => m.id === "match-b")!.status).toBe(
      "CANCELLED_INSUFFICIENT_STOCK",
    );
  });

  it("lets only the requester withdraw, releasing the target's stock at once (S7)", () => {
    const goudaStockBefore = stockOf(store, QUESO_GOUDA);
    const match = store.createTradeProposal({
      requesterId: PRODUCER_IDS.VERMUT,
      targetProducerId: PRODUCER_IDS.QUESO,
      targetLines: [{ packageId: QUESO_GOUDA, units: 1 }],
    });
    expect(store.availableUnits(QUESO_GOUDA)).toBe(goudaStockBefore - 1);

    // The target answers the request; it does not retract it.
    expect(() =>
      store.withdrawTradeProposal(match.id, PRODUCER_IDS.QUESO),
    ).toThrow("Only the requesting producer can withdraw this proposal");

    expect(store.getState().matches[0]?.status).toBe("PENDING");
    expect(store.availableUnits(QUESO_GOUDA)).toBe(goudaStockBefore - 1);

    const withdrawn = store.withdrawTradeProposal(
      match.id,
      PRODUCER_IDS.VERMUT,
    );

    expect(withdrawn.status).toBe("CANCELLED_BY_REQUESTER");
    expect(typeof withdrawn.updatedAt).toBe("string");
    // Withdrawal releases the reservation without waiting for the TTL, and
    // nothing was consumed: the requester never reserved its own side.
    expect(store.availableUnits(QUESO_GOUDA)).toBe(goudaStockBefore);
    expect(stockOf(store, QUESO_GOUDA)).toBe(goudaStockBefore);
    expect(stockOf(store, VERMUT_PACK)).toBe(
      FIXTURE_PACKAGES.find((pkg) => pkg.id === VERMUT_PACK)!.stockUnits,
    );
  });

  it("refuses to accept a rejected match afterwards (S6)", () => {
    const match = store.createTradeProposal({
      requesterId: PRODUCER_IDS.VERMUT,
      targetProducerId: PRODUCER_IDS.QUESO,
      targetLines: [{ packageId: QUESO_GOUDA, units: 1 }],
    });
    store.rejectTradeMatch(match.id, PRODUCER_IDS.QUESO);
    const packagesBefore = store.getState().packages;

    expect(() =>
      store.acceptTradeMatch({
        matchId: match.id,
        producerId: PRODUCER_IDS.QUESO,
        offeredLines: [{ packageId: VERMUT_PACK, units: 1 }],
      }),
    ).toThrow("Invalid transition from REJECTED to ACCEPTED");

    expect(store.getState().matches[0]?.status).toBe("REJECTED");
    expect(store.getState().packages).toEqual(packagesBefore);
  });

  it("completes trade only when both producers confirm delivery (double handshake)", () => {
    const match = store.createTradeProposal({
      requesterId: PRODUCER_IDS.VERMUT,
      targetProducerId: PRODUCER_IDS.QUESO,
      targetLines: [{ packageId: QUESO_GOUDA, units: 1 }],
    });
    store.acceptTradeMatch({
      matchId: match.id,
      producerId: PRODUCER_IDS.QUESO,
      offeredLines: [{ packageId: VERMUT_PACK, units: 1 }],
    });

    // Requester confirms
    const step1 = store.confirmDelivery(match.id, PRODUCER_IDS.VERMUT);
    expect(step1.status).toBe("WAITING_DELIVERY");
    expect(step1.deliveryConfirmation.confirmedByRequester).toBe(true);
    expect(step1.deliveryConfirmation.confirmedByTarget).toBe(false);

    // Target confirms
    const step2 = store.confirmDelivery(match.id, PRODUCER_IDS.QUESO);
    expect(step2.status).toBe("COMPLETED");
    expect(step2.deliveryConfirmation.confirmedByTarget).toBe(true);
  });

  it("rolls back stock when trade is cancelled prior to physical completion", () => {
    const vermutStockInitial = stockOf(store, VERMUT_PACK);
    const quesoStockInitial = stockOf(store, QUESO_GOUDA);

    const match = store.createTradeProposal({
      requesterId: PRODUCER_IDS.VERMUT,
      targetProducerId: PRODUCER_IDS.QUESO,
      targetLines: [{ packageId: QUESO_GOUDA, units: 1 }],
    });

    store.acceptTradeMatch({
      matchId: match.id,
      producerId: PRODUCER_IDS.QUESO,
      offeredLines: [{ packageId: VERMUT_PACK, units: 1 }],
    });

    // One producer cancels while in WAITING_DELIVERY
    const cancelled = store.cancelTradeMatch(match.id, PRODUCER_IDS.VERMUT);
    expect(cancelled.status).toBe("CANCELLED_BY_PRODUCER");

    // Stock must be restored to initial values
    expect(stockOf(store, VERMUT_PACK)).toBe(vermutStockInitial);
    expect(stockOf(store, QUESO_GOUDA)).toBe(quesoStockInitial);
  });
});

describe("Producer reference resolution (?producerId=)", () => {
  it("still resolves a producer id", () => {
    expect(resolveProducerId(SEED_PRODUCERS, "naturaleza-viva")).toBe(
      "naturaleza-viva",
    );
    expect(resolveProducerId(SEED_PRODUCERS, "sabado")).toBe("sabado");
  });

  it("resolves a producer display name, ignoring case and spacing", () => {
    expect(resolveProducerId(SEED_PRODUCERS, "Naturaleza Viva")).toBe(
      "naturaleza-viva",
    );
    expect(resolveProducerId(SEED_PRODUCERS, "  naturaleza   viva  ")).toBe(
      "naturaleza-viva",
    );
    expect(resolveProducerId(SEED_PRODUCERS, "vermut-sabado")).toBe("sabado");
    expect(resolveProducerId(SEED_PRODUCERS, "doña mecha")).toBe("dona-mecha");
  });

  it("no longer resolves a producer the catalog drops", () => {
    // Colmenas del Sol shipped before this build and is not printed in the
    // catalog, so its id and its name resolve to nothing instead of dangling.
    expect(
      resolveProducerId(SEED_PRODUCERS, "colmenas del sol"),
    ).toBeUndefined();
    expect(
      resolveProducerId(SEED_PRODUCERS, "colmenas-del-sol"),
    ).toBeUndefined();
  });

  it("returns undefined when the reference matches no producer", () => {
    expect(resolveProducerId(SEED_PRODUCERS, "prod-quinoa")).toBeUndefined();
    expect(resolveProducerId(SEED_PRODUCERS, "")).toBeUndefined();
    expect(resolveProducerId(SEED_PRODUCERS, null)).toBeUndefined();
    expect(resolveProducerId(SEED_PRODUCERS, undefined)).toBeUndefined();
  });
});

describe("Producer simulation link (buildProducerLink)", () => {
  it("builds the link that opens the barter screen as a producer", () => {
    const link = buildProducerLink("https://app.test", PRODUCER_IDS.QUESO);

    expect(link).toBe("https://app.test/barter?producerId=naturaleza-viva");
  });

  it("encodes a reference that needs escaping", () => {
    const link = buildProducerLink("https://app.test", "Naturaleza Viva");

    expect(link).toBe("https://app.test/barter?producerId=Naturaleza%20Viva");
  });
});

describe("Renamed producer ids (migration)", () => {
  const store = createBarterStore({
    initialProducers: SEED_PRODUCERS,
    initialPackages: [...FIXTURE_PACKAGES, ...SEED_PACKAGES],
    initialMatches: [],
    broadcastEnabled: false,
  });

  it("translates a former producer id to its current value", () => {
    expect(migrateProducerId("prod-vermut")).toBe(PRODUCER_IDS.VERMUT);
    expect(migrateProducerId("prod-queso")).toBe(PRODUCER_IDS.QUESO);
    // Translates to an id this build no longer ships: the alias survives so a
    // stored state or link written by an older build is readable, and
    // `resolveProducerId` then reports it as unknown.
    expect(migrateProducerId("prod-miel")).toBe("colmenas-del-sol");
  });

  it("leaves a current or unknown id untouched", () => {
    expect(migrateProducerId(PRODUCER_IDS.VERMUT)).toBe(PRODUCER_IDS.VERMUT);
    expect(migrateProducerId("prod-quinoa")).toBe("prod-quinoa");
  });

  it("rewrites the ids inside a state written by a previous build", () => {
    // Built through the store so the fixture follows the real match shape, then
    // given the producer ids the previous build wrote into its state.
    const legacyMatch = {
      ...store.createTradeProposal({
        requesterId: PRODUCER_IDS.VERMUT,
        targetProducerId: PRODUCER_IDS.QUESO,
        targetLines: [{ packageId: QUESO_GOUDA, units: 1 }],
      }),
      requesterId: "prod-vermut",
      targetProducerId: "prod-queso",
    };

    const migrated = migratePersistedState({
      producers: [{ ...SEED_PRODUCERS[0], id: "prod-vermut" }],
      packages: [{ ...FIXTURE_PACKAGES[2], producerId: "prod-queso" }],
      matches: [legacyMatch],
      papConfigArs: 1234,
    });

    expect(migrated.producers?.[0].id).toBe(PRODUCER_IDS.VERMUT);
    expect(migrated.packages?.[0].producerId).toBe(PRODUCER_IDS.QUESO);
    expect(migrated.matches?.[0].requesterId).toBe(PRODUCER_IDS.VERMUT);
    expect(migrated.matches?.[0].targetProducerId).toBe(PRODUCER_IDS.QUESO);
    // Slices the migration does not own survive untouched.
    expect(migrated.papConfigArs).toBe(1234);
  });

  it("leaves a state without packages or matches empty", () => {
    const migrated = migratePersistedState({});

    expect(migrated.packages).toBeUndefined();
    expect(migrated.matches).toBeUndefined();
  });

  it("still resolves the former id of a renamed producer", () => {
    expect(resolveProducerId(SEED_PRODUCERS, "prod-queso")).toBe(
      PRODUCER_IDS.QUESO,
    );
    expect(resolveProducerId(SEED_PRODUCERS, "prod-vermut")).toBe(
      PRODUCER_IDS.VERMUT,
    );
  });
});

describe("Default identity resolution", () => {
  it("opens as the pinned producer when the list carries it", () => {
    const store = createBarterStore({
      initialProducers: SEED_PRODUCERS,
      initialPackages: [...FIXTURE_PACKAGES, ...SEED_PACKAGES],
      initialMatches: [],
      broadcastEnabled: false,
    });

    expect(store.getState().activeProducerId).toBe(PRODUCER_IDS.VERMUT);
  });

  it("falls back to the first producer when the list omits the pinned one", () => {
    // An injected producer set without `sabado` used to leave the store pointing
    // at a producer that is not there, so the screen had no active identity.
    const withoutVermut = SEED_PRODUCERS.filter(
      (producer) => producer.id !== PRODUCER_IDS.VERMUT,
    );
    const store = createBarterStore({
      initialProducers: withoutVermut,
      initialPackages: [...FIXTURE_PACKAGES, ...SEED_PACKAGES],
      initialMatches: [],
      broadcastEnabled: false,
    });

    expect(store.getState().activeProducerId).toBe(withoutVermut[0].id);
  });
});

/** Declared stock of one package in a store. */
function stockOf(
  store: ReturnType<typeof createBarterStore>,
  packageId: string,
): number {
  return store.getState().packages.find((pkg) => pkg.id === packageId)!
    .stockUnits;
}
