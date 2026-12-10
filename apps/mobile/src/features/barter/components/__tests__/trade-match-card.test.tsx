import { describe, expect, it } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import type { TradeMatch } from "@myself/shared";
import { SEED_PACKAGES, SEED_PRODUCERS } from "../../barter-store";
import { TradeMatchCard } from "../trade-match-card";

/**
 * The card is presentational, so it is pinned through `renderToString`: what it
 * shows per role and per status is the whole contract, and the counters it
 * renders are the ones a producer acts on.
 */

const noop = () => {};
const [requester, target] = SEED_PRODUCERS;
const ofTarget = SEED_PACKAGES.filter((pkg) => pkg.producerId === target.id);
const ofRequester = SEED_PACKAGES.filter(
  (pkg) => pkg.producerId === requester.id,
);

/** React's node-boundary comments removed, so a count of rows is a count. */
const text = (html: string) => html.replaceAll("<!-- -->", "");
const rows = (html: string) => text(html).split("×").length - 1;

const base = {
  id: "m",
  requesterId: requester.id,
  targetProducerId: target.id,
  offeredLines: [],
  targetLines: [{ packageId: ofTarget[0].id, units: 1 }],
  papSnapshotArs: 50000,
  totalPap: 1,
  status: "PENDING",
  deliveryConfirmation: {
    confirmedByRequester: false,
    confirmedByTarget: false,
  },
  expiresAt: new Date("2030-01-02T10:30:00.000Z").toISOString(),
  createdAt: new Date("2030-01-01T10:30:00.000Z").toISOString(),
  updatedAt: new Date("2030-01-01T10:30:00.000Z").toISOString(),
} as unknown as TradeMatch;

const card = (match: TradeMatch, role: "requester" | "target") =>
  text(
    renderToString(
      <TradeMatchCard
        match={match}
        role={role}
        otherProducer={role === "target" ? requester : target}
        packages={SEED_PACKAGES}
        onAccept={noop}
        onReject={noop}
        onWithdraw={noop}
        onOpenTrade={noop}
      />,
    ),
  );

describe("TradeMatchCard reads every cart as rows (S1, S9, S12)", () => {
  it("gives each requested package its own row and hides the unbuilt side", () => {
    const html = card(
      {
        ...base,
        targetLines: [
          { packageId: ofTarget[0].id, units: 2 },
          { packageId: ofTarget[1].id, units: 1 },
        ],
        totalPap: 3,
      } as TradeMatch,
      "target",
    );

    expect(html).toContain("PIDEN DE VOS");
    expect(html).not.toContain("TE OFRECEN");
    expect(html).not.toContain("⇄");
    expect(rows(html)).toBe(2);
  });

  it("shows both accepted carts under a PAP total, with no ARS snapshot", () => {
    const html = card(
      {
        ...base,
        status: "ACCEPTED",
        offeredLines: [
          { packageId: ofRequester[0].id, units: 1 },
          { packageId: ofRequester[1].id, units: 1 },
        ],
        targetLines: [
          { packageId: ofTarget[0].id, units: 1 },
          { packageId: ofTarget[1].id, units: 1 },
        ],
        totalPap: 2,
      } as TradeMatch,
      "target",
    );

    expect(html).toContain("TE OFRECEN");
    expect(html).toContain("⇄");
    expect(rows(html)).toBe(4);
    expect(html).toContain("2 CHAMPA");
    expect(html).not.toContain("$");
  });

  it("keeps the expiry on a live proposal only", () => {
    expect(card(base, "target")).toContain("Vence");
    expect(
      card(
        {
          ...base,
          status: "WAITING_DELIVERY",
          offeredLines: [{ packageId: ofRequester[0].id, units: 1 }],
        } as TradeMatch,
        "target",
      ),
    ).not.toContain("Vence");
  });

  it("offers each side only its own action (S4, S7)", () => {
    const asTarget = card(base, "target");
    expect(asTarget).toContain("Revisar propuesta");
    expect(asTarget).not.toContain("Retirar propuesta");

    const asRequester = card(base, "requester");
    expect(asRequester).toContain("Retirar propuesta");
    expect(asRequester).not.toContain("Revisar propuesta");

    expect(
      card(
        { ...base, status: "CANCELLED_BY_REQUESTER" } as TradeMatch,
        "target",
      ),
    ).not.toContain("Rechazar");
  });
});
