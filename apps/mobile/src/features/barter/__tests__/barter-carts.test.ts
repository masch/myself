import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from "bun:test";
import {
  createBarterStore,
  PRODUCER_IDS,
  SEED_PACKAGES,
  type BarterStore,
} from "../barter-store";
import { restoreFakeWindow } from "./fake-window";

const VERMUT = PRODUCER_IDS.VERMUT;
const QUESO = PRODUCER_IDS.QUESO;
/** Two packages of the requester's own catalog. */
const ROSSO = "direct-vermut-rosso-750";
const BLANCO = "direct-vermut-blanco-750";
/** Two packages of the target's catalog: the side a proposal asks for. */
const TARGET_A = "cat-2";
const TARGET_B = "cat-3";

/**
 * A printed package of a producer that is party to none of these trades: the
 * third-producer half of the offered-side ownership rule (S3).
 */
const THIRD_PARTY = SEED_PACKAGES.find(
  (pkg) =>
    pkg.producerId !== VERMUT &&
    pkg.producerId !== QUESO &&
    pkg.papValue === 1 &&
    pkg.stockUnits > 0,
)!;

// Cart tests must be hermetic: another test file may stub globalThis
// window/localStorage while these run (bun test interleaves files under
// --randomize, and CI seeds reorder too), and a stubbed localStorage would
// carry reservations across stores. Non-web mode never persists.
const savedGlobals = new Map<string, unknown>();

beforeEach(() => {
  for (const key of ["window", "localStorage", "BroadcastChannel"]) {
    savedGlobals.set(key, (globalThis as Record<string, unknown>)[key]);
  }
  (globalThis as Record<string, unknown>).window = undefined;
  (globalThis as Record<string, unknown>).localStorage = undefined;
  (globalThis as Record<string, unknown>).BroadcastChannel = undefined;
});

afterEach(() => {
  for (const [key, value] of savedGlobals) {
    (globalThis as Record<string, unknown>)[key] = value;
  }
  savedGlobals.clear();
});

// These tests take `window` away on purpose; hand the process its own back
// before anything else runs (see `fake-window.ts`).
afterAll(restoreFakeWindow);

/** Declared stock of one package in a store. */
function stockOf(store: BarterStore, packageId: string): number {
  return store.getState().packages.find((pkg) => pkg.id === packageId)!
    .stockUnits;
}

/** Every stock number, for "a refused command changed nothing" assertions. */
function stockSnapshot(store: BarterStore): number[] {
  return store.getState().packages.map((pkg) => pkg.stockUnits);
}

describe("createTradeProposal with carts (issue #162)", () => {
  let store: BarterStore;

  beforeEach(() => {
    store = createBarterStore({ broadcastEnabled: false });
    // The seed ships stock 1 per package; the scenarios need real inventories.
    store.updatePackageStock(ROSSO, 5);
    store.updatePackageStock(BLANCO, 5);
    store.updatePackageStock(TARGET_A, 5);
    store.updatePackageStock(TARGET_B, 5);
  });

  it("requests a single target package as one line of one unit (regression)", () => {
    const match = store.createTradeProposal({
      requesterId: VERMUT,
      targetProducerId: QUESO,
      targetLines: [{ packageId: TARGET_A, units: 1 }],
    });
    expect(match.totalPap).toBe(1);
    expect(match.status).toBe("PENDING");
    // One side only (S1): the offered cart is the target's to build at accept.
    expect(match.offeredLines).toEqual([]);
  });

  it("requests a multi-package target cart and totals its units", () => {
    const match = store.createTradeProposal({
      requesterId: VERMUT,
      targetProducerId: QUESO,
      targetLines: [
        { packageId: TARGET_A, units: 2 },
        { packageId: TARGET_B, units: 1 },
      ],
    });
    expect(match.totalPap).toBe(3);
    expect(match.targetLines).toHaveLength(2);
    expect(match.offeredLines).toEqual([]);
  });

  it("rejects a line whose units exceed the package's available stock, naming it", () => {
    expect(() =>
      store.createTradeProposal({
        requesterId: VERMUT,
        targetProducerId: QUESO,
        targetLines: [{ packageId: TARGET_A, units: 6 }],
      }),
    ).toThrow(/units 6/);
  });

  it("accounts for open reservations: stock minus reserved blocks the excess", () => {
    // First proposal reserves the whole stock of the target package.
    store.createTradeProposal({
      requesterId: VERMUT,
      targetProducerId: QUESO,
      targetLines: [{ packageId: TARGET_A, units: 5 }],
    });
    // A second proposal asking one unit more than what is left is refused.
    expect(() =>
      store.createTradeProposal({
        requesterId: VERMUT,
        targetProducerId: QUESO,
        targetLines: [{ packageId: TARGET_A, units: 1 }],
      }),
    ).toThrow(/available/i);
  });

  it("rejects an unknown package id", () => {
    expect(() =>
      store.createTradeProposal({
        requesterId: VERMUT,
        targetProducerId: QUESO,
        targetLines: [{ packageId: "does-not-exist", units: 1 }],
      }),
    ).toThrow("Specified product packages not found in catalog");
  });
});

describe("acceptTradeMatch with the offered cart (S2, S3, S5)", () => {
  let store: BarterStore;

  beforeEach(() => {
    store = createBarterStore({ broadcastEnabled: false });
    for (const id of [ROSSO, BLANCO, TARGET_A, TARGET_B]) {
      store.updatePackageStock(id, 5);
    }
  });

  /** One request of `units` units of the target's first package. */
  function proposeTarget(units: number) {
    return store.createTradeProposal({
      requesterId: VERMUT,
      targetProducerId: QUESO,
      targetLines: [{ packageId: TARGET_A, units }],
    });
  }

  it("refuses an unbalanced offer with the exact symmetry message and changes nothing (S2)", () => {
    const match = proposeTarget(2);
    const stockBefore = stockSnapshot(store);

    expect(() =>
      store.acceptTradeMatch({
        matchId: match.id,
        producerId: QUESO,
        offeredLines: [{ packageId: ROSSO, units: 1 }],
      }),
    ).toThrow("Los dos lados deben sumar la misma cantidad de CHAMPA");

    const after = store.getState().matches[0]!;
    expect(after.status).toBe("PENDING");
    expect(after.offeredLines).toEqual([]);
    expect(stockSnapshot(store)).toEqual(stockBefore);
  });

  it("accepts a mixed offered cart that balances the request (3 PAP ↔ 3 PAP)", () => {
    const match = store.createTradeProposal({
      requesterId: VERMUT,
      targetProducerId: QUESO,
      targetLines: [
        { packageId: TARGET_A, units: 2 },
        { packageId: TARGET_B, units: 1 },
      ],
    });

    const accepted = store.acceptTradeMatch({
      matchId: match.id,
      producerId: QUESO,
      offeredLines: [
        { packageId: ROSSO, units: 2 },
        { packageId: BLANCO, units: 1 },
      ],
    });

    expect(accepted.status).toBe("WAITING_DELIVERY");
    expect(accepted.totalPap).toBe(3);
    expect(accepted.offeredLines).toEqual([
      { packageId: ROSSO, units: 2 },
      { packageId: BLANCO, units: 1 },
    ]);
    // Every line of both carts consumed its units.
    expect(stockOf(store, ROSSO)).toBe(3);
    expect(stockOf(store, BLANCO)).toBe(4);
    expect(stockOf(store, TARGET_A)).toBe(3);
    expect(stockOf(store, TARGET_B)).toBe(4);
  });

  it("refuses an offer made of the target producer's own packages (S3)", () => {
    const match = proposeTarget(1);
    const stockBefore = stockSnapshot(store);

    expect(() =>
      store.acceptTradeMatch({
        matchId: match.id,
        producerId: QUESO,
        offeredLines: [{ packageId: TARGET_B, units: 1 }],
      }),
    ).toThrow("Offered package must belong to the requesting producer");

    expect(store.getState().matches[0]?.status).toBe("PENDING");
    expect(stockSnapshot(store)).toEqual(stockBefore);
  });

  it("refuses an offer made of a third producer's packages (S3)", () => {
    const match = proposeTarget(1);
    const stockBefore = stockSnapshot(store);

    expect(() =>
      store.acceptTradeMatch({
        matchId: match.id,
        producerId: QUESO,
        offeredLines: [{ packageId: THIRD_PARTY.id, units: 1 }],
      }),
    ).toThrow("Offered package must belong to the requesting producer");

    expect(store.getState().matches[0]?.status).toBe("PENDING");
    expect(stockSnapshot(store)).toEqual(stockBefore);
  });

  it("names the requester's available units when its stock no longer covers the chosen cart (S5)", () => {
    const match = proposeTarget(2);
    // Nothing was reserved when the proposal was made, so the requester's stock
    // can be gone by the time the target answers.
    store.updatePackageStock(ROSSO, 1);
    const stockBefore = stockSnapshot(store);

    expect(() =>
      store.acceptTradeMatch({
        matchId: match.id,
        producerId: QUESO,
        offeredLines: [{ packageId: ROSSO, units: 2 }],
      }),
    ).toThrow(
      `Insufficient stock for ${ROSSO}: requested units 2, available 1`,
    );

    expect(store.getState().matches[0]?.status).toBe("PENDING");
    expect(stockSnapshot(store)).toEqual(stockBefore);
  });

  it("refuses to accept when the target's stock fell below the request", () => {
    const match = proposeTarget(2);
    store.updatePackageStock(TARGET_A, 1);
    const stockBefore = stockSnapshot(store);

    expect(() =>
      store.acceptTradeMatch({
        matchId: match.id,
        producerId: QUESO,
        offeredLines: [{ packageId: ROSSO, units: 2 }],
      }),
    ).toThrow(
      `Insufficient stock to accept trade: ${TARGET_A} needs 2 units, available 1`,
    );

    expect(store.getState().matches[0]?.status).toBe("PENDING");
    expect(stockSnapshot(store)).toEqual(stockBefore);
  });
});
