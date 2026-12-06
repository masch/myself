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
} from "../barter-store";
import { installFakeWindow, restoreFakeWindow } from "./fake-window";

/** The key the barter store persists its own state under. */
const STORAGE_KEY = "p2p_barter_poc_state_v1";

let storage: Map<string, string>;
let writes: number;
let peers: FakeBroadcastChannel[];
const saved = new Map<string, unknown>();

class FakeBroadcastChannel {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  posted: unknown[] = [];
  constructor(public name: string) {
    peers.push(this);
  }
  postMessage(message: unknown) {
    this.posted.push(message);
  }
  close() {}
}

/**
 * A package a previous build stored: a **catalog** id, because the catalog-only
 * purge drops anything this build cannot derive, and this file is about the
 * producer rename that has to travel with the stored bytes.
 */
const legacyPackage = {
  ...SEED_PACKAGES.find((pkg) => pkg.id === "cat-5")!,
  producerId: "prod-vermut",
  productionType: "AGROECOLOGICAL",
  stockUnits: 3,
};

beforeEach(() => {
  storage = new Map();
  writes = 0;
  peers = [];
  for (const key of ["window", "localStorage", "BroadcastChannel"]) {
    saved.set(key, (globalThis as Record<string, unknown>)[key]);
  }
  installFakeWindow();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
      writes += 1;
    },
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear(),
  };
  (globalThis as Record<string, unknown>).BroadcastChannel =
    FakeBroadcastChannel;
});

afterEach(() => {
  for (const [key, value] of saved) {
    (globalThis as Record<string, unknown>)[key] = value;
  }
});

// The borrowed window must be the process's own again for every later file.
afterAll(restoreFakeWindow);

describe("producer rename migration on the paths a user can reach", () => {
  it("migrates the payload of a tab still running the previous bundle", () => {
    const store = createBarterStore({});
    const peer = peers.at(-1)!;

    peer.onmessage?.({
      data: {
        type: "BARTER_STATE_SYNC",
        payload: {
          packages: [{ ...legacyPackage, producerId: "prod-queso" }],
          matches: [createMatch("m-peer", "prod-vermut", "prod-queso")],
          papConfigArs: 50000,
        },
      },
    });

    const state = store.getState();
    // The peer's package is merged in (a peer snapshot never replaces what this
    // tab already knows, see `mergePeerPackages`), so it is looked up by id.
    expect(
      state.packages.find((pkg) => pkg.id === legacyPackage.id)?.producerId,
    ).toBe(PRODUCER_IDS.QUESO);
    expect(state.matches[0].requesterId).toBe(PRODUCER_IDS.VERMUT);
    expect(state.matches[0].targetProducerId).toBe(PRODUCER_IDS.QUESO);
    // The translation is local: it is never echoed back to the peer.
    expect(peer.posted).toHaveLength(0);
  });

  it("resolves a link already handed out that still names the former id", () => {
    installFakeWindow({ search: "?producerId=prod-queso" });

    expect(createBarterStore({}).getState().activeProducerId).toBe(
      PRODUCER_IDS.QUESO,
    );
  });

  it("boots from the seeds when the stored value parses but is malformed", () => {
    storage.set(STORAGE_KEY, JSON.stringify({ packages: 42 }));

    const state = createBarterStore({ broadcastEnabled: false }).getState();

    expect(state.packages).toEqual(SEED_PACKAGES);
  });

  it("leaves the stored bytes untouched when a command is rejected", () => {
    storage.set(
      STORAGE_KEY,
      JSON.stringify({
        packages: [legacyPackage],
        matches: [],
        papConfigArs: 1234,
      }),
    );
    const store = createBarterStore({ broadcastEnabled: false });
    const before = storage.get(STORAGE_KEY);
    writes = 0;

    expect(() =>
      store.acceptTradeMatch({
        matchId: "missing",
        producerId: PRODUCER_IDS.QUESO,
        offeredLines: [{ packageId: legacyPackage.id, units: 1 }],
      }),
    ).toThrow("Match missing not found");
    expect(() => store.confirmDelivery("missing", PRODUCER_IDS.VERMUT)).toThrow(
      "Match missing not found",
    );
    expect(() =>
      store.createTradeProposal({
        requesterId: PRODUCER_IDS.VERMUT,
        targetProducerId: PRODUCER_IDS.QUESO,
        targetLines: [{ packageId: "nope", units: 1 }],
      }),
    ).toThrow("Specified product packages not found in catalog");

    expect(writes).toBe(0);
    expect(storage.get(STORAGE_KEY)).toBe(before);
  });
});

describe("external payload validation", () => {
  it("drops a stored match that does not match the trade schema", () => {
    // Missing `deliveryConfirmation`: it used to load and then crash inside
    // confirmDelivery, which reads the confirmation of both parties.
    const malformed = {
      id: "match-malformed",
      requesterId: "prod-vermut",
      targetProducerId: "prod-queso",
      offeredLines: [{ packageId: legacyPackage.id, units: 1 }],
      targetLines: [{ packageId: legacyPackage.id, units: 1 }],
      papSnapshotArs: 50000,
      totalPap: 1,
      round: 0,
      status: "WAITING_DELIVERY" as const,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    storage.set(
      STORAGE_KEY,
      JSON.stringify({
        packages: [legacyPackage],
        matches: [malformed],
        papConfigArs: 50000,
      }),
    );

    const store = createBarterStore({ broadcastEnabled: false });

    // Without the schema check this match loads and then crashes inside
    // confirmDelivery, which reads the confirmation of both parties.
    expect(() =>
      store.confirmDelivery("match-malformed", PRODUCER_IDS.VERMUT),
    ).toThrow("Match match-malformed not found");

    // Only the malformed match is dropped. Packages always boot from the seed,
    // so the stored one next to it never reaches the gondola regardless of
    // whether its bytes parse.
    expect(store.getState().matches).toEqual([]);
    expect(store.getState().packages).toEqual(SEED_PACKAGES);
  });

  it("applies the readable slices of a broadcast whose match is unusable", () => {
    const store = createBarterStore({});
    const peer = peers.at(-1)!;
    const before = store.getState();

    peer.onmessage?.({
      data: {
        type: "BARTER_STATE_SYNC",
        payload: {
          packages: [{ ...legacyPackage, producerId: "prod-queso" }],
          matches: [
            {
              ...createMatch("match-malformed", "prod-vermut", "prod-queso"),
              deliveryConfirmation: undefined,
            },
          ],
          papConfigArs: 50000,
        },
      },
    });

    // The package in the message parses (and migrates), so it is applied; the
    // match stored next to it does not parse and only that one is dropped. A
    // synced message is never echoed back to the peer.
    // The package in the message is merged into the local list: it is applied,
    // and the local seeds are not dropped by the shorter peer snapshot.
    expect(store.getState().packages).toHaveLength(SEED_PACKAGES.length);
    expect(
      store.getState().packages.find((pkg) => pkg.id === legacyPackage.id)
        ?.producerId,
    ).toBe(PRODUCER_IDS.QUESO);
    expect(store.getState().matches).toEqual(before.matches);
    expect(peer.posted).toHaveLength(0);
  });

  it("loads a stored state's matches; packages always boot from the seed", () => {
    storage.set(
      STORAGE_KEY,
      JSON.stringify({
        packages: [legacyPackage],
        matches: [createMatch("m-stored", "prod-vermut", "prod-queso")],
        papConfigArs: 50000,
      }),
    );

    const state = createBarterStore({ broadcastEnabled: false }).getState();

    // The boot trusts the seed alone for the catalog: a stored package this
    // build does not print never masquerades as a product. The stored match
    // is the runtime state persistence exists to carry.
    expect(state.packages).toEqual(SEED_PACKAGES);
    expect(state.matches).toHaveLength(1);
    expect(state.matches[0].id).toBe("m-stored");
  });
});

function createMatch(
  id: string,
  requesterId: string,
  targetProducerId: string,
) {
  return {
    id,
    requesterId,
    targetProducerId,
    offeredLines: [{ packageId: legacyPackage.id, units: 1 }],
    targetLines: [{ packageId: legacyPackage.id, units: 1 }],
    papSnapshotArs: 50000,
    totalPap: 1,
    round: 0,
    status: "PENDING" as const,
    deliveryConfirmation: {
      confirmedByRequester: false,
      confirmedByTarget: false,
    },
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}
