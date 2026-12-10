import { describe, expect, it } from "bun:test";
import * as shared from "../index";
import {
  PROPOSAL_TTL_MS,
  TRADE_MATCH_STATUSES,
  acceptTradeInputSchema,
  createTradeProposalInputSchema,
  tradeLineSchema,
  tradeMatchSchema,
} from "../index";

const timestamps = {
  expiresAt: new Date("2026-03-02T12:00:00.000Z").toISOString(),
  createdAt: new Date("2026-03-01T12:00:00.000Z").toISOString(),
  updatedAt: new Date("2026-03-01T12:00:00.000Z").toISOString(),
};

const deliveryConfirmation = {
  confirmedByRequester: false,
  confirmedByTarget: false,
};

/** A proposal under the single-round rule: only the requested side exists. */
const pendingMatch = {
  id: "match-1",
  requesterId: "sabado",
  targetProducerId: "naturaleza-viva",
  offeredLines: [],
  targetLines: [
    { packageId: "cat-890", units: 2 },
    { packageId: "cat-2", units: 1 },
  ],
  papSnapshotArs: 50000,
  totalPap: 3,
  status: "PENDING" as const,
  deliveryConfirmation,
  ...timestamps,
};

/** The same exchange once the target accepted it with a cart of the requester's. */
const acceptedMatch = {
  ...pendingMatch,
  status: "WAITING_DELIVERY" as const,
  offeredLines: [
    { packageId: "direct-vermut-rosso-750", units: 2 },
    { packageId: "direct-vermut-blanco-750", units: 1 },
  ],
  acceptedAt: new Date("2026-03-01T18:00:00.000Z").toISOString(),
};

const issueMessages = (result: {
  success: boolean;
  error?: { issues: { message: string }[] };
}) => (result.error?.issues ?? []).map((issue) => issue.message);

describe("Single-round DPAP exchange lines", () => {
  it("exposes the proposal TTL and drops the counter-offer round limit", () => {
    expect(PROPOSAL_TTL_MS).toBe(48 * 3600 * 1000);
    expect("MAX_COUNTER_ROUNDS" in shared).toBe(false);
  });

  it("accepts a trade line with units >= 1 of an exact package", () => {
    const parsed = tradeLineSchema.safeParse({
      packageId: "direct-vermut-rosso-750",
      units: 2,
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects a trade line with units < 1", () => {
    const parsed = tradeLineSchema.safeParse({
      packageId: "direct-vermut-rosso-750",
      units: 0,
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects a trade line without a package id", () => {
    const parsed = tradeLineSchema.safeParse({ units: 1 });
    expect(parsed.success).toBe(false);
  });
});

describe("Trade statuses after the single-round change", () => {
  it("no longer carries a counter-offer status", () => {
    expect(TRADE_MATCH_STATUSES).not.toContain("COUNTER_OFFERED");
  });

  it("carries the requester withdrawal status", () => {
    expect(TRADE_MATCH_STATUSES).toContain("CANCELLED_BY_REQUESTER");
  });
});

describe("Proposal creation takes one side only", () => {
  it("accepts a proposal that only names the requested packages", () => {
    const parsed = createTradeProposalInputSchema.safeParse({
      requesterId: "sabado",
      targetProducerId: "naturaleza-viva",
      targetLines: [{ packageId: "cat-890", units: 3 }],
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects a proposal without a requested package", () => {
    const parsed = createTradeProposalInputSchema.safeParse({
      requesterId: "sabado",
      targetProducerId: "naturaleza-viva",
      targetLines: [],
    });
    expect(parsed.success).toBe(false);
  });
});

describe("Accept input carries the cart the target built", () => {
  it("accepts a cart of at least one line", () => {
    const parsed = acceptTradeInputSchema.safeParse({
      matchId: "match-1",
      producerId: "naturaleza-viva",
      offeredLines: [{ packageId: "direct-vermut-rosso-750", units: 3 }],
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects an accept without any offered line", () => {
    const parsed = acceptTradeInputSchema.safeParse({
      matchId: "match-1",
      producerId: "naturaleza-viva",
      offeredLines: [],
    });
    expect(parsed.success).toBe(false);
  });
});

describe("TradeMatch shape", () => {
  it("validates a pending proposal with an empty offered side", () => {
    const parsed = tradeMatchSchema.safeParse(pendingMatch);
    expect(parsed.success).toBe(true);
  });

  it("validates an accepted match with both sides balanced and acceptedAt", () => {
    const parsed = tradeMatchSchema.safeParse(acceptedMatch);
    expect(parsed.success).toBe(true);
  });

  it("rejects an accepted match that never got an offered cart", () => {
    const parsed = tradeMatchSchema.safeParse({
      ...acceptedMatch,
      offeredLines: [],
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects an accepted match whose sides do not balance", () => {
    const parsed = tradeMatchSchema.safeParse({
      ...acceptedMatch,
      offeredLines: [{ packageId: "direct-vermut-rosso-750", units: 2 }],
    });
    expect(parsed.success).toBe(false);
    expect(issueMessages(parsed)).toContain(
      "Los dos lados deben sumar la misma cantidad de CHAMPA",
    );
  });

  it("pins totalPap to the requested amount", () => {
    const parsed = tradeMatchSchema.safeParse({ ...pendingMatch, totalPap: 2 });
    expect(parsed.success).toBe(false);
  });

  it("rejects a counter-offer era match", () => {
    const parsed = tradeMatchSchema.safeParse({
      ...acceptedMatch,
      status: "COUNTER_OFFERED",
    });
    expect(parsed.success).toBe(false);
  });
});
