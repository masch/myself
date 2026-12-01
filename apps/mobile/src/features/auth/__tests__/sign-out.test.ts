import { describe, expect, it } from "bun:test";
import {
  runSignOutSequence,
  type SignOutCache,
  type SignOutSequenceDeps,
} from "../sign-out";

/**
 * The outcome of one sign-out sequence.
 *
 * These cases are about what the sequence reports, not about who joined it, so they read the
 * outcome and leave the joined-ness to the cases at the bottom of this file (R1-003).
 */
const run = (deps: SignOutSequenceDeps) => runSignOutSequence(deps).outcome;

/**
 * Sign-out is a local decision first (T6c `m2`), and its outcome has to be honest (T6c
 * L31 review).
 *
 * The settings screen used to clear the React Query cache only after `await signOut()`,
 * so a sign-out that rejected skipped the clear and left the previous identity's cached
 * server state in memory. These cases pin the contract the screen relies on: the cache is
 * dropped whatever the sign-out did, the local clear and the cache drop are reported
 * separately, and a reset that failed is visible instead of being folded into a clean
 * "ok".
 */
function createCache() {
  const calls: string[] = [];
  const cache: SignOutCache = {
    async resetQueries() {
      calls.push("resetQueries");
    },
    clear() {
      calls.push("clear");
    },
  };
  return { cache, calls };
}

describe("the sign-out sequence (T6c m2, L31 review)", () => {
  it("signs out and then drops the cached server state", async () => {
    const { cache, calls } = createCache();

    const outcome = await run({
      signOut: async () => {
        calls.push("signOut");
      },
      cache,
    });

    expect(outcome).toEqual({ local: "cleared", cache: "cleared" });
    expect(calls).toEqual(["signOut", "resetQueries", "clear"]);
  });

  it("still drops the cached server state when the sign-out rejects", async () => {
    const { cache, calls } = createCache();
    const failure = new Error("keychain unavailable");

    const outcome = await run({
      signOut: async () => {
        throw failure;
      },
      cache,
    });

    // The name says which half failed: the local clear. A caller that only saw `ok: false`
    // could not tell that apart from a partial cache cleanup.
    expect(outcome).toEqual({
      local: "failed",
      localError: failure,
      cache: "cleared",
    });
    expect(calls).toEqual(["resetQueries", "clear"]);
  });

  it("drops the cached server state even when the reset itself fails, and says so", async () => {
    const calls: string[] = [];
    const resetFailure = new Error("refetch blew up");

    const outcome = await run({
      signOut: async () => {},
      cache: {
        async resetQueries() {
          calls.push("resetQueries");
          throw resetFailure;
        },
        clear() {
          calls.push("clear");
        },
      },
    });

    // `clear` is not reached through the reset: a failed refetch must not keep the
    // previous identity's cache either. The partial result is reported, not hidden: the
    // in-flight refetches were not cancelled before the cache was emptied.
    expect(outcome).toEqual({
      local: "cleared",
      cache: "partial",
      cacheError: resetFailure,
    });
    expect(calls).toEqual(["resetQueries", "clear"]);
  });
});

/**
 * The other half of a sign-out (T2, S3).
 *
 * `local: "cleared"` is a statement about this device, not about the session the server
 * holds. On the web the browser owns the cookie and no local code can clear it, so a
 * revoke that never arrived leaves the session live: the outcome has to carry that instead
 * of reading as a completed sign-out. `local` and `cache` keep the meanings they had.
 */
describe("the sign-out sequence and the server session (T2, S3)", () => {
  it("reports that the server ended the session", async () => {
    const { cache, calls } = createCache();

    const outcome = await run({
      signOut: async () => {
        calls.push("signOut");
        return { revoke: "revoked" };
      },
      cache,
    });

    expect(outcome).toEqual({
      local: "cleared",
      revoke: "revoked",
      cache: "cleared",
    });
    expect(calls).toEqual(["signOut", "resetQueries", "clear"]);
  });

  it("reports an unreachable server with its reason, and still drops the cache", async () => {
    const { cache, calls } = createCache();
    const failure = new Error("fetch failed");

    const outcome = await run({
      signOut: async () => {
        calls.push("signOut");
        return { revoke: "unreachable", revokeError: failure };
      },
      cache,
    });

    // The cache belongs to the identity that is leaving, so it is dropped either way; and
    // the local clear did happen, which is why `local` keeps its meaning instead of being
    // turned into a local failure. What is new is the third answer: the server did not end
    // the session, so nothing here may read as a completed sign-out.
    expect(outcome).toEqual({
      local: "cleared",
      revoke: "unreachable",
      revokeError: failure,
      cache: "cleared",
    });
    expect(calls).toEqual(["signOut", "resetQueries", "clear"]);
  });
});

/**
 * The whole sequence is one run, not only the transition inside it (R1-003).
 *
 * Two controls ask for a sign-out — the settings screen's and the notice's retry — and they run
 * this same sequence. The provider already answers a second press with the transition it has
 * open, but its flag drops when that transition settles, and the sequence still has the cache
 * drop to do: a press landing in that window used to open a whole second sequence. The window is
 * inside this function, so the run belongs to this function.
 */
describe("one sign-out sequence at a time (R1-003)", () => {
  /** Lets the microtasks of a started sequence run up to the point it is waiting on. */
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  /** A cache whose drop waits for the test, which is how the window is held open. */
  function createHeldCache() {
    const calls: string[] = [];
    const holds: (() => void)[] = [];
    const cache: SignOutCache = {
      resetQueries() {
        calls.push("resetQueries");
        return new Promise<void>((resolve) => {
          holds.push(resolve);
        });
      },
      clear() {
        calls.push("clear");
      },
    };
    return { cache, calls, holds };
  }

  it("answers a press that lands during the cache drop with the run already open", async () => {
    const { cache, calls, holds } = createHeldCache();
    const signOut = async () => {
      calls.push("signOut");
      return { revoke: "revoked" as const };
    };

    const first = runSignOutSequence({ signOut, cache });
    expect(first.joined).toBe(false);

    // The transition has settled and the sequence is waiting on the cache drop: exactly the
    // window the provider's own flag cannot cover, because it is down by then.
    await settle();
    expect(calls).toEqual(["signOut", "resetQueries"]);

    const second = runSignOutSequence({ signOut, cache });

    // The joiner is handed the open run: the same outcome, no second service call, and no
    // second drop of the cache.
    expect(second.joined).toBe(true);
    expect(second.outcome).toBe(first.outcome);
    expect(calls).toEqual(["signOut", "resetQueries"]);

    holds[0]();
    const outcome = await first.outcome;
    expect(outcome).toEqual({
      local: "cleared",
      revoke: "revoked",
      cache: "cleared",
    });
    expect(await second.outcome).toEqual(outcome);
    expect(calls).toEqual(["signOut", "resetQueries", "clear"]);
    expect(holds).toHaveLength(1);
  });

  it("opens a new sequence once the open one has settled", async () => {
    const { cache, calls } = createCache();
    const signOut = async () => {
      calls.push("signOut");
    };

    const first = runSignOutSequence({ signOut, cache });
    await first.outcome;

    // Joining is not a one-shot control: a press after the sequence finished is a new
    // sign-out, not a join of the finished one.
    const second = runSignOutSequence({ signOut, cache });
    expect(second.joined).toBe(false);
    await second.outcome;

    expect(calls).toEqual([
      "signOut",
      "resetQueries",
      "clear",
      "signOut",
      "resetQueries",
      "clear",
    ]);
  });

  it("does not join a sequence opened for a different transition", async () => {
    const mine = createHeldCache();
    const other = createCache();
    const signOutMine = async () => {
      mine.calls.push("signOut");
    };
    const signOutOther = async () => {
      other.calls.push("signOut");
    };

    const first = runSignOutSequence({
      signOut: signOutMine,
      cache: mine.cache,
    });
    await settle();

    // The run belongs to the transition that started it: another transition's press is its own
    // sign-out, and joining it would leave that transition with nothing to revoke or to drop.
    const second = runSignOutSequence({
      signOut: signOutOther,
      cache: other.cache,
    });
    expect(second.joined).toBe(false);
    await second.outcome;

    expect(other.calls).toEqual(["signOut", "resetQueries", "clear"]);
    expect(mine.calls).toEqual(["signOut", "resetQueries"]);

    mine.holds[0]();
    await first.outcome;
  });
});
