import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from "bun:test";
import type { ProductPackage, TradeMatch } from "@myself/shared";
import {
  createBarterStore,
  PRODUCER_IDS,
  SEED_PACKAGES,
  SEED_PRODUCERS,
  primaryOfferedPackageId,
} from "../barter-store";
import { installFakeWindow, restoreFakeWindow } from "./fake-window";
import { FIXTURE_PACKAGES } from "./fixture-packages";

/**
 * Review-hardening guards for the barter store: actor/ownership, the 1:1 PAP
 * rule and the TTL on the transition itself.
 *
 * The store runs in its browser shape here (stubbed `window`, `localStorage`
 * and `BroadcastChannel`) so a refused command can be proven to write nothing:
 * no state, no persisted bytes, no broadcast.
 */

/** A printed producer that is not a party to any match built here. */
const OUTSIDER_ID = "granja-nova";

const VERMUT_PACK = "pkg-fixture-vermut-pack4";
const VERMUT_MIEL = "pkg-fixture-vermut-miel";
const QUESO_GOUDA = "pkg-fixture-queso-gouda";
const QUESO_PROVOLETA = "pkg-fixture-queso-provoleta";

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

function seedStore() {
  const store = createBarterStore({
    initialProducers: SEED_PRODUCERS,
    initialPackages: [...FIXTURE_PACKAGES, ...SEED_PACKAGES],
    initialMatches: [],
  });
  const peer = peers.at(-1)!;
  return { store, peer };
}

/** One proposal of one target unit, made by Vermut Sabado. */
function propose(store: ReturnType<typeof createBarterStore>) {
  return store.createTradeProposal({
    requesterId: PRODUCER_IDS.VERMUT,
    targetProducerId: PRODUCER_IDS.QUESO,
    targetLines: [{ packageId: QUESO_GOUDA, units: 1 }],
  });
}

/** The accept the target of `propose` would send. */
function accept(store: ReturnType<typeof createBarterStore>, matchId: string) {
  return store.acceptTradeMatch({
    matchId,
    producerId: PRODUCER_IDS.QUESO,
    offeredLines: [{ packageId: VERMUT_PACK, units: 1 }],
  });
}

function stockOf(
  store: ReturnType<typeof createBarterStore>,
  packageId: string,
): number {
  return store.getState().packages.find((pkg) => pkg.id === packageId)!
    .stockUnits;
}

/** A 2 PAP package owned by the same producer as `SEED_PACKAGES[0]`. */
const TWO_PAP_PACKAGE: ProductPackage = {
  ...FIXTURE_PACKAGES[0],
  id: "pkg-vermut-2pap",
  title: "Pack 8 Botellas Vermut Rosso 750ml",
  priceArs: 100000,
  papValue: 2,
};

function buildMatch(overrides: Partial<TradeMatch> = {}): TradeMatch {
  return {
    id: "match-hardening",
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
    expiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("Barter store: actor & ownership guards", () => {
  it("rejects an accept whose offered package belongs to another producer", () => {
    const { store, peer } = seedStore();
    const match = propose(store);
    writes = 0;
    const broadcastsBefore = peer.posted.length;

    // 1 PAP against 1 PAP balances, so only the ownership rule can refuse it.
    expect(() =>
      store.acceptTradeMatch({
        matchId: match.id,
        producerId: PRODUCER_IDS.QUESO,
        offeredLines: [{ packageId: QUESO_PROVOLETA, units: 1 }],
      }),
    ).toThrow("Offered package must belong to the requesting producer");

    expect(store.getState().matches[0]).toEqual(match);
    expect(writes).toBe(0);
    expect(peer.posted.length).toBe(broadcastsBefore);
  });

  it("rejects a proposal whose target package belongs to another producer", () => {
    const { store, peer } = seedStore();
    writes = 0;

    expect(() =>
      store.createTradeProposal({
        requesterId: PRODUCER_IDS.VERMUT,
        targetProducerId: PRODUCER_IDS.QUESO,
        targetLines: [{ packageId: VERMUT_MIEL, units: 1 }],
      }),
    ).toThrow("Target package must belong to the target producer");

    expect(store.getState().matches).toEqual([]);
    expect(writes).toBe(0);
    expect(peer.posted).toHaveLength(0);
  });

  it("rejects a proposal a producer makes to itself", () => {
    const { store, peer } = seedStore();
    writes = 0;

    expect(() =>
      store.createTradeProposal({
        requesterId: PRODUCER_IDS.VERMUT,
        targetProducerId: PRODUCER_IDS.VERMUT,
        targetLines: [{ packageId: VERMUT_MIEL, units: 1 }],
      }),
    ).toThrow("A producer cannot trade with itself");

    expect(store.getState().matches).toEqual([]);
    expect(writes).toBe(0);
    expect(peer.posted).toHaveLength(0);
  });

  it("rejects a withdrawal from a producer that is not the requester", () => {
    const { store, peer } = seedStore();
    const match = propose(store);
    writes = 0;
    const broadcastsBefore = peer.posted.length;

    expect(() => store.withdrawTradeProposal(match.id, OUTSIDER_ID)).toThrow(
      "Only the requesting producer can withdraw this proposal",
    );

    expect(store.getState().matches[0]).toEqual(match);
    expect(writes).toBe(0);
    expect(peer.posted.length).toBe(broadcastsBefore);
  });

  it("rejects a cancellation from a producer that is not party to the trade", () => {
    const { store, peer } = seedStore();
    const match = propose(store);
    accept(store, match.id);
    const accepted = store.getState().matches[0];
    const stockAfterAccept = store
      .getState()
      .packages.map((pkg) => pkg.stockUnits);
    writes = 0;
    const broadcastsBefore = peer.posted.length;

    expect(() => store.cancelTradeMatch(match.id, OUTSIDER_ID)).toThrow(
      "Producer not party to this trade",
    );

    expect(store.getState().matches[0]).toEqual(accepted);
    expect(store.getState().packages.map((pkg) => pkg.stockUnits)).toEqual(
      stockAfterAccept,
    );
    expect(stockOf(store, VERMUT_PACK)).toBe(
      FIXTURE_PACKAGES[0].stockUnits - 1,
    );
    expect(writes).toBe(0);
    expect(peer.posted.length).toBe(broadcastsBefore);
  });

  it("rejects a rejection from a producer that is not party to the trade", () => {
    const { store, peer } = seedStore();
    const match = propose(store);
    const pending = store.getState().matches[0];
    writes = 0;
    const broadcastsBefore = peer.posted.length;

    expect(() => store.rejectTradeMatch(match.id, OUTSIDER_ID)).toThrow(
      "Producer not party to this trade",
    );

    expect(store.getState().matches[0]).toEqual(pending);
    expect(store.getState().packages).toEqual([
      ...FIXTURE_PACKAGES,
      ...SEED_PACKAGES,
    ]);
    expect(writes).toBe(0);
    expect(peer.posted.length).toBe(broadcastsBefore);
  });

  it("still lets either party reject a pending proposal", () => {
    const { store } = seedStore();

    // The requester rejects the proposal it sent...
    const asRequester = propose(store);
    // ...and the target rejects the one it received. The store guard is
    // party-only: it is broader than the inbox's role/status matrix in
    // `inbox-utils`, which only offers the action on the party's turn, so the
    // fix must not narrow rejection to a single side.
    const asTarget = store.createTradeProposal({
      requesterId: PRODUCER_IDS.QUESO,
      targetProducerId: PRODUCER_IDS.VERMUT,
      targetLines: [{ packageId: VERMUT_PACK, units: 1 }],
    });

    expect(
      store.rejectTradeMatch(asRequester.id, PRODUCER_IDS.VERMUT).status,
    ).toBe("REJECTED");
    expect(
      store.rejectTradeMatch(asTarget.id, PRODUCER_IDS.VERMUT).status,
    ).toBe("REJECTED");
  });
});

describe("Barter store: the 1:1 PAP rule", () => {
  it("rejects a requested package that is not worth exactly 1 PAP", () => {
    const store = createBarterStore({
      initialProducers: SEED_PRODUCERS,
      initialPackages: [...FIXTURE_PACKAGES, ...SEED_PACKAGES, TWO_PAP_PACKAGE],
      broadcastEnabled: false,
    });
    writes = 0;

    expect(() =>
      store.createTradeProposal({
        requesterId: PRODUCER_IDS.QUESO,
        targetProducerId: PRODUCER_IDS.VERMUT,
        targetLines: [{ packageId: TWO_PAP_PACKAGE.id, units: 1 }],
      }),
    ).toThrow(
      `Trade packages must be priced at exactly 1 CHAMPA: ${TWO_PAP_PACKAGE.id} carries 2 CHAMPA`,
    );

    expect(store.getState().matches).toEqual([]);
    expect(writes).toBe(0);
  });

  it("rejects an offered package that is not worth exactly 1 PAP", () => {
    const store = createBarterStore({
      initialProducers: SEED_PRODUCERS,
      initialPackages: [...FIXTURE_PACKAGES, ...SEED_PACKAGES, TWO_PAP_PACKAGE],
      broadcastEnabled: false,
    });
    const match = propose(store);
    writes = 0;

    expect(() =>
      store.acceptTradeMatch({
        matchId: match.id,
        producerId: PRODUCER_IDS.QUESO,
        offeredLines: [{ packageId: TWO_PAP_PACKAGE.id, units: 1 }],
      }),
    ).toThrow(
      `Trade packages must be priced at exactly 1 CHAMPA: ${TWO_PAP_PACKAGE.id} carries 2 CHAMPA`,
    );

    expect(store.getState().matches[0]).toEqual(match);
    expect(writes).toBe(0);
  });
});

describe("Barter store: TTL on the transition", () => {
  function expiredStore() {
    const expired = buildMatch({
      id: "match-expired",
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const store = createBarterStore({
      initialProducers: SEED_PRODUCERS,
      initialPackages: [...FIXTURE_PACKAGES, ...SEED_PACKAGES],
      initialMatches: [expired],
      broadcastEnabled: false,
    });
    return { store, expired };
  }

  it("refuses every pre-completion command on a proposal whose TTL elapsed", () => {
    const { store, expired } = expiredStore();
    writes = 0;
    const message = `Trade proposal expired at ${expired.expiresAt}`;

    expect(() =>
      store.acceptTradeMatch({
        matchId: expired.id,
        producerId: PRODUCER_IDS.QUESO,
        offeredLines: [{ packageId: VERMUT_MIEL, units: 1 }],
      }),
    ).toThrow(message);
    expect(() =>
      store.rejectTradeMatch(expired.id, PRODUCER_IDS.VERMUT),
    ).toThrow(message);

    expect(store.getState().matches[0]).toEqual(expired);
    expect(store.getState().packages).toEqual([
      ...FIXTURE_PACKAGES,
      ...SEED_PACKAGES,
    ]);
    expect(writes).toBe(0);
  });
});

describe("Barter store: existing behaviour preserved", () => {
  it("still accepts a fresh proposal and lets a party cancel it with a stock rollback", () => {
    const { store, peer } = seedStore();
    const match = propose(store);

    const accepted = accept(store, match.id);
    expect(accepted.status).toBe("WAITING_DELIVERY");
    expect(stockOf(store, VERMUT_PACK)).toBe(
      FIXTURE_PACKAGES[0].stockUnits - 1,
    );

    const cancelled = store.cancelTradeMatch(match.id, PRODUCER_IDS.QUESO);
    expect(cancelled.status).toBe("CANCELLED_BY_PRODUCER");
    expect(stockOf(store, VERMUT_PACK)).toBe(FIXTURE_PACKAGES[0].stockUnits);
    expect(writes).toBeGreaterThan(0);
    expect(peer.posted.length).toBeGreaterThan(0);
  });

  it("still accepts an offer built from the requester's own catalog", () => {
    const { store } = seedStore();
    const match = propose(store);

    const accepted = store.acceptTradeMatch({
      matchId: match.id,
      producerId: PRODUCER_IDS.QUESO,
      offeredLines: [{ packageId: VERMUT_MIEL, units: 1 }],
    });

    expect(accepted.status).toBe("WAITING_DELIVERY");
    expect(primaryOfferedPackageId(accepted)).toBe(VERMUT_MIEL);
    expect(stockOf(store, VERMUT_MIEL)).toBe(
      FIXTURE_PACKAGES[1].stockUnits - 1,
    );
  });
});

describe("The accept payload is validated, never trusted (S10)", () => {
  it("refuses a fractional cart before it can consume half units", () => {
    const { store } = seedStore();
    const match = propose(store);
    const offeredStock = stockOf(store, VERMUT_PACK);

    expect(() =>
      store.acceptTradeMatch({
        matchId: match.id,
        producerId: PRODUCER_IDS.QUESO,
        offeredLines: [{ packageId: VERMUT_PACK, units: 1.5 }],
      }),
    ).toThrow(/whole CHAMPA units/);

    // Nothing moved and the proposal is still answerable: a fractional line
    // used to leave stock at half units and a match that no longer parsed.
    expect(stockOf(store, VERMUT_PACK)).toBe(offeredStock);
    expect(
      store.getState().matches.find((m) => m.id === match.id)!.status,
    ).toBe("PENDING");
  });
});
