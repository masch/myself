/**
 * Pins the contract behind the external-state granularity rule (issue #83,
 * item 2): the state the store itself writes must be readable by its own
 * schema. If a store change ever persists something `productPackageSchema` or
 * `tradeMatchSchema` rejects, the next boot silently falls back to the seeds
 * instead of failing loudly - the same failure class the granularity rule was
 * about.
 *
 * The other half of this guard lives in `barter-external-state.test.ts`, which
 * pins the granularity of payloads written from outside the store.
 */
import { afterAll, afterEach, describe, expect, it } from "bun:test";

import { CATALOG_STOCK_UNITS } from "../catalog-packages";
import { DEFAULT_PAP_VALUE_ARS } from "@myself/shared";
import {
  createBarterStore,
  PRODUCER_IDS,
  SEED_PACKAGES,
  SEED_PRODUCERS,
} from "../barter-store";
import { installFakeWindow, restoreFakeWindow } from "./fake-window";

const STORAGE_KEY = "p2p_barter_poc_state_v1";
let mem: Map<string, string>;
const saved = new Map<string, unknown>();

afterEach(() => {
  for (const [key, value] of saved) {
    (globalThis as Record<string, unknown>)[key] = value;
  }
  saved.clear();
});

// The borrowed window must be the process's own again for every later file.
afterAll(restoreFakeWindow);

function stub() {
  for (const key of ["window", "localStorage", "BroadcastChannel"]) {
    saved.set(key, (globalThis as Record<string, unknown>)[key]);
  }
  mem = new Map();
  installFakeWindow();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (key: string) => mem.get(key) ?? null,
    setItem: (key: string, value: string) => void mem.set(key, value),
    removeItem: (key: string) => void mem.delete(key),
    clear: () => void mem.clear(),
  };
  (globalThis as Record<string, unknown>).BroadcastChannel = undefined;
}

function boot(raw?: string) {
  stub();
  if (raw !== undefined) mem.set(STORAGE_KEY, raw);
  return createBarterStore({
    initialProducers: SEED_PRODUCERS,
    broadcastEnabled: false,
  });
}

describe("barter store: the state it writes itself", () => {
  it("reloads, intact, the runtime state the store just persisted", () => {
    const first = boot();
    const proposal = first.createTradeProposal({
      requesterId: PRODUCER_IDS.VERMUT,
      targetProducerId: PRODUCER_IDS.QUESO,
      targetLines: [{ packageId: "cat-5", units: 1 }],
    });
    // The target answers with a cart of the requester's own catalog (S2, S3).
    first.acceptTradeMatch({
      matchId: proposal.id,
      producerId: PRODUCER_IDS.QUESO,
      offeredLines: [{ packageId: "cat-890", units: 1 }],
    });
    first.updatePackageStock("cat-890", 3);

    const raw = mem.get(STORAGE_KEY);
    expect(typeof raw).toBe("string");
    expect(Object.keys(JSON.parse(raw!)).sort()).toEqual([
      "matches",
      "packages",
      "papConfigArs",
    ]);

    const second = boot(raw);

    // The catalog always boots from the seed — packages and PAP start fresh —
    // but the trades the first store created survive the reload: matches are
    // the runtime state persistence exists to carry.
    expect(second.getState().packages).toEqual(SEED_PACKAGES);
    expect(second.getState().matches).toEqual(first.getState().matches);
    expect(second.getState().papConfigArs).toBe(DEFAULT_PAP_VALUE_ARS);
    expect(second.getState().matches).toHaveLength(1);
    expect(second.getState().matches[0]?.status).toBe("WAITING_DELIVERY");
  });
});

describe("a reload with a live delivery and seed stock", () => {
  it("caps the rollback of a retained match at the seed stock", () => {
    // The boot never restores consumed stock: packages come from the seed.
    // A retained WAITING_DELIVERY match is a live trade the two producers
    // still see, but its rollback obligation must not exceed the inventory
    // this build records — cancelling restores one unit, never phantom ones.
    const first = boot();
    const proposal = first.createTradeProposal({
      requesterId: PRODUCER_IDS.VERMUT,
      targetProducerId: PRODUCER_IDS.QUESO,
      targetLines: [{ packageId: "cat-5", units: 1 }],
    });
    // The target answers with a cart of the requester's own catalog (S2, S3).
    first.acceptTradeMatch({
      matchId: proposal.id,
      producerId: PRODUCER_IDS.QUESO,
      offeredLines: [{ packageId: "cat-890", units: 1 }],
    });
    const raw = mem.get(STORAGE_KEY);

    const second = boot(raw);
    const retained = second
      .getState()
      .matches.find((m) => m.id === proposal.id);

    expect(retained?.status).toBe("WAITING_DELIVERY");
    const seedStock = second
      .getState()
      .packages.find((p) => p.id === "cat-890")!.stockUnits;
    expect(seedStock).toBe(CATALOG_STOCK_UNITS);

    second.cancelTradeMatch(proposal.id, PRODUCER_IDS.VERMUT);

    // The rollback restores the one unit the trade consumed, capped at the
    // stock the seed documents — never a naive increment past the seed.
    expect(
      second.getState().packages.find((p) => p.id === "cat-890")?.stockUnits,
    ).toBe(seedStock);
  });
});
