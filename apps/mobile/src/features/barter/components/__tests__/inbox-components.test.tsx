import { describe, expect, it } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import type { ProductPackage, TradeMatch } from "@myself/shared";
import { SEED_PACKAGES, SEED_PRODUCERS } from "../../barter-store";
import { offerBalanceError, type CartDraft } from "../../cart-draft";
import {
  getMatchActionAvailability,
  getOfferCandidates,
  getTradeRole,
  hasPendingActions,
  inboxEntryLabel,
  inboxEntrySubtitle,
  summarizeProducerTrades,
} from "../../inbox-utils";
import { InboxEntryRow } from "../inbox-entry-row";

const [requester, target, outsider] = SEED_PRODUCERS;

/** One package of the target's own catalog: what the requester asks for. */
const REQUESTED_PACKAGE = SEED_PACKAGES.find(
  (pkg) => pkg.producerId === target.id,
)!;
/** One package of the requester's catalog: what the target may hand over. */
const OFFERED_PACKAGE = SEED_PACKAGES.find(
  (pkg) => pkg.producerId === requester.id,
)!;

function buildMatch(overrides: Partial<TradeMatch>): TradeMatch {
  return {
    id: "match-test",
    requesterId: requester.id,
    targetProducerId: target.id,
    // A live proposal carries the requested side only: the target builds the
    // offered cart when it accepts.
    offeredLines: [],
    targetLines: [{ packageId: REQUESTED_PACKAGE.id, units: 1 }],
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

/** A match whose two carts sum the same amount, as an accepted one does. */
function buildAcceptedMatch(overrides: Partial<TradeMatch>): TradeMatch {
  return buildMatch({
    offeredLines: [{ packageId: OFFERED_PACKAGE.id, units: 1 }],
    ...overrides,
  });
}

describe("Barter Inbox: role resolution", () => {
  it("resolves the active producer as target of an incoming match", () => {
    const match = buildMatch({});
    expect(getTradeRole(match, target.id)).toBe("target");
  });

  it("resolves the active producer as requester of an outgoing match", () => {
    const match = buildMatch({});
    expect(getTradeRole(match, requester.id)).toBe("requester");
  });

  it("returns null when the active producer is not a party", () => {
    const match = buildMatch({});
    expect(getTradeRole(match, outsider.id)).toBeNull();
  });
});

describe("Barter Inbox: action availability", () => {
  it("target of a PENDING match can accept or reject it", () => {
    const actions = getMatchActionAvailability("PENDING", "target");
    expect(actions.canAccept).toBe(true);
    expect(actions.canReject).toBe(true);
    expect(actions.canWithdraw).toBe(false);
    expect(actions.awaitingResponseFrom).toBeNull();
  });

  it("requester of a PENDING match waits for the target and may withdraw", () => {
    const actions = getMatchActionAvailability("PENDING", "requester");
    expect(actions.canAccept).toBe(false);
    expect(actions.canReject).toBe(false);
    expect(actions.canWithdraw).toBe(true);
    expect(actions.awaitingResponseFrom).toBe("target");
  });

  it("offers no proposal actions once the trade is WAITING_DELIVERY", () => {
    for (const role of ["requester", "target"] as const) {
      const actions = getMatchActionAvailability("WAITING_DELIVERY", role);
      expect(actions.canAccept).toBe(false);
      expect(actions.canReject).toBe(false);
      expect(actions.canWithdraw).toBe(false);
      expect(actions.awaitingResponseFrom).toBeNull();
    }
  });

  it("offers no actions on terminal statuses, withdrawn included", () => {
    const terminals = [
      "COMPLETED",
      "REJECTED",
      "EXPIRED",
      "CANCELLED_INSUFFICIENT_STOCK",
      "CANCELLED_BY_PRODUCER",
      "CANCELLED_BY_REQUESTER",
    ] as const;
    for (const status of terminals) {
      for (const role of ["requester", "target"] as const) {
        const actions = getMatchActionAvailability(status, role);
        expect(actions.canAccept).toBe(false);
        expect(actions.canReject).toBe(false);
        expect(actions.canWithdraw).toBe(false);
      }
    }
  });
});

describe("Barter Inbox: offer candidates", () => {
  it("offers only the requester's own catalog", () => {
    const match = buildMatch({});
    const candidates = getOfferCandidates(SEED_PACKAGES, match);

    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates.every((p) => p.producerId === match.requesterId)).toBe(
      true,
    );
  });

  it("never offers the target's own packages", () => {
    const match = buildMatch({});
    const candidates = getOfferCandidates(SEED_PACKAGES, match);

    expect(
      candidates.some((p) => p.producerId === match.targetProducerId),
    ).toBe(false);
  });

  it("excludes out-of-stock packages", () => {
    const packages: ProductPackage[] = SEED_PACKAGES.map((p) =>
      p.id === OFFERED_PACKAGE.id ? { ...p, stockUnits: 0 } : p,
    );
    const candidates = getOfferCandidates(packages, buildMatch({}));

    expect(candidates.some((p) => p.id === OFFERED_PACKAGE.id)).toBe(false);
  });

  it("excludes packages that are not worth exactly 1 PAP", () => {
    const packages: ProductPackage[] = SEED_PACKAGES.map((p) =>
      p.id === OFFERED_PACKAGE.id ? { ...p, papValue: 2 } : p,
    );
    const candidates = getOfferCandidates(packages, buildMatch({}));

    expect(candidates.some((p) => p.id === OFFERED_PACKAGE.id)).toBe(false);
  });

  it("returns empty when the requester ships nothing in this catalog", () => {
    // Every printed producer owns catalog packages in this seed, so the
    // requester's packages are filtered out: a producer that ships nothing in
    // this catalog has nothing to build an offer from.
    const packages = SEED_PACKAGES.filter(
      (pkg) => pkg.producerId !== outsider.id,
    );
    const match = buildMatch({ requesterId: outsider.id });
    const candidates = getOfferCandidates(packages, match);

    expect(candidates).toEqual([]);
  });
});

describe("Barter Inbox: the offer builder's submit gate", () => {
  it("refuses an unbalanced offer with the store's own message", () => {
    // The requester asks for 3 PAP: a 2-PAP cart cannot be accepted.
    const draft: CartDraft = {
      lines: [{ packageId: OFFERED_PACKAGE.id, units: 2 }],
    };

    expect(offerBalanceError(draft, 3)).toBe(
      "Los dos lados deben sumar la misma cantidad de PAP",
    );
  });

  it("refuses an empty offer", () => {
    expect(offerBalanceError({ lines: [] }, 3)).toMatch(/al menos/i);
  });

  it("accepts a cart that sums the requested total", () => {
    const otherOfferedPackage = SEED_PACKAGES.filter(
      (pkg) => pkg.producerId === requester.id && pkg.id !== OFFERED_PACKAGE.id,
    )[0]!;
    const draft: CartDraft = {
      lines: [
        { packageId: OFFERED_PACKAGE.id, units: 2 },
        { packageId: otherOfferedPackage.id, units: 1 },
      ],
    };

    expect(offerBalanceError(draft, 3)).toBeNull();
  });
});

describe("Barter inbox: what each producer still has on its plate", () => {
  it("counts a live proposal on both sides: the target answers it", () => {
    const summary = summarizeProducerTrades([buildMatch({})]);

    expect(summary[target.id].awaitingReply).toBe(1);
  });

  it("counts an accepted trade as coordination owed by both sides", () => {
    const summary = summarizeProducerTrades([
      buildAcceptedMatch({ status: "ACCEPTED" }),
    ]);

    expect(summary[requester.id].toCoordinate).toBe(1);
    expect(summary[target.id].toCoordinate).toBe(1);
    expect(summary[requester.id].awaitingReply).toBe(0);
  });

  it("counts a delivery confirmation only for the side that has not given it", () => {
    const waitingOnTarget = buildAcceptedMatch({
      status: "WAITING_DELIVERY",
      deliveryConfirmation: {
        confirmedByRequester: true,
        confirmedByTarget: false,
      },
    });

    const summary = summarizeProducerTrades([waitingOnTarget]);

    expect(summary[target.id].toConfirm).toBe(1);
    // The requester already confirmed, so it has nothing outstanding at all and
    // no entry — the map only carries producers with something to say.
    expect(summary[requester.id]).toBeUndefined();
  });

  it("counts a completed trade for both parties and nothing else", () => {
    const summary = summarizeProducerTrades([
      buildAcceptedMatch({ status: "COMPLETED" }),
    ]);

    expect(summary[requester.id]).toEqual({
      awaitingReply: 0,
      toCoordinate: 0,
      toConfirm: 0,
      completed: 1,
    });
    expect(summary[target.id].completed).toBe(1);
  });

  it("counts nothing for a trade that died before delivery", () => {
    for (const status of [
      "REJECTED",
      "EXPIRED",
      "CANCELLED_INSUFFICIENT_STOCK",
      "CANCELLED_BY_PRODUCER",
      "CANCELLED_BY_REQUESTER",
    ] as const) {
      expect(summarizeProducerTrades([buildMatch({ status })])).toEqual({});
    }
  });

  it("never counts a producer that is not a party to the trade", () => {
    const summary = summarizeProducerTrades([
      buildAcceptedMatch({ status: "ACCEPTED" }),
      buildAcceptedMatch({ id: "m-2", status: "COMPLETED" }),
    ]);

    expect(summary[outsider.id]).toBeUndefined();
    expect(Object.keys(summary)).toHaveLength(2);
  });
});

describe("Barter inbox: does this producer have something to do?", () => {
  it("says no when there is no summary at all", () => {
    // Most of the 158 producers have no trade history and no pending trade.
    expect(hasPendingActions(undefined)).toBe(false);
  });

  it("says yes for every stage that still needs this producer", () => {
    for (const stage of [
      "awaitingReply",
      "toCoordinate",
      "toConfirm",
    ] as const) {
      expect(
        hasPendingActions({
          awaitingReply: 0,
          toCoordinate: 0,
          toConfirm: 0,
          completed: 0,
          [stage]: 1,
        }),
      ).toBe(true);
    }
  });

  it("says no when the only thing left is a finished trade", () => {
    // History is not an action: a producer with completed trades and nothing
    // pending has nothing to do.
    expect(
      hasPendingActions({
        awaitingReply: 0,
        toCoordinate: 0,
        toConfirm: 0,
        completed: 3,
      }),
    ).toBe(false);
  });
});

describe("Inbox entry row: the count says what it means", () => {
  it("names the queue when one proposal waits and when several do", () => {
    expect(inboxEntrySubtitle(0)).toBeNull();
    expect(inboxEntrySubtitle(1)).toBe("1 trueque espera tu respuesta");
    expect(inboxEntrySubtitle(3)).toBe("3 trueques esperan tu respuesta");
  });

  it("carries the reason in its accessible name, not only the destination", () => {
    expect(inboxEntryLabel(0)).toBe("Bandeja de Trueques");
    expect(inboxEntryLabel(2)).toBe(
      "Bandeja de Trueques. 2 trueques esperan tu respuesta",
    );
  });

  it("renders the count and its reason, and stays quiet with nothing pending", () => {
    const waiting = renderToString(
      <InboxEntryRow awaitingCount={1} onPress={() => {}} />,
    );
    expect(waiting).toContain("Bandeja de Trueques");
    expect(waiting).toContain("1 trueque espera tu respuesta");

    const empty = renderToString(
      <InboxEntryRow awaitingCount={0} onPress={() => {}} />,
    );
    expect(empty).toContain("Bandeja de Trueques");
    expect(empty).not.toContain("espera tu respuesta");
  });
});

describe("Inbox entry row: the rendered row carries its role and reason", () => {
  it("announces a button with the count in its name, and a plain name when idle", () => {
    const waiting = renderToString(
      <InboxEntryRow awaitingCount={2} onPress={() => {}} />,
    );
    expect(waiting).toContain('role="button"');
    expect(waiting).toContain(
      'aria-label="Bandeja de Trueques. 2 trueques esperan tu respuesta"',
    );

    const idle = renderToString(
      <InboxEntryRow awaitingCount={0} onPress={() => {}} />,
    );
    expect(idle).toContain('aria-label="Bandeja de Trueques"');
  });
});
