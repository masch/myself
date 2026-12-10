import { describe, expect, it } from "bun:test";
import type { TradeMatch } from "@myself/shared";
import { nextPendingExpiryAt } from "../barter-selectors";
import type { BarterState } from "../barter-store";

/**
 * When the Trueques badge can change on its own.
 *
 * The bridge publishes `countPendingTrades` and sweeps once on mount, so a proposal that
 * lapses while the publisher stays mounted kept being counted (CodeRabbit, PR review). The
 * publisher needs the *next* moment its own number can move; that moment is the earliest
 * `expiresAt` among the proposals it is counting, and nothing else.
 *
 * `now` is a parameter so the rule is testable without waiting: the selector answers in
 * epoch milliseconds, the same value `Date.now()` returns.
 */

const ACTIVE = "sabado";
const OTHER = "naturaleza-viva";
const NOW = Date.parse("2026-10-20T12:00:00.000Z");

function match(
  overrides: Partial<TradeMatch> = {},
  requesterId = ACTIVE,
  targetProducerId = OTHER,
): TradeMatch {
  return {
    id: `match-${requesterId}-${targetProducerId}-${overrides.expiresAt ?? ""}`,
    requesterId,
    targetProducerId,
    papSnapshotArs: 50000,
    totalPap: 1,
    offeredLines: [],
    targetLines: [{ packageId: "cat-5", units: 1 }],
    status: "PENDING",
    deliveryConfirmation: {
      confirmedByRequester: false,
      confirmedByTarget: false,
    },
    expiresAt: "2026-10-21T12:00:00.000Z",
    createdAt: "2026-10-16T12:00:00.000Z",
    updatedAt: "2026-10-16T12:00:00.000Z",
    ...overrides,
  };
}

function state(
  matches: TradeMatch[],
  activeProducerId: string = ACTIVE,
): Pick<BarterState, "matches" | "activeProducerId"> {
  return { matches, activeProducerId };
}

describe("nextPendingExpiryAt", () => {
  it("names the earliest expiry among the proposals it is counting", () => {
    const later = match({ expiresAt: "2026-10-30T00:00:00.000Z" });
    const sooner = match({ expiresAt: "2026-10-20T18:00:00.000Z" });

    expect(nextPendingExpiryAt(state([later, sooner]), NOW)).toBe(
      Date.parse("2026-10-20T18:00:00.000Z"),
    );
  });

  it("counts a proposal sent as well as one received", () => {
    // Both directions are pending for this producer, so both are on the badge.
    const sent = match(
      { expiresAt: "2026-10-22T00:00:00.000Z" },
      ACTIVE,
      OTHER,
    );
    const received = match(
      { expiresAt: "2026-10-25T00:00:00.000Z" },
      OTHER,
      ACTIVE,
    );

    expect(nextPendingExpiryAt(state([sent, received]), NOW)).toBe(
      Date.parse("2026-10-22T00:00:00.000Z"),
    );
  });

  it("ignores a proposal the badge is not counting", () => {
    const closed = match({
      status: "ACCEPTED",
      expiresAt: "2026-10-20T13:00:00.000Z",
    });
    const someoneElses = match(
      { expiresAt: "2026-10-20T14:00:00.000Z" },
      OTHER,
      "colmenas-del-sol",
    );
    const counted = match({ expiresAt: "2026-10-28T00:00:00.000Z" });

    expect(
      nextPendingExpiryAt(state([closed, someoneElses, counted]), NOW),
    ).toBe(Date.parse("2026-10-28T00:00:00.000Z"));
  });

  it("has nothing to schedule when no producer is active", () => {
    // The count is zero for the same reason, so there is nothing to wake up for.
    expect(nextPendingExpiryAt(state([match()], ""), NOW)).toBeUndefined();
  });

  it("has nothing to schedule when no proposal is pending", () => {
    expect(nextPendingExpiryAt(state([]), NOW)).toBeUndefined();
    expect(
      nextPendingExpiryAt(state([match({ status: "REJECTED" })]), NOW),
    ).toBeUndefined();
  });

  it("names only an expiry still ahead of `now`", () => {
    // A lapsed proposal is the mount sweep's job, not a countdown: scheduling it would
    // fire immediately, and the sweep is what closes it.
    const lapsed = match({ expiresAt: "2026-10-20T11:59:59.000Z" });
    const ahead = match({ expiresAt: "2026-10-20T12:00:01.000Z" });

    expect(nextPendingExpiryAt(state([lapsed]), NOW)).toBeUndefined();
    expect(nextPendingExpiryAt(state([lapsed, ahead]), NOW)).toBe(
      Date.parse("2026-10-20T12:00:01.000Z"),
    );
  });

  it("treats an unreadable expiry as no countdown at all", () => {
    // Stored bytes come from another build; a timer cannot be scheduled for `NaN`.
    for (const expiresAt of ["", "not-a-date", "2030-13-45T99:99:99.000Z"]) {
      expect(
        `${expiresAt}:${nextPendingExpiryAt(state([match({ expiresAt })]), NOW)}`,
      ).toBe(`${expiresAt}:undefined`);
    }
  });
});
