import { beforeEach, describe, expect, it, mock } from "bun:test";
import React from "react";
import { PRODUCER_ROLE, USER_ROLE, type TradeMatch } from "@myself/shared";
import { createHookHarness } from "@/context/__tests__/hook-harness";
import type {
  SessionService,
  SessionUser,
} from "@/infrastructure/auth/session-service";
import { getTabBadge, resetTabBadges } from "@/features/navigation/tab-badges";
import type { ForegroundSubscription } from "../trade-badge-bridge";

/**
 * The trade badge bridge: who may publish, and what it publishes (S2, T3).
 *
 * The session is the real provider, given its own service seam (`SessionProvider` already
 * takes one), so no module is replaced on its behalf. `use-barter` is replaced instead: the
 * real store is a singleton that reads `localStorage` at import, and the question this file
 * asks is whether the bridge reaches it at all, which a call counter can answer.
 *
 * The hook harness runs effects, so the publish happens here the way it does in the app: on
 * mount, after the session has resolved.
 */
const ACTIVE = "sabado";
const OTHER = "naturaleza-viva";

const barter = {
  matches: [] as TradeMatch[],
  activeProducerId: ACTIVE,
  checkExpiredMatches: mock(() => {}),
  /** How many times the bridge asked the store for its state. */
  reads: 0,
};

mock.module("../use-barter", () => ({
  useBarter: () => {
    barter.reads += 1;
    return {
      matches: barter.matches,
      activeProducerId: barter.activeProducerId,
      checkExpiredMatches: barter.checkExpiredMatches,
    };
  },
}));

mock.module("@/infrastructure/auth/session-service-instance", () => ({
  sessionService: {
    signIn: async () => null,
    signUp: async () => null,
    signOut: async () => {},
    restore: async () => ({ status: "unauthenticated" }),
  },
}));

const { SessionProvider } = await import("@/context/session-context");
const { TradeBadgeBridge } = await import("../trade-badge-bridge");

/** The session the provider restores, holding the role the case needs. */
function serviceFor(role: string): SessionService {
  const user: SessionUser = {
    id: "session-user",
    name: "Sesión",
    email: "session@example.com",
    role,
  };

  return {
    signIn: async () => user,
    signUp: async () => user,
    signOut: async () => {},
    restore: async () => ({ status: "authenticated", user }),
  };
}

function match(
  status: TradeMatch["status"],
  requesterId = ACTIVE,
  targetProducerId = OTHER,
): TradeMatch {
  return {
    id: `match-${status}-${requesterId}-${targetProducerId}`,
    requesterId,
    targetProducerId,
    papSnapshotArs: 50000,
    totalPap: 1,
    offeredLines: [],
    targetLines: [{ packageId: "cat-5", units: 1 }],
    status,
    deliveryConfirmation: {
      confirmedByRequester: false,
      confirmedByTarget: false,
    },
    expiresAt: "2030-01-01T00:00:00.000Z",
    createdAt: "2026-10-16T12:00:00.000Z",
    updatedAt: "2026-10-16T12:00:00.000Z",
  };
}

/** Renders the bridge behind a session holding `role`, and lets the restore settle. */
async function renderBridge(
  role: string,
  subscribeToForeground?: ForegroundSubscription,
) {
  const harness = createHookHarness();

  harness.render(
    <SessionProvider
      service={serviceFor(role)}
      subscribeToForeground={() => () => {}}
    >
      <TradeBadgeBridge subscribeToForeground={subscribeToForeground} />
    </SessionProvider>,
  );

  await harness.flush();

  return harness;
}

beforeEach(() => {
  resetTabBadges();
  barter.matches = [];
  barter.activeProducerId = ACTIVE;
  barter.reads = 0;
  barter.checkExpiredMatches.mockClear();
});

describe("TradeBadgeBridge", () => {
  it("publishes nothing and reads no trade state for a role the tab is hidden from", async () => {
    // Nothing about this session's barter state matters: the tab does not exist for it, so
    // the bridge must not subscribe to the store to find out what the badge would say.
    barter.matches = [match("PENDING"), match("PENDING", OTHER, ACTIVE)];

    const harness = await renderBridge(USER_ROLE);

    expect(getTabBadge("barter-inbox")).toBe(0);
    expect(barter.reads).toBe(0);
    expect(barter.checkExpiredMatches).not.toHaveBeenCalled();

    harness.unmount();
  });

  it("publishes the pending count of the active producer once admitted", async () => {
    barter.matches = [
      match("PENDING"),
      match("PENDING", OTHER, ACTIVE),
      match("ACCEPTED"),
    ];

    const harness = await renderBridge(PRODUCER_ROLE);

    expect(barter.reads).toBeGreaterThan(0);
    // The lazy sweep the gondola and the inbox mount with: stale proposals stop counting.
    expect(barter.checkExpiredMatches).toHaveBeenCalledTimes(1);
    expect(getTabBadge("barter-inbox")).toBe(2);

    harness.unmount();
  });

  it("publishes zero when the admitted producer has nothing pending", async () => {
    barter.matches = [match("COMPLETED")];

    const harness = await renderBridge(PRODUCER_ROLE);

    expect(getTabBadge("barter-inbox")).toBe(0);

    harness.unmount();
  });

  it("clears the badge when the bridge unmounts", async () => {
    barter.matches = [match("PENDING")];

    const harness = await renderBridge(PRODUCER_ROLE);
    expect(getTabBadge("barter-inbox")).toBe(1);

    harness.unmount();
    expect(getTabBadge("barter-inbox")).toBe(0);
  });

  it("sweeps again when the proposal it counts lapses, without a remount", async () => {
    // The sweep used to run on mount only, and the layout that mounts this bridge never
    // unmounts: a proposal whose TTL elapsed while the app was open kept being counted until
    // somebody reloaded it (CodeRabbit, PR review). The publisher now arms one timer for the
    // next expiry its own count can feel.
    const lapsesSoon = match("PENDING");
    lapsesSoon.expiresAt = new Date(Date.now() + 60).toISOString();
    barter.matches = [lapsesSoon];

    const harness = await renderBridge(PRODUCER_ROLE);

    expect(barter.checkExpiredMatches).toHaveBeenCalledTimes(1);
    expect(getTabBadge("barter-inbox")).toBe(1);

    // Past the proposal's expiry, with the bridge still mounted where it was.
    await new Promise((resolve) => setTimeout(resolve, 120));
    await harness.flush();

    expect(barter.checkExpiredMatches).toHaveBeenCalledTimes(2);

    harness.unmount();
  });

  it("sweeps when the app comes back to the foreground", async () => {
    // A timer does not run while the app is suspended: a phone that comes back after a
    // proposal lapsed would otherwise keep the badge it was suspended with.
    barter.matches = [match("PENDING")];

    let foreground: (() => void) | undefined;
    const subscribeToForeground: ForegroundSubscription = (onForeground) => {
      foreground = onForeground;
      return () => {};
    };

    const harness = await renderBridge(PRODUCER_ROLE, subscribeToForeground);
    expect(barter.checkExpiredMatches).toHaveBeenCalledTimes(1);

    foreground?.();

    expect(barter.checkExpiredMatches).toHaveBeenCalledTimes(2);

    harness.unmount();
  });

  it("drops its timer with the bridge instead of sweeping after it is gone", async () => {
    const lapsesSoon = match("PENDING");
    lapsesSoon.expiresAt = new Date(Date.now() + 100).toISOString();
    barter.matches = [lapsesSoon];

    const harness = await renderBridge(PRODUCER_ROLE);
    harness.unmount();

    expect(barter.checkExpiredMatches).toHaveBeenCalledTimes(1);

    await new Promise((resolve) => setTimeout(resolve, 150));
    await harness.flush();

    // A sweep from a bridge nobody renders would publish a count for a bar it no longer
    // belongs to.
    expect(barter.checkExpiredMatches).toHaveBeenCalledTimes(1);
  });
});
