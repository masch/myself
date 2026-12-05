import { describe, expect, it, mock } from "bun:test";
import React from "react";
import { dictionaryFor } from "@/i18n/dictionary";
import { deriveSessionGate } from "../session-gate";
import { createHookHarness } from "./hook-harness";
import type {
  SessionRestore,
  SessionRevoke,
  SessionService,
  SessionUser,
} from "@/infrastructure/auth/session-service";

/**
 * The session provider's runtime (T6c `M3`).
 *
 * The provider is what decides whether the launch is `loading`, authenticated, signed out
 * or waiting for a retry, and until T6c only the pure gate derivation and one browser
 * route covered it. These tests drive the real component through the `service` prop: the
 * harness renders it (running its effects, which a server render never does) and the
 * assertions read the context value a real consumer gets.
 *
 * `session-service-instance` is mocked because the real module binds the platform token
 * store (`expo-secure-store`), which has no implementation in the test runtime and is not
 * part of what these tests are about.
 */
mock.module("@/infrastructure/auth/session-service-instance", () => ({
  sessionService: {
    signIn: async () => null,
    signUp: async () => null,
    signOut: async () => {},
    restore: async () => ({ status: "unauthenticated" }),
  },
}));

const { SessionProvider, restoreProblemDescription, useSession } =
  await import("../session-context");
type SessionContextValue = ReturnType<typeof useSession>;

const USER: SessionUser = {
  id: "e0000000-0000-4000-8000-000000000001",
  name: "My self",
  email: "myself@example.com",
  role: "user",
};

interface PendingRestore {
  resolve: (outcome: SessionRestore) => void;
  reject: (error: Error) => void;
}

interface PendingAuth {
  resolve: (user: SessionUser) => void;
  reject: (error: Error) => void;
}

interface PendingSignOut {
  resolve: (outcome: SessionRevoke | void) => void;
  reject: (error: Error) => void;
}

/**
 * A service whose `restore()` never answers on its own, so each test chooses the outcome
 * the launch sees. `signOut` can be made to reject without touching `restore`, and it can
 * be scripted to report what the server half did (`signOutRevokes`, T2).
 *
 * `holdAuth` makes `signIn` and `signUp` wait for the test too, which is what lets two
 * auth transitions be in flight at the same time (T1, S1). `holdSignOut` does the same for
 * `signOut`, whose server half waits for a revoke deadline: it is what lets a sign-in start
 * while a sign-out is still open (S1).
 */
function createControlledService(
  options: {
    signOutRejects?: boolean;
    signOutRevokes?: (SessionRevoke | void)[];
    holdAuth?: boolean;
    holdSignOut?: boolean;
  } = {},
) {
  const calls = { restore: 0, signOut: 0 };
  const revokes = [...(options.signOutRevokes ?? [])];
  const pendingRestores: PendingRestore[] = [];
  const pendingAuth: PendingAuth[] = [];
  const pendingSignOut: PendingSignOut[] = [];

  /** An auth operation that answers with `USER` at once, or when the test releases it. */
  function authenticate(): Promise<SessionUser> {
    if (!options.holdAuth) return Promise.resolve(USER);
    return new Promise<SessionUser>((resolve, reject) => {
      pendingAuth.push({ resolve, reject });
    });
  }

  const service: SessionService = {
    signIn() {
      return authenticate();
    },
    signUp() {
      return authenticate();
    },
    signOut() {
      calls.signOut += 1;
      if (options.signOutRejects) {
        return Promise.reject(new Error("keychain unavailable"));
      }
      if (options.holdSignOut) {
        return new Promise<SessionRevoke | void>((resolve, reject) => {
          pendingSignOut.push({ resolve, reject });
        });
      }
      return Promise.resolve(revokes.shift());
    },
    restore() {
      calls.restore += 1;
      return new Promise<SessionRestore>((resolve, reject) => {
        pendingRestores.push({ resolve, reject });
      });
    },
  };
  return { service, calls, pendingRestores, pendingAuth, pendingSignOut };
}

/** Captures the context value a consumer of the provider actually reads. */
function createProbe() {
  const seen: SessionContextValue[] = [];
  function Probe() {
    seen.push(useSession());
    return null;
  }
  return {
    Probe,
    latest(): SessionContextValue {
      const last = seen[seen.length - 1];
      if (!last) throw new Error("The probe never rendered");
      return last;
    },
    renders(): number {
      return seen.length;
    },
  };
}

/**
 * A foreground subscription the test fires itself, standing in for `AppState`.
 *
 * The provider takes it as a prop so the revalidation can be driven without a React Native
 * runtime, which never delivers `AppState` changes in this test process.
 */
function createForeground() {
  let listener: (() => void) | null = null;
  let subscriptions = 0;

  const subscribe = (onForeground: () => void) => {
    subscriptions += 1;
    listener = onForeground;
    return () => {
      listener = null;
    };
  };

  return {
    subscribe,
    fire() {
      if (!listener) throw new Error("Nothing subscribed to the foreground");
      listener();
    },
    subscriptions: () => subscriptions,
    isSubscribed: () => listener !== null,
  };
}

function setup(options?: {
  signOutRejects?: boolean;
  signOutRevokes?: (SessionRevoke | void)[];
  holdAuth?: boolean;
  holdSignOut?: boolean;
}) {
  const harness = createHookHarness();
  const { service, calls, pendingRestores, pendingAuth, pendingSignOut } =
    createControlledService(options);
  const probe = createProbe();
  const foreground = createForeground();

  const { Probe } = probe;
  harness.render(
    <SessionProvider
      service={service}
      subscribeToForeground={foreground.subscribe}
    >
      <Probe />
    </SessionProvider>,
  );

  return {
    harness,
    service,
    calls,
    pendingRestores,
    pendingAuth,
    pendingSignOut,
    probe,
    foreground,
  };
}

describe("SessionProvider (T6c M3)", () => {
  it("starts on the loading state and asks the service for the stored session once", () => {
    const { calls, probe } = setup();

    expect(calls.restore).toBe(1);
    expect(probe.latest().isLoading).toBe(true);
    expect(probe.latest().user).toBeNull();
    expect(deriveSessionGate(probe.latest())).toBe("loading");
  });

  it("opens the authenticated tree for a session the service restores", async () => {
    const { harness, pendingRestores, probe } = setup();

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    expect(probe.latest().user).toEqual(USER);
    expect(probe.latest().isLoading).toBe(false);
    expect(probe.latest().restoreProblem).toBeNull();
    expect(deriveSessionGate(probe.latest())).toBe("authenticated");
  });

  it("never opens the authenticated tree when the restore rejects", async () => {
    const { harness, pendingRestores, probe } = setup();

    pendingRestores[0].reject(new Error("restore exploded"));
    await harness.flush();

    expect(probe.latest().user).toBeNull();
    expect(probe.latest().isLoading).toBe(false);
    expect(deriveSessionGate(probe.latest())).not.toBe("authenticated");
    expect(deriveSessionGate(probe.latest())).toBe("unavailable");
  });

  it("never opens the authenticated tree when the restore reports an unreachable server", async () => {
    const { harness, pendingRestores, probe } = setup();

    pendingRestores[0].resolve({
      status: "unavailable",
      reason: "offline",
      message:
        "Could not reach the server. Check your connection and try again.",
    });
    await harness.flush();

    expect(probe.latest().user).toBeNull();
    expect(deriveSessionGate(probe.latest())).toBe("unavailable");
    expect(probe.latest().restoreProblem?.reason).toBe("offline");
  });

  it("retries the restore from the retry state and lands on the session", async () => {
    const { harness, calls, pendingRestores, probe } = setup();

    pendingRestores[0].resolve({
      status: "unavailable",
      reason: "timeout",
      message: "The server did not answer in time.",
    });
    await harness.flush();
    expect(deriveSessionGate(probe.latest())).toBe("unavailable");

    probe.latest().retryRestore();
    await harness.flush();

    expect(calls.restore).toBe(2);
    expect(deriveSessionGate(probe.latest())).toBe("loading");

    pendingRestores[1].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    expect(deriveSessionGate(probe.latest())).toBe("authenticated");
    expect(probe.latest().restoreProblem).toBeNull();
  });

  it("leaves the retry state for the sign-in tree when the user asks to sign in anyway", async () => {
    const { harness, pendingRestores, probe } = setup();

    pendingRestores[0].resolve({
      status: "unavailable",
      reason: "offline",
      message:
        "Could not reach the server. Check your connection and try again.",
    });
    await harness.flush();
    expect(deriveSessionGate(probe.latest())).toBe("unavailable");

    probe.latest().signInAnyway();
    await harness.flush();

    expect(deriveSessionGate(probe.latest())).toBe("unauthenticated");
  });

  it("clears the user on sign-out even when the service rejects", async () => {
    const { harness, pendingRestores, probe } = setup({
      signOutRejects: true,
    });

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();
    expect(probe.latest().user).toEqual(USER);

    const failure = await probe
      .latest()
      .signOut()
      .catch((error: unknown) => error);

    await harness.flush();

    expect(failure).toBeInstanceOf(Error);
    expect(probe.latest().user).toBeNull();
    expect(deriveSessionGate(probe.latest())).toBe("unauthenticated");
  });

  it("ends on the later retry's outcome when two retries overlap (R3-1)", async () => {
    const { harness, calls, pendingRestores, probe } = setup();

    pendingRestores[0].resolve({
      status: "unavailable",
      reason: "timeout",
      message: "The server did not answer in time.",
    });
    await harness.flush();
    expect(deriveSessionGate(probe.latest())).toBe("unavailable");

    // Two presses before either restore answers: the first attempt is the slow one.
    probe.latest().retryRestore();
    await harness.flush();
    probe.latest().retryRestore();
    await harness.flush();
    expect(calls.restore).toBe(3);

    // The later attempt answers first, and it authenticates.
    pendingRestores[2].resolve({ status: "authenticated", user: USER });
    await harness.flush();
    expect(deriveSessionGate(probe.latest())).toBe("authenticated");

    // The earlier attempt answers afterwards with a failure. It is stale, so it may not
    // drop the gate back out of the session the newer attempt just resolved: the outcome
    // must not depend on the order the two settle in.
    pendingRestores[1].resolve({
      status: "unavailable",
      reason: "timeout",
      message: "The server did not answer in time.",
    });
    await harness.flush();

    expect(probe.latest().user).toEqual(USER);
    expect(probe.latest().restoreProblem).toBeNull();
    expect(deriveSessionGate(probe.latest())).toBe("authenticated");
  });

  it("does not write state when the restore settles after unmount", async () => {
    const { harness, pendingRestores, probe } = setup();
    const rendersBeforeUnmount = probe.renders();

    harness.unmount();
    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    expect(probe.renders()).toBe(rendersBeforeUnmount);
    expect(probe.latest().user).toBeNull();
    expect(probe.latest().isLoading).toBe(true);
  });
});

describe("sign-out and a replacement identity (L37)", () => {
  it("does not reauthenticate when the launch restore settles after sign-out", async () => {
    const { harness, pendingRestores, probe } = setup();

    // The launch restore is still in flight when the user signs out.
    await probe.latest().signOut();
    await harness.flush();

    // It answered for the credential that sign-out just removed, so it may not put the
    // previous identity back: settling late must not undo the sign-out.
    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    expect(probe.latest().user).toBeNull();
    expect(probe.latest().restoreProblem).toBeNull();
    expect(deriveSessionGate(probe.latest())).toBe("unauthenticated");
  });

  it("clears the loading flag on sign-out even when no restore ever answers", async () => {
    const { harness, probe } = setup();
    expect(probe.latest().isLoading).toBe(true);

    // The launch restore never settles at all: nothing will clear the flag except
    // sign-out itself, and a flag left on would hold the gate on `loading` forever.
    await probe.latest().signOut();
    await harness.flush();

    expect(probe.latest().isLoading).toBe(false);
    expect(deriveSessionGate(probe.latest())).toBe("unauthenticated");
  });

  it("clears the loading flag on sign-out even when the service rejects", async () => {
    const { harness, probe } = setup({ signOutRejects: true });

    await probe
      .latest()
      .signOut()
      .catch(() => undefined);
    await harness.flush();

    expect(probe.latest().isLoading).toBe(false);
    expect(probe.latest().user).toBeNull();
    expect(deriveSessionGate(probe.latest())).toBe("unauthenticated");
  });

  for (const transition of ["signIn", "signUp"] as const) {
    it(`lets a stale restore lose to the identity ${transition} establishes`, async () => {
      const { harness, pendingRestores, probe } = setup();

      await probe.latest()[transition]({
        email: "ada@example.com",
        password: "correct horse",
      } as never);
      await harness.flush();
      expect(probe.latest().user).toEqual(USER);

      // The launch restore predates this identity. Its answer is about the previous
      // credential, so it may not overwrite the one that just signed in.
      pendingRestores[0].resolve({ status: "unauthenticated" });
      await harness.flush();

      expect(probe.latest().user).toEqual(USER);
      expect(deriveSessionGate(probe.latest())).toBe("authenticated");
    });
  }
});

describe("two auth transitions in flight (T1, S1)", () => {
  /** The identity the newer transition answers with; never the one `USER` names. */
  const LATER: SessionUser = {
    id: "e0000000-0000-4000-8000-000000000002",
    name: "Later Person",
    email: "later@example.com",
    role: "user",
  };

  const transitions = [
    {
      name: "signIn" as const,
      input: { email: "earlier@example.com", password: "correct horse" },
    },
    {
      name: "signUp" as const,
      input: {
        name: "Later Person",
        email: "later@example.com",
        password: "correct horse",
      },
    },
  ];

  for (const first of transitions) {
    for (const second of transitions) {
      if (first.name === second.name) continue;

      it(`keeps the identity the newer ${second.name} established when the earlier ${first.name} settles last`, async () => {
        const { harness, pendingAuth, probe } = setup({ holdAuth: true });

        const earlier = probe.latest()[first.name](first.input as never);
        await harness.flush();
        const later = probe.latest()[second.name](second.input as never);
        await harness.flush();

        // The newer operation answers first, and the identity it carries is the one the
        // person is now using.
        pendingAuth[1].resolve(LATER);
        await later;
        await harness.flush();
        expect(probe.latest().user).toEqual(LATER);

        // The earlier operation answers afterwards with a different identity. A newer
        // transition started after it, so what it describes is a session the person has
        // already moved on from: it may not replace the newer one, in either order.
        pendingAuth[0].resolve(USER);
        await earlier;
        await harness.flush();

        expect(probe.latest().user).toEqual(LATER);
        expect(probe.latest().restoreProblem).toBeNull();
        expect(deriveSessionGate(probe.latest())).toBe("authenticated");
      });
    }
  }
});

describe("a late sign-out and a newer identity (T1, S1)", () => {
  /** The identity the sign-in that started during the sign-out answers with. */
  const LATER: SessionUser = {
    id: "e0000000-0000-4000-8000-000000000002",
    name: "Later Person",
    email: "later@example.com",
    role: "user",
  };

  const SIGN_IN_INPUT = {
    email: "later@example.com",
    password: "correct horse",
  };

  const UNREACHABLE = (endsSessionOnClear: boolean): SessionRevoke => ({
    revoke: "unreachable",
    revokeError: new Error("fetch failed"),
    endsSessionOnClear,
  });

  /**
   * The signing-in half of both orderings, kept in one place.
   *
   * The person signs in while the sign-out is still waiting for its revoke deadline, and
   * the sign-in answers with an identity that is newer than the sign-out.
   */
  async function signInDuring(
    probe: ReturnType<typeof createProbe>,
    pendingAuth: { resolve: (user: SessionUser) => void }[],
  ): Promise<void> {
    const signedIn = probe.latest().signIn(SIGN_IN_INPUT as never);
    await Promise.resolve();
    pendingAuth[0].resolve(LATER);
    await signedIn;
  }

  it("keeps the identity a newer sign-in established when a completed sign-out settles last", async () => {
    const { harness, pendingAuth, pendingRestores, pendingSignOut, probe } =
      setup({
        holdAuth: true,
        holdSignOut: true,
      });

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    // The revoke is open, waiting for its deadline, when the person signs in again.
    const signedOut = probe.latest().signOut();
    await harness.flush();
    await signInDuring(probe, pendingAuth);
    await harness.flush();
    expect(probe.latest().user).toEqual(LATER);

    // The revoke answers afterwards. It describes the session the person left, so it may
    // not write the identity — while still reporting what the server did to its caller.
    pendingSignOut[0].resolve({ revoke: "revoked" });
    expect(await signedOut).toEqual({ revoke: "revoked" });
    await harness.flush();

    expect(probe.latest().user).toEqual(LATER);
    expect(probe.latest().restoreProblem).toBeNull();
    expect(deriveSessionGate(probe.latest())).toBe("authenticated");
  });

  it("writes nothing when the completed sign-out settles first, and lets the sign-in win", async () => {
    const { harness, pendingAuth, pendingRestores, pendingSignOut, probe } =
      setup({
        holdAuth: true,
        holdSignOut: true,
      });

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    const signedOut = probe.latest().signOut();
    await harness.flush();
    const signedIn = probe.latest().signIn(SIGN_IN_INPUT as never);
    await harness.flush();

    // The sign-out answers while the sign-in is still open. The newer transition owns the
    // tree, so this operation must not write it — not even to clear it.
    pendingSignOut[0].resolve({ revoke: "revoked" });
    expect(await signedOut).toEqual({ revoke: "revoked" });
    await harness.flush();
    expect(probe.latest().user).toEqual(USER);

    // The sign-in is what decides who is signed in, and it is not undone by the sign-out.
    pendingAuth[0].resolve(LATER);
    await signedIn;
    await harness.flush();

    expect(probe.latest().user).toEqual(LATER);
    expect(deriveSessionGate(probe.latest())).toBe("authenticated");
  });

  it("keeps the newer identity when an unreachable sign-out that cleared the credential settles last", async () => {
    const { harness, pendingAuth, pendingRestores, pendingSignOut, probe } =
      setup({
        holdAuth: true,
        holdSignOut: true,
      });

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    const signedOut = probe.latest().signOut();
    await harness.flush();
    await signInDuring(probe, pendingAuth);
    await harness.flush();
    expect(probe.latest().user).toEqual(LATER);

    // The store says clearing ended the old session, which would be enough to drop the
    // identity — except that the identity on screen is no longer the one that sign-out
    // began for (S1).
    const outcome = UNREACHABLE(true);
    pendingSignOut[0].resolve(outcome);
    expect(await signedOut).toEqual(outcome);
    await harness.flush();

    expect(probe.latest().user).toEqual(LATER);
    // The identity belongs to the newer sign-in (S1); the failed revoke does not, and the
    // server session it left live is still worth reporting to the person now signed in (S5).
    expect(probe.latest().signOutProblem).toEqual({
      message: expect.any(String),
    });
    expect(deriveSessionGate(probe.latest())).toBe("authenticated");
  });

  it("keeps the newer identity when an unreachable sign-out that kept the session settles last", async () => {
    const { harness, pendingAuth, pendingRestores, pendingSignOut, probe } =
      setup({
        holdAuth: true,
        holdSignOut: true,
      });

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    const signedOut = probe.latest().signOut();
    await harness.flush();
    await signInDuring(probe, pendingAuth);
    await harness.flush();

    // The web shape: nothing local ended that session, so the outcome is the same answer
    // the screen would show — but it is not this person's session any more.
    const outcome = UNREACHABLE(false);
    pendingSignOut[0].resolve(outcome);
    expect(await signedOut).toEqual(outcome);
    await harness.flush();

    expect(probe.latest().user).toEqual(LATER);
    // The identity belongs to the newer sign-in (S1); the failed revoke does not, and the
    // server session it left live is still worth reporting to the person now signed in (S5).
    expect(probe.latest().signOutProblem).toEqual({
      message: expect.any(String),
    });
    expect(deriveSessionGate(probe.latest())).toBe("authenticated");
  });

  it("records the notice when the newer transition fails after an unreachable revoke", async () => {
    const { harness, pendingAuth, pendingRestores, pendingSignOut, probe } =
      setup({ holdAuth: true, holdSignOut: true });

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    const signedOut = probe.latest().signOut();
    await harness.flush();

    // A newer transition starts and then loses, so nothing establishes a new identity and
    // the one on screen is the one whose credential the sign-out already cleared.
    const signingIn = probe
      .latest()
      .signIn({ email: "later@example.com", password: "a-password" })
      .catch(() => undefined);
    pendingAuth[0].reject(new Error("the server refused this sign-in"));
    await signingIn;
    await harness.flush();

    pendingSignOut[0].resolve(UNREACHABLE(true));
    await signedOut;
    await harness.flush();

    // Nothing owns the tree, so the identity stays as it was — and the notice is what keeps
    // that from being a silent phantom: the server session is live and there is a retry.
    expect(probe.latest().signOutProblem).toEqual({
      message: expect.any(String),
    });
  });

  it("still clears the identity when no newer transition started", async () => {
    const { harness, pendingRestores, pendingSignOut, probe } = setup({
      holdSignOut: true,
    });

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    // The ordinary sign-out: the fence is the operation this transition began, and no newer
    // one exists, so an identity whose credential was just cleared must still go.
    const signedOut = probe.latest().signOut();
    await harness.flush();
    expect(probe.latest().user).toEqual(USER);

    pendingSignOut[0].resolve({ revoke: "revoked" });
    await signedOut;
    await harness.flush();

    expect(probe.latest().user).toBeNull();
    expect(probe.latest().isLoading).toBe(false);
    expect(deriveSessionGate(probe.latest())).toBe("unauthenticated");
  });
});

describe("sign-out and the server half (T2, S3)", () => {
  it("keeps the session up when the server could not end it, and hands the answer back", async () => {
    const failure = new Error("fetch failed");
    const { harness, pendingRestores, probe } = setup({
      signOutRevokes: [
        {
          revoke: "unreachable",
          revokeError: failure,
          endsSessionOnClear: false,
        },
      ],
    });

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    const outcome = await probe.latest().signOut();
    await harness.flush();

    // The screen is what says so and offers the retry, so it has to still be there: a
    // provider that dropped the identity here would send the person to the sign-in screen,
    // which is exactly the "completed sign-out" S3 forbids.
    expect(outcome).toEqual({
      revoke: "unreachable",
      revokeError: failure,
      endsSessionOnClear: false,
    });
    expect(probe.latest().user).toEqual(USER);
    expect(probe.latest().isLoading).toBe(false);
    expect(deriveSessionGate(probe.latest())).toBe("authenticated");
  });

  it("drops the identity once the retried sign-out ends the session", async () => {
    const { harness, calls, pendingRestores, probe } = setup({
      signOutRevokes: [
        {
          revoke: "unreachable",
          revokeError: new Error("fetch failed"),
          endsSessionOnClear: false,
        },
        { revoke: "revoked" },
      ],
    });

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    await probe.latest().signOut();
    await harness.flush();
    expect(probe.latest().user).toEqual(USER);

    // The retry asks again, and this time the server ended the session: only then does the
    // gate leave the authenticated tree.
    await probe.latest().signOut();
    await harness.flush();

    expect(calls.signOut).toBe(2);
    expect(probe.latest().user).toBeNull();
    expect(deriveSessionGate(probe.latest())).toBe("unauthenticated");
  });
});

/**
 * Whether the identity survives a revoke that never arrived is a fact about the store
 * (S3, S5), and the provider reads that fact instead of the platform.
 *
 * On the web the browser owns the session cookie, so nothing local ended the session: the
 * identity is still the session the person is using, and dropping it would hide the screen
 * that reports the truth. On native the cleared token was the only proof the device held,
 * so keeping the identity would show a session every request answers 401 to. A store that
 * does not report the capability cannot say, and the safe reading of an unknown is that the
 * session may be over: the identity goes with the token.
 */
describe("sign-out and what the store says clearing did (S3, S5)", () => {
  const failure = new Error("fetch failed");

  it("keeps the identity when clearing the token does not end the session", async () => {
    const { harness, pendingRestores, probe } = setup({
      signOutRevokes: [
        {
          revoke: "unreachable",
          revokeError: failure,
          endsSessionOnClear: false,
        },
      ],
    });

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    const outcome = await probe.latest().signOut();
    await harness.flush();

    // Nothing local ended the session and only the server can, so the tree stays up for
    // the screen that says so and offers the retry.
    expect(outcome).toEqual({
      revoke: "unreachable",
      revokeError: failure,
      endsSessionOnClear: false,
    });
    expect(probe.latest().user).toEqual(USER);
    expect(deriveSessionGate(probe.latest())).toBe("authenticated");
  });

  it("drops the identity when clearing the token ends the session", async () => {
    const { harness, pendingRestores, probe } = setup({
      signOutRevokes: [
        {
          revoke: "unreachable",
          revokeError: failure,
          endsSessionOnClear: true,
        },
      ],
    });

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();
    expect(probe.latest().user).toEqual(USER);

    await probe.latest().signOut();
    await harness.flush();

    // The device no longer holds the credential, so the identity is not provable: keeping
    // it would show a signed-in tree whose every request answers 401.
    expect(probe.latest().user).toBeNull();
    expect(deriveSessionGate(probe.latest())).toBe("unauthenticated");
  });

  it("drops the identity when the store cannot say what clearing did", async () => {
    const { harness, pendingRestores, probe } = setup({
      signOutRevokes: [{ revoke: "unreachable", revokeError: failure }],
    });

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();
    expect(probe.latest().user).toEqual(USER);

    await probe.latest().signOut();
    await harness.flush();

    // Absence is read as "the session may be over", which is the safe reading: no answer
    // is not a licence to keep an identity the app may no longer be able to present.
    expect(probe.latest().user).toBeNull();
    expect(deriveSessionGate(probe.latest())).toBe("unauthenticated");
  });

  for (const endsSessionOnClear of [false, true] as const) {
    it(`drops the identity on the retry that ends the session (clearing ends it: ${endsSessionOnClear})`, async () => {
      const { harness, calls, pendingRestores, probe } = setup({
        signOutRevokes: [
          { revoke: "unreachable", revokeError: failure, endsSessionOnClear },
          { revoke: "revoked", endsSessionOnClear },
        ],
      });

      pendingRestores[0].resolve({ status: "authenticated", user: USER });
      await harness.flush();

      await probe.latest().signOut();
      await harness.flush();
      // Either the session was never ended here (web) or the identity was already
      // unprovable (native); both leave the tree exactly as its store allows.
      expect(probe.latest().user).toEqual(endsSessionOnClear ? null : USER);

      await probe.latest().signOut();
      await harness.flush();

      // The retry reached the server, so this is a completed sign-out on both shapes.
      expect(calls.signOut).toBe(2);
      expect(probe.latest().user).toBeNull();
      expect(probe.latest().isLoading).toBe(false);
      expect(deriveSessionGate(probe.latest())).toBe("unauthenticated");
    });
  }
});

/**
 * A completed password reset ends the session on the server (S6), so the provider has to end the
 * one it was presenting without asking the server to do it again.
 *
 * The case that matters is the race: a foreground revalidation (T6c `m6`) can be in flight when
 * the reset completes, and the answer it was judging describes a session the server just
 * revoked. Applying it would put the signed-in tree back in front of a person whose sessions
 * are gone.
 */
describe("a completed reset ends the session (S6)", () => {
  it("drops the identity and keeps a restore still in flight from restoring it", async () => {
    const { harness, pendingRestores, probe, foreground } = setup();

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();
    expect(probe.latest().user).toEqual(USER);

    // The app came back to the foreground, so a check is in flight when the reset completes.
    foreground.fire();
    await harness.flush();
    expect(deriveSessionGate(probe.latest())).toBe("authenticated");

    probe.latest().endSession();
    await harness.flush();

    expect(probe.latest().user).toBeNull();
    expect(probe.latest().isLoading).toBe(false);
    expect(deriveSessionGate(probe.latest())).toBe("unauthenticated");

    // The check was judging the credential the reset ended, so it writes nothing.
    pendingRestores[1].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    expect(probe.latest().user).toBeNull();
    expect(deriveSessionGate(probe.latest())).toBe("unauthenticated");
  });

  it("forgets a notice an earlier sign-out left behind", async () => {
    const failure = new Error("fetch failed");
    const { harness, pendingRestores, probe } = setup({
      signOutRevokes: [
        {
          revoke: "unreachable",
          revokeError: failure,
          endsSessionOnClear: false,
        },
      ],
    });

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();
    await probe.latest().signOut();
    await harness.flush();
    expect(probe.latest().signOutProblem).not.toBeNull();

    probe.latest().endSession();
    await harness.flush();

    // The session those sessions belonged to is over, so there is nothing left to warn about.
    expect(probe.latest().user).toBeNull();
    expect(probe.latest().signOutProblem).toBeNull();
  });
});

describe("foreground revalidation (T6c m6)", () => {
  it("asks the server again when the app returns to the foreground", async () => {
    const { harness, calls, pendingRestores, probe, foreground } = setup();

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();
    expect(probe.latest().user).toEqual(USER);

    foreground.fire();
    await harness.flush();

    expect(calls.restore).toBe(2);
  });

  it("signs the tree out when the foreground check finds the session expired", async () => {
    const { harness, pendingRestores, probe, foreground } = setup();

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    // The session expired while the app was in the background: the server rejects the
    // stored credential, so the tree must stop claiming a signed-in identity.
    foreground.fire();
    await harness.flush();
    expect(probe.latest().user).toEqual(USER);
    expect(probe.latest().isLoading).toBe(false);

    pendingRestores[1].resolve({ status: "unauthenticated" });
    await harness.flush();

    expect(probe.latest().user).toBeNull();
    expect(probe.latest().restoreProblem).toBeNull();
    expect(deriveSessionGate(probe.latest())).toBe("unauthenticated");
  });

  it("keeps the tree up when the foreground check cannot reach the server", async () => {
    const { harness, pendingRestores, probe, foreground } = setup();

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    foreground.fire();
    await harness.flush();

    pendingRestores[1].resolve({
      status: "unavailable",
      reason: "offline",
      message:
        "Could not reach the server. Check your connection and try again.",
    });
    await harness.flush();

    // Offline is not signed out (T6c `M2`), and a revalidation that could not answer must
    // not take a working tree away either: no user is cleared and no retry surface appears.
    expect(probe.latest().user).toEqual(USER);
    expect(probe.latest().restoreProblem).toBeNull();
    expect(deriveSessionGate(probe.latest())).toBe("authenticated");
  });

  it("checks nothing while nobody is signed in", async () => {
    const { harness, calls, pendingRestores, foreground } = setup();

    pendingRestores[0].resolve({ status: "unauthenticated" });
    await harness.flush();

    foreground.fire();
    await harness.flush();

    expect(calls.restore).toBe(1);
  });

  it("stops listening when the provider unmounts", async () => {
    const { harness, pendingRestores, foreground } = setup();

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();
    expect(foreground.isSubscribed()).toBe(true);

    harness.unmount();

    expect(foreground.isSubscribed()).toBe(false);
  });
});

/**
 * A sign-out is one transition with two controls (R1-003).
 *
 * The settings screen's own control and the notice's retry ask for the same provider
 * transition, and either can be pressed while the other is still waiting for its revoke
 * deadline. Two service calls would mean two resolves, two drops of the query cache and two
 * outcomes racing each other, so the provider answers the second press with the run already
 * open instead of starting another one.
 */
describe("one sign-out at a time (R1-003)", () => {
  it("answers two overlapping presses with one service call and one outcome", async () => {
    const { harness, calls, pendingRestores, pendingSignOut, probe } = setup({
      holdSignOut: true,
    });

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    const first = probe.latest().signOut();
    await harness.flush();
    expect(probe.latest().isSigningOut).toBe(true);

    // The other control presses while the revoke is still waiting for its deadline.
    const second = probe.latest().signOut();
    await harness.flush();

    expect(calls.signOut).toBe(1);
    expect(pendingSignOut).toHaveLength(1);

    const outcome: SessionRevoke = { revoke: "revoked" };
    pendingSignOut[0].resolve(outcome);

    // The answer the first press is waiting for is the only one there is, and the second
    // press is answered with it instead of with an outcome of its own.
    expect(await first).toEqual(outcome);
    expect(await second).toEqual(outcome);
    await harness.flush();

    expect(probe.latest().isSigningOut).toBe(false);
    expect(probe.latest().user).toBeNull();
    expect(deriveSessionGate(probe.latest())).toBe("unauthenticated");
  });

  it("opens a new sign-out once the one in flight has settled", async () => {
    const { harness, calls, pendingRestores, pendingSignOut, probe } = setup({
      holdSignOut: true,
    });

    pendingRestores[0].resolve({ status: "authenticated", user: USER });
    await harness.flush();

    const first = probe.latest().signOut();
    await harness.flush();
    pendingSignOut[0].resolve({ revoke: "revoked" });
    await first;
    await harness.flush();

    // The transition is over, so the next press is a new sign-out rather than a join of the
    // finished one: refusing a double press must not turn the control into a one-shot.
    const second = probe.latest().signOut();
    await harness.flush();
    expect(calls.signOut).toBe(2);

    pendingSignOut[1].resolve({ revoke: "revoked" });
    await second;
    await harness.flush();

    expect(calls.signOut).toBe(2);
    expect(probe.latest().isSigningOut).toBe(false);
  });
});

/**
 * The retry surface's copy (S1, T5).
 *
 * The gate is rendered by a component that reads the selected language, and the problem it
 * renders carries a message the service wrote in whatever dictionary it was built with — the
 * app builds it with none, so that message is always English. These cases pin the sentence
 * the screen actually shows: it comes from the reason, in the dictionary of the language the
 * gate is being read in, and never from the service's message.
 */
describe("the retry screen's copy in the selected language (S1, T5)", () => {
  const english = dictionaryFor("en");
  const spanish = dictionaryFor("es");

  /** The English message the app's own service instance carries today. */
  const SERVICE_MESSAGE =
    "Could not reach the server. Check your connection and try again.";

  it("tells a reader in Spanish why the session could not be restored", () => {
    expect(
      restoreProblemDescription(
        { reason: "offline", message: SERVICE_MESSAGE },
        spanish,
      ),
    ).toBe(
      "No pudimos conectar con el servidor. Revisá tu conexión y probá de nuevo.",
    );
    expect(
      restoreProblemDescription(
        { reason: "timeout", message: SERVICE_MESSAGE },
        spanish,
      ),
    ).toBe(
      "El servidor no respondió a tiempo. Revisá tu conexión y probá de nuevo.",
    );
    expect(
      restoreProblemDescription(
        { reason: "server-error", message: SERVICE_MESSAGE },
        spanish,
      ),
    ).toBe(
      "No pudimos restaurar tu sesión. Probá de nuevo o iniciá sesión igualmente.",
    );
  });

  it("keeps the English side what the screen said before the copy moved", () => {
    expect(
      restoreProblemDescription(
        { reason: "offline", message: SERVICE_MESSAGE },
        english,
      ),
    ).toBe("Could not reach the server. Check your connection and try again.");
    expect(
      restoreProblemDescription(
        { reason: "timeout", message: SERVICE_MESSAGE },
        english,
      ),
    ).toBe(
      "The server did not answer in time. Check your connection and try again.",
    );
    expect(
      restoreProblemDescription(
        { reason: "server-error", message: SERVICE_MESSAGE },
        english,
      ),
    ).toBe("Your session could not be restored. Try again, or sign in again.");
  });

  it("never shows the service's own message, whatever language it was written in", () => {
    for (const reason of ["offline", "timeout", "server-error"] as const) {
      expect(
        restoreProblemDescription(
          { reason, message: SERVICE_MESSAGE },
          spanish,
        ),
      ).not.toBe(SERVICE_MESSAGE);
    }
  });

  it("answers with the gate's own sentence when there is no reason to tell", () => {
    expect(restoreProblemDescription(null, spanish)).toBe(
      spanish.auth.sessionGate.unavailableDescription,
    );
  });
});
