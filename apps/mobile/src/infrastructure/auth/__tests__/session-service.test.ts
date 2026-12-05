import { describe, expect, it } from "bun:test";
import { dictionaryFor } from "@/i18n/dictionary";
import {
  AuthenticationError,
  createSessionService,
  describeAuthFailure,
  mapSessionUser,
  type AuthApiPort,
  type AuthResult,
  type SessionUser,
  type SessionRevoke,
  type SignOutAnswer,
} from "../session-service";
import type { SessionTokenStorage } from "../session-token-storage.contract";

const USER: SessionUser = {
  id: "e0000000-0000-4000-8000-000000000001",
  name: "My self",
  email: "myself@example.com",
  role: "user",
};

/** The message the user sees for a server that never answered (T6c `M2`). */
const UNREACHABLE_MESSAGE =
  "Could not reach the server. Check your connection and try again.";

/**
 * The message a refused Google link must produce (S4).
 *
 * Written out here rather than imported: the assertion is that a person gets readable
 * English, not that the module and the test happen to agree on a constant. The server's
 * own words for this refusal are "account not linked", which is why they are not enough.
 */
const REFUSED_LINK_MESSAGE =
  "This Google account cannot be linked to an existing account here. Sign in with your email and password instead.";

/**
 * Awaits `promise`, or reports that it never settled.
 *
 * The deadline tests can only fail their expectation by hanging, so the sentinel turns a
 * hang into a readable assertion instead of a runner timeout.
 */
async function settleWithin<T>(
  promise: Promise<T>,
  ms: number,
): Promise<T | "never settled"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const sentinel = new Promise<"never settled">((resolve) => {
    timer = setTimeout(() => resolve("never settled"), ms);
  });
  try {
    return await Promise.race([promise, sentinel]);
  } finally {
    clearTimeout(timer);
  }
}

function createStorage(
  initial: string | null = null,
  capability: { endsSessionOnClear?: boolean } = {},
) {
  const state = { token: initial, clears: 0, sets: [] as string[] };
  const storage: SessionTokenStorage = {
    ...capability,
    async get() {
      return state.token;
    },
    async set(token: string) {
      state.token = token;
      state.sets.push(token);
    },
    async clear() {
      state.token = null;
      state.clears += 1;
    },
  };
  return { storage, state };
}

function createApi(overrides: Partial<AuthApiPort> = {}) {
  const calls: string[] = [];
  /** Every ID token the service handed to the client, in order (S4). */
  const tokens: string[] = [];
  const api: AuthApiPort = {
    async signInEmail() {
      calls.push("signInEmail");
      return { user: USER, error: null } satisfies AuthResult;
    },
    async signInWithGoogle(idToken) {
      calls.push("signInWithGoogle");
      tokens.push(idToken);
      return { user: USER, error: null } satisfies AuthResult;
    },
    async signUpEmail() {
      calls.push("signUpEmail");
      return { user: USER, error: null } satisfies AuthResult;
    },
    async getSession() {
      calls.push("getSession");
      return { user: USER, error: null } satisfies AuthResult;
    },
    async signOut() {
      calls.push("signOut");
      return { error: null } satisfies SignOutAnswer;
    },
    ...overrides,
  };
  return { api, calls, tokens };
}

/**
 * A `getSession` the test releases, so a restore can be in flight while the store or the
 * service changes underneath it (T1, S2).
 */
function deferredLookup() {
  let release: (result: AuthResult) => void = () => {};
  let announce: () => void = () => {};
  const started = new Promise<void>((resolve) => {
    announce = resolve;
  });
  const answers = new Promise<AuthResult>((resolve) => {
    release = resolve;
  });

  return {
    /** Resolves once the restore has read the store and sent its request. */
    started,
    getSession(): Promise<AuthResult> {
      announce();
      return answers;
    },
    respond(result: AuthResult) {
      release(result);
    },
  };
}

describe("createSessionService", () => {
  describe("signIn / signUp", () => {
    it("returns the session user on success and leaves the stored token alone", async () => {
      const { api } = createApi();
      const { storage, state } = createStorage("token-from-client");
      const service = createSessionService({ api, storage });

      const user = await service.signIn({
        email: "myself@example.com",
        password: "demo-password",
      });

      expect(user).toEqual(USER);
      expect(state.clears).toBe(0);
      expect(await storage.get()).toBe("token-from-client");
    });

    it("rejects with a mapped AuthenticationError and stores no token on a wrong password", async () => {
      const { api } = createApi({
        async signInEmail() {
          return {
            user: null,
            error: { code: "INVALID_EMAIL_OR_PASSWORD", status: 401 },
          };
        },
      });
      const { storage, state } = createStorage();
      const service = createSessionService({ api, storage });

      const failure = await service
        .signIn({ email: "myself@example.com", password: "wrong" })
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(AuthenticationError);
      expect((failure as Error).message).toBe(
        "Email or password is incorrect.",
      );
      expect(state.sets).toEqual([]);
      expect(await storage.get()).toBeNull();
    });

    it("rejects a sign-up whose email already exists with a message about the account", async () => {
      const { api } = createApi({
        async signUpEmail() {
          return {
            user: null,
            error: { code: "USER_ALREADY_EXISTS", status: 422 },
          };
        },
      });
      const { storage } = createStorage();
      const service = createSessionService({ api, storage });

      const failure = await service
        .signUp({
          name: "New Person",
          email: "taken@example.com",
          password: "a-long-password",
        })
        .catch((error: unknown) => error);

      expect((failure as Error).message).toBe(
        "An account with this email already exists.",
      );
    });
  });

  describe("Google sign-in (S4)", () => {
    it("returns the identity and hands the ID token to the client unchanged", async () => {
      const { api, tokens } = createApi();
      const { storage, state } = createStorage("token-from-client");
      const service = createSessionService({ api, storage });

      const user = await service.signIn({ idToken: "google-id-token-1" });

      expect(user).toEqual(USER);
      expect(tokens).toEqual(["google-id-token-1"]);
      // The client persists the session credential it receives (S8); the service must not
      // invent one, and must not clear the one that is there.
      expect(state.clears).toBe(0);
      expect(state.sets).toEqual([]);
      expect(await storage.get()).toBe("token-from-client");
    });

    it("signs in through the transition the screens already use, with the token as its only input", async () => {
      // The screen has one transition — `useSession().signIn` — so the social credential
      // reaches the service through it, not around it.
      const { api, calls, tokens } = createApi();
      const { storage } = createStorage();
      const service = createSessionService({ api, storage });

      expect(await service.signIn({ idToken: "google-id-token-2" })).toEqual(
        USER,
      );
      expect(calls).toEqual(["signInWithGoogle"]);
      expect(tokens).toEqual(["google-id-token-2"]);
    });

    it("turns a refused link into the app's own readable message", async () => {
      const { api } = createApi({
        async signInWithGoogle() {
          return {
            user: null,
            error: {
              code: "OAUTH_LINK_ERROR",
              message: "account not linked",
              status: 401,
            },
          };
        },
      });
      const { storage, state } = createStorage();
      const service = createSessionService({ api, storage });

      const failure = await service
        .signIn({ idToken: "google-id-token-3" })
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(AuthenticationError);
      expect((failure as Error).message).toBe(REFUSED_LINK_MESSAGE);
      // The server's own words say nothing a person can act on.
      expect((failure as Error).message).not.toBe("account not linked");
      expect(state.sets).toEqual([]);
      expect(await storage.get()).toBeNull();
    });

    it("reports a Google sign-in that never reached the server the same way a password one does", async () => {
      const { api } = createApi({
        async signInWithGoogle() {
          return { user: null, error: { status: 0, message: "fetch failed" } };
        },
      });
      const { storage } = createStorage();
      const service = createSessionService({ api, storage });

      const failure = await service
        .signIn({ idToken: "google-id-token-4" })
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(AuthenticationError);
      expect((failure as Error).message).toBe(UNREACHABLE_MESSAGE);
    });

    it("still signs an email and a password in through the email call", async () => {
      // The union `SignInInput` is only a wider input shape: an email sign-in must not
      // have started travelling through the social path.
      const { api, calls } = createApi();
      const { storage } = createStorage();
      const service = createSessionService({ api, storage });

      await service.signIn({
        email: "myself@example.com",
        password: "demo-password",
      });

      expect(calls).toEqual(["signInEmail"]);
    });
  });

  describe("restore", () => {
    it("returns the user the server reports for the stored session", async () => {
      const { api, calls } = createApi();
      const { storage, state } = createStorage("token-abc");
      const service = createSessionService({ api, storage });

      expect(await service.restore()).toEqual({
        status: "authenticated",
        user: USER,
      });
      expect(calls).toContain("getSession");
      expect(state.clears).toBe(0);
    });

    it("clears a token the server rejects, so a dead session is not kept", async () => {
      const { api } = createApi({
        async getSession() {
          return { user: null, error: { status: 401 } };
        },
      });
      const { storage, state } = createStorage("expired-token");
      const service = createSessionService({ api, storage });

      expect(await service.restore()).toEqual({ status: "unauthenticated" });
      expect(state.clears).toBe(1);
      expect(await storage.get()).toBeNull();
    });

    it("clears a token whose session the server reports as expired", async () => {
      const { api } = createApi({
        async getSession() {
          return {
            user: null,
            error: { code: "SESSION_EXPIRED", status: 403 },
          };
        },
      });
      const { storage, state } = createStorage("expired-token");
      const service = createSessionService({ api, storage });

      expect(await service.restore()).toEqual({ status: "unauthenticated" });
      expect(state.clears).toBe(1);
    });

    it("clears the token when the server answers with no session at all", async () => {
      const { api } = createApi({
        async getSession() {
          return { user: null, error: null };
        },
      });
      const { storage, state } = createStorage("stale-token");
      const service = createSessionService({ api, storage });

      expect(await service.restore()).toEqual({ status: "unauthenticated" });
      expect(state.clears).toBe(1);
    });

    it("keeps the token and reports the offline state for the result the client really produces", async () => {
      // The production shape: `auth-client.ts` turns every transport throw into this
      // result, so this — not a throwing `getSession` — is the branch that runs when the
      // server is unreachable (T6c `M2`).
      const { api } = createApi({
        async getSession() {
          return {
            user: null,
            error: { status: 0, message: "Failed to fetch" },
          };
        },
      });
      const { storage, state } = createStorage("still-valid-token");
      const service = createSessionService({ api, storage });

      expect(await service.restore()).toEqual({
        status: "unavailable",
        reason: "offline",
        message: UNREACHABLE_MESSAGE,
      });
      expect(state.clears).toBe(0);
      expect(await storage.get()).toBe("still-valid-token");
    });

    it("keeps the token when the call itself throws, and still reports the offline state", async () => {
      // Defensive: the client converts every throw into the status-0 result above, so this
      // path is kept only so a port that does throw cannot be read as "signed out".
      const { api } = createApi({
        async getSession() {
          throw new Error("fetch failed");
        },
      });
      const { storage, state } = createStorage("still-valid-token");
      const service = createSessionService({ api, storage });

      expect(await service.restore()).toEqual({
        status: "unavailable",
        reason: "offline",
        message: UNREACHABLE_MESSAGE,
      });
      expect(state.clears).toBe(0);
      expect(await storage.get()).toBe("still-valid-token");
    });

    it("keeps the token when the server answers with a failure that judged no credential", async () => {
      const { api } = createApi({
        async getSession() {
          return {
            user: null,
            error: { status: 500, message: "Internal Server Error" },
          };
        },
      });
      const { storage, state } = createStorage("still-valid-token");
      const service = createSessionService({ api, storage });

      expect(await service.restore()).toEqual({
        status: "unavailable",
        reason: "server-error",
        message: "Authentication failed. Please try again.",
      });
      expect(state.clears).toBe(0);
    });

    it("ends in the retryable state instead of hanging when the restore outlives its deadline", async () => {
      // A connection that swallows packets never settles the promise; before T6c `M1`
      // that was an unrecoverable launch screen.
      const { api } = createApi({
        getSession() {
          return new Promise<AuthResult>(() => {});
        },
      });
      const { storage, state } = createStorage("still-valid-token");
      const service = createSessionService({
        api,
        storage,
        restoreDeadlineMs: 20,
      });

      const outcome = await settleWithin(service.restore(), 1000);

      expect(outcome).toEqual({
        status: "unavailable",
        reason: "timeout",
        message:
          "The server did not answer in time. Check your connection and try again.",
      });
      expect(state.clears).toBe(0);
      expect(await storage.get()).toBe("still-valid-token");
    });
  });

  describe("restore and the credential it judged (T1, S2)", () => {
    it("keeps the credential a newer sign-in stored while the restore was judging the old one", async () => {
      const lookup = deferredLookup();
      const { api } = createApi({ getSession: () => lookup.getSession() });
      const { storage, state } = createStorage("token-from-the-old-session");
      const service = createSessionService({ api, storage });

      const restore = service.restore();
      await lookup.started;

      // The person signed out and in again while this restore was in flight, so the store
      // holds the credential of the session they are actually using now. This is exactly
      // the write `auth-client.ts` makes from a sign-in response.
      await storage.set("token-from-the-new-session");
      lookup.respond({ user: null, error: { status: 401 } });

      expect(await restore).toEqual({ status: "unauthenticated" });
      // The clear would have destroyed the credential the UI's identity depends on: signed
      // in on screen, credential-less on the wire. It judges only the credential it read.
      expect(state.clears).toBe(0);
      expect(await storage.get()).toBe("token-from-the-new-session");
    });

    it("still clears the credential it judged when nothing replaced it", async () => {
      const lookup = deferredLookup();
      const { api } = createApi({ getSession: () => lookup.getSession() });
      const { storage, state } = createStorage("token-from-the-only-session");
      const service = createSessionService({ api, storage });

      const restore = service.restore();
      await lookup.started;
      lookup.respond({ user: null, error: { status: 401 } });

      expect(await restore).toEqual({ status: "unauthenticated" });
      // The ordinary case keeps its answer: the credential that was judged is the one the
      // store still holds, so it is the one that goes.
      expect(state.clears).toBe(1);
      expect(await storage.get()).toBeNull();
    });

    it("does not let a superseded restore clear the credential a newer restore kept", async () => {
      const lookups: ReturnType<typeof deferredLookup>[] = [];
      const { api } = createApi({
        getSession() {
          const lookup = deferredLookup();
          lookups.push(lookup);
          return lookup.getSession();
        },
      });
      const { storage, state } = createStorage("token-abc");
      const service = createSessionService({ api, storage });

      const earlier = service.restore();
      const later = service.restore();
      // Both requests are issued by the bounded attempt, which starts on the next turn.
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(lookups.length).toBe(2);
      await lookups[1].started;

      // The newer restore proves the session the store holds, so the credential is live.
      lookups[1].respond({ user: USER, error: null });
      expect(await later).toEqual({ status: "authenticated", user: USER });
      await lookups[0].started;

      // The restore that already lost cannot clear the credential the newer one kept.
      lookups[0].respond({ user: null, error: { status: 401 } });
      expect(await earlier).toEqual({ status: "unauthenticated" });

      expect(state.clears).toBe(0);
      expect(await storage.get()).toBe("token-abc");
    });
  });

  /**
   * A store that reads the credential once, then fails on the check before the clear (R3-4).
   *
   * Only the second read throws: the credential the request judged was read successfully, so
   * everything before the store's answer is the ordinary path.
   */
  function failingSecondReadStorage(initial: string) {
    const state = {
      retrievals: 0,
      clears: 0,
      token: initial as string | null,
    };
    const storage = {
      async get() {
        state.retrievals += 1;
        if (state.retrievals === 2) throw new Error("keychain unavailable");
        return state.token;
      },
      async set(token: string) {
        state.token = token;
      },
      async clear() {
        state.clears += 1;
        state.token = null;
      },
    } satisfies SessionTokenStorage;
    return { storage, state };
  }

  /**
   * The store can fail while the restore checks what it judged (R3-4).
   *
   * The clear is conditional on the store still holding the credential that was judged (T1
   * `S2`), so a second read comes before it. A store that throws on that read leaves the clear
   * undone and the rejected credential where it was.
   *
   * This case pins what the code does today and names where I disagree with it: the store's
   * failure is not swallowed, so `restore()` rejects and the provider lands on its "your session
   * could not be restored" surface — even though the server had answered, and its answer was a
   * rejection. If I were designing it now I would keep the `unauthenticated` verdict, because
   * what a person is told has to be the credential's answer and not the keychain's, and record
   * the store's failure instead of letting it displace the answer. The residual is benign
   * either way — the next restore clears the credential, as the second case shows — but a
   * rejected credential reading as "we could not ask" is not the truth.
   */
  it("rejects and leaves the rejected credential stored when the store throws on the second read (R3-4)", async () => {
    const { api } = createApi({
      async getSession() {
        return { user: null, error: { status: 401 } };
      },
    });
    const { storage, state } = failingSecondReadStorage("rejected-token");
    const service = createSessionService({ api, storage });

    const failure = await service.restore().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe("keychain unavailable");
    expect(state.retrievals).toBe(2);
    // The clear was skipped, so the credential the server rejected is still on the device.
    expect(state.clears).toBe(0);
    expect(state.token).toBe("rejected-token");
  });

  it("clears that credential on the next restore, so the residual is not permanent (R3-4)", async () => {
    const { api } = createApi({
      async getSession() {
        return { user: null, error: { status: 401 } };
      },
    });
    const { storage, state } = failingSecondReadStorage("rejected-token");
    const service = createSessionService({ api, storage });

    await service.restore().catch(() => undefined);
    // The store answers again, and the same credential is judged and removed.
    const outcome = await service.restore();

    expect(outcome).toEqual({ status: "unauthenticated" });
    expect(state.retrievals).toBe(4);
    expect(state.clears).toBe(1);
    expect(state.token).toBeNull();
  });

  describe("signOut", () => {
    it("clears the stored token and revokes the server session", async () => {
      const { api, calls } = createApi();
      const { storage, state } = createStorage("token-abc");
      const service = createSessionService({ api, storage });

      await service.signOut();

      expect(calls).toContain("signOut");
      expect(state.clears).toBe(1);
      expect(await storage.get()).toBeNull();
    });

    it("clears the local credential before it asks the server to revoke anything", async () => {
      const { storage, state } = createStorage("token-abc");
      const seenByServer: (string | null)[] = [];
      const { api } = createApi({
        async signOut() {
          seenByServer.push(await storage.get());
          return { error: null };
        },
      });
      const service = createSessionService({ api, storage });

      await service.signOut();
      // A revoke that is not awaited needs one turn before it observes the store.
      await new Promise((resolve) => setTimeout(resolve, 0));

      // The local decision is already made when the request leaves (T6c `m2`): an
      // interruption between the two can no longer leave a live token behind.
      expect(seenByServer).toEqual([null]);
      expect(state.clears).toBe(1);
    });

    it("sends the credential the clear removed, so the server can find the session", async () => {
      // The local clear runs first and is authoritative (T6c `m2`), but the revoke still
      // has to identify WHICH session to end. Reading the store from inside the request
      // would find nothing; the token is captured before the clear and sent with it.
      const captured: (string | undefined)[] = [];
      const { api } = createApi({
        async signOut(token) {
          captured.push(token);
          return { error: null };
        },
      });
      const { storage, state } = createStorage("token-abc");
      const service = createSessionService({ api, storage });

      await service.signOut();

      expect(captured).toEqual(["token-abc"]);
      expect(state.clears).toBe(1);
      expect(await storage.get()).toBeNull();
    });

    it("does not leave the device signed in when the revoke never answers", async () => {
      const { api } = createApi({
        async signOut() {
          return new Promise<SignOutAnswer>(() => {});
        },
      });
      const { storage, state } = createStorage("token-abc");
      const service = createSessionService({
        api,
        storage,
        revokeDeadlineMs: 20,
      });

      const settled = await settleWithin(service.signOut(), 1000);

      expect(settled).not.toBe("never settled");
      expect(state.clears).toBe(1);
      expect(await storage.get()).toBeNull();
    });

    it("still clears the stored token when the server call fails", async () => {
      const { api } = createApi({
        async signOut() {
          throw new Error("fetch failed");
        },
      });
      const { storage, state } = createStorage("token-abc");
      const service = createSessionService({ api, storage });

      await service.signOut();
      expect(state.clears).toBe(1);
      expect(await storage.get()).toBeNull();
    });

    /**
     * The server half is reported, not swallowed (T2, S3).
     *
     * The revoke used to be best-effort and silent: a session the server still held came
     * back to the caller as a completed sign-out. On the web the cookie is the session and
     * no local code can clear it, so that silence is what kept a live session alive behind
     * a "signed out" screen.
     */
    it("reports that the server ended the session", async () => {
      const { api, calls } = createApi();
      const { storage } = createStorage("token-abc");
      const service = createSessionService({ api, storage });

      expect(await service.signOut()).toEqual({ revoke: "revoked" });
      expect(calls).toContain("signOut");
    });

    it("reports an unreachable server with the failure it threw", async () => {
      const failure = new Error("fetch failed");
      const { api } = createApi({
        async signOut() {
          throw failure;
        },
      });
      const { storage, state } = createStorage("token-abc");
      const service = createSessionService({ api, storage });

      // The local clear still happened, so the device no longer holds the credential; what
      // did not happen is the revoke, and the reason travels with the answer.
      expect(await service.signOut()).toEqual({
        revoke: "unreachable",
        revokeError: failure,
      });
      expect(state.clears).toBe(1);
      expect(await storage.get()).toBeNull();
    });

    it("reports a revoke that outlived its deadline as unreachable", async () => {
      const { api } = createApi({
        async signOut() {
          return new Promise<SignOutAnswer>(() => {});
        },
      });
      const { storage } = createStorage("token-abc");
      const service = createSessionService({
        api,
        storage,
        revokeDeadlineMs: 20,
      });

      const outcome = await settleWithin(service.signOut(), 1000);

      expect(outcome).not.toBe("never settled");
      if (outcome === "never settled" || !outcome) {
        throw new Error("signOut never reported what the server did");
      }
      expect(outcome.revoke).toBe("unreachable");
      expect((outcome.revokeError as Error).message).toBe(
        "The sign-out request was not answered in time.",
      );
    });

    /**
     * The retry is the same transition, so it has to end the same session (S3).
     *
     * The store is cleared before the request leaves — that is what makes the local sign-out
     * authoritative — so after a revoke that failed there is nothing left to read, and a
     * second attempt would ask the server to end a session it cannot attribute to anything.
     * The credential is kept in memory for exactly that retry.
     */
    it("sends the credential the failed attempt could not revoke, with the store still cleared", async () => {
      const attempts: (string | undefined)[] = [];
      let refuse = true;
      const { api } = createApi({
        async signOut(token) {
          attempts.push(token);
          if (refuse) throw new Error("fetch failed");
          return { error: null };
        },
      });
      const { storage, state } = createStorage("token-abc");
      const service = createSessionService({ api, storage });

      const first = (await service.signOut()) as SessionRevoke;
      expect(first.revoke).toBe("unreachable");
      // The local half is authoritative: the device holds nothing after the first attempt.
      expect(state.clears).toBe(1);
      expect(state.token).toBeNull();

      refuse = false;
      expect(((await service.signOut()) as SessionRevoke).revoke).toBe(
        "revoked",
      );

      // Both attempts aimed at the same session, and the store never got the token back.
      expect(attempts).toEqual(["token-abc", "token-abc"]);
      expect(state.sets).toEqual([]);
      expect(state.token).toBeNull();

      // The window closes with the session it was opened for.
      await service.signOut();
      expect(attempts).toEqual(["token-abc", "token-abc", undefined]);
    });

    it("drops the retained credential once a new session is established", async () => {
      const attempts: (string | undefined)[] = [];
      let refuseRevoke = true;
      let refuseSignIn = true;
      const { api } = createApi({
        async signInEmail() {
          return refuseSignIn
            ? { user: null, error: { status: 500, message: "boom" } }
            : { user: USER, error: null };
        },
        async signOut(token) {
          attempts.push(token);
          if (refuseRevoke) throw new Error("fetch failed");
          return { error: null };
        },
      });
      const { storage } = createStorage("token-abc");
      const service = createSessionService({ api, storage });
      const credentials = {
        email: "myself@example.com",
        password: "a-long-password",
      };

      await service.signOut();
      // A sign-in that was refused established nothing, so the session the retry can still
      // end is the one it had before.
      await service.signIn(credentials).catch(() => {});

      refuseSignIn = false;
      await service.signIn(credentials);
      refuseRevoke = false;
      const outcome = (await service.signOut()) as SessionRevoke;

      // The new session replaced the one the retained credential belonged to: revoking it
      // from here would end a session the person already left.
      expect(attempts).toEqual(["token-abc", undefined]);
      expect(outcome.revoke).toBe("revoked");
    });
  });
});

/**
 * The store's answer travels with the revoke (T2 follow-up, S3).
 *
 * Whether the identity may stay after a revoke that never arrived is a fact about the
 * store: on the web the browser owns the cookie and nothing local ended it, on native the
 * cleared token was the only proof. The service does not decide that — it carries the
 * store's own answer, so no caller has to guess it from the platform.
 *
 * The service is tested here without a platform at all, so the answer is a plain fact:
 * the store declares it or it does not.
 */
describe("signOut and the store's answer about the session (S3)", () => {
  const failure = new Error("fetch failed");

  it("carries a store that says clearing the token does not end the session", async () => {
    const { api } = createApi({
      async signOut() {
        throw failure;
      },
    });
    const { storage } = createStorage("token-abc", {
      endsSessionOnClear: false,
    });
    const service = createSessionService({ api, storage });

    expect(await service.signOut()).toEqual({
      revoke: "unreachable",
      revokeError: failure,
      endsSessionOnClear: false,
    });
  });

  it("carries a store that says clearing the token ends the session, on a completed revoke too", async () => {
    const { api } = createApi();
    const { storage } = createStorage("token-abc", {
      endsSessionOnClear: true,
    });
    const service = createSessionService({ api, storage });

    // The answer is a property of the store, not of this attempt: it travels with a
    // revoke that reached the server just as it does with one that did not.
    expect(await service.signOut()).toEqual({
      revoke: "revoked",
      endsSessionOnClear: true,
    });
  });

  it("reports no answer at all when the store does not declare one", async () => {
    const { api } = createApi();
    const { storage } = createStorage("token-abc");
    const service = createSessionService({ api, storage });

    const outcome = await service.signOut();

    // Absence is a fact too: the store could not say, so the caller gets no answer to
    // read instead of an invented `false`.
    expect(outcome).toEqual({ revoke: "revoked" });
    expect(outcome).not.toHaveProperty("endsSessionOnClear");
  });
});

describe("mapSessionUser", () => {
  it("keeps the identity and the role the admin plugin exposes", () => {
    expect(
      mapSessionUser({
        id: "id-1",
        name: "Curated Admin",
        email: "admin@example.com",
        role: "admin",
      }),
    ).toEqual({
      id: "id-1",
      name: "Curated Admin",
      email: "admin@example.com",
      role: "admin",
    });
  });

  it("treats a missing or non-string role as no role", () => {
    expect(
      mapSessionUser({ id: "id-1", name: "A", email: "a@example.com" })?.role,
    ).toBeNull();
    expect(
      mapSessionUser({ id: "id-1", name: "A", email: "a@example.com", role: 7 })
        ?.role,
    ).toBeNull();
  });

  it("refuses a payload that is not an identity", () => {
    expect(mapSessionUser(null)).toBeNull();
    expect(mapSessionUser({})).toBeNull();
    expect(mapSessionUser({ id: "id-1" })).toBeNull();
  });
});

describe("describeAuthFailure", () => {
  it("maps the library's codes to actionable text", () => {
    expect(
      describeAuthFailure({ code: "INVALID_EMAIL_OR_PASSWORD", status: 401 }),
    ).toBe("Email or password is incorrect.");
    expect(
      describeAuthFailure({ code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" }),
    ).toBe("An account with this email already exists.");
    expect(describeAuthFailure({ code: "PASSWORD_TOO_SHORT" })).toBe(
      "Password must be at least 8 characters.",
    );
    expect(describeAuthFailure({ code: "INVALID_EMAIL" })).toBe(
      "Enter a valid email address.",
    );
  });

  it("explains a refused Google link in the app's own words", () => {
    expect(
      describeAuthFailure({
        code: "OAUTH_LINK_ERROR",
        message: "account not linked",
        status: 401,
      }),
    ).toBe(REFUSED_LINK_MESSAGE);
  });

  it("explains an unreachable server instead of showing a library message", () => {
    expect(describeAuthFailure({ status: 0 })).toBe(
      "Could not reach the server. Check your connection and try again.",
    );
  });

  it("falls back to a generic message instead of the server's own words (S7)", () => {
    // The server writes its failures in English; an unmapped code must never reach a
    // screen, so both shapes land on the app's generic line.
    expect(describeAuthFailure({ message: "Something specific" })).toBe(
      "Authentication failed. Please try again.",
    );
    expect(
      describeAuthFailure({
        code: "SOME_NEW_BETTER_AUTH_CODE",
        message: "Something specific",
      }),
    ).toBe("Authentication failed. Please try again.");
    expect(describeAuthFailure(null)).toBe(
      "Authentication failed. Please try again.",
    );
  });

  it("never calls an inherited object key as if it were a mapped code (S7)", () => {
    // `FAILURE_MESSAGES` is a plain literal, so `toString` and its siblings resolve to
    // `Object.prototype` members; calling one rendered "[object Object]" or a non-string as
    // a React child. Only the table's own keys may count.
    for (const code of ["toString", "constructor", "hasOwnProperty"]) {
      expect(describeAuthFailure({ code, status: 400 })).toBe(
        "Authentication failed. Please try again.",
      );
    }
  });
});

/**
 * The failure table in Spanish (S1, S7).
 *
 * The person reading the app chose Spanish, so every line the failure funnel produces has
 * to be Spanish — including the ones the server names with a code this app does not map,
 * whose `message` is Better Auth's English. That fallback is the whole of S7: there is no
 * branch left that can render the server's own sentence.
 */
describe("describeAuthFailure in Spanish (S1, S7)", () => {
  const spanish = dictionaryFor("es");

  it("maps every code the auth endpoints can answer with to a Spanish line", () => {
    expect(
      describeAuthFailure(
        { code: "INVALID_EMAIL_OR_PASSWORD", status: 401 },
        spanish,
      ),
    ).toBe(spanish.auth.errors.invalidCredentials);
    expect(
      describeAuthFailure(
        { code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" },
        spanish,
      ),
    ).toBe(spanish.auth.errors.accountExists);
    expect(describeAuthFailure({ code: "PASSWORD_TOO_SHORT" }, spanish)).toBe(
      spanish.auth.errors.passwordTooShort(8),
    );
    expect(describeAuthFailure({ code: "PASSWORD_TOO_LONG" }, spanish)).toBe(
      spanish.auth.errors.passwordTooLong(128),
    );
    expect(describeAuthFailure({ code: "INVALID_EMAIL" }, spanish)).toBe(
      spanish.auth.errors.invalidEmail,
    );
    expect(
      describeAuthFailure({ code: "SESSION_TOKEN_STORAGE_FAILED" }, spanish),
    ).toBe(spanish.auth.errors.sessionNotSaved);
  });

  it("lands an unmapped code on the generic Spanish line, never on the server's English", () => {
    const serverMessage = "Internal Server Error";

    expect(
      describeAuthFailure(
        { code: "SOME_NEW_BETTER_AUTH_CODE", message: serverMessage },
        spanish,
      ),
    ).toBe(spanish.auth.errors.generic);
    expect(describeAuthFailure({ message: serverMessage }, spanish)).toBe(
      spanish.auth.errors.generic,
    );
    expect(describeAuthFailure(null, spanish)).toBe(
      spanish.auth.errors.generic,
    );
  });

  it("explains an unreachable server in Spanish", () => {
    expect(describeAuthFailure({ status: 0 }, spanish)).toBe(
      spanish.auth.errors.unreachable,
    );
  });

  it("writes a refused sign-in in Spanish when the service reads Spanish", async () => {
    const { api } = createApi({
      async signInEmail() {
        return {
          user: null,
          error: { code: "INVALID_EMAIL_OR_PASSWORD", status: 401 },
        };
      },
    });
    const { storage } = createStorage();
    const service = createSessionService({
      api,
      storage,
      dictionary: spanish,
    });

    const failure = await service
      .signIn({ email: "myself@example.com", password: "wrong" })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AuthenticationError);
    expect((failure as Error).message).toBe(
      spanish.auth.errors.invalidCredentials,
    );
  });

  it("writes the restore deadline in Spanish", async () => {
    const { api } = createApi({
      getSession() {
        return new Promise<AuthResult>(() => {});
      },
    });
    const { storage } = createStorage("still-valid-token");
    const service = createSessionService({
      api,
      storage,
      restoreDeadlineMs: 20,
      dictionary: spanish,
    });

    const outcome = await settleWithin(service.restore(), 1000);

    expect(outcome).toEqual({
      status: "unavailable",
      reason: "timeout",
      message: spanish.auth.errors.restoreTimedOut,
    });
  });

  it("keeps an unreadable server failure from leaking English through a restore", async () => {
    const serverMessage = "Internal Server Error";
    const { api } = createApi({
      async getSession() {
        return { user: null, error: { status: 500, message: serverMessage } };
      },
    });
    const { storage } = createStorage("still-valid-token");
    const service = createSessionService({
      api,
      storage,
      dictionary: spanish,
    });

    expect(await service.restore()).toEqual({
      status: "unavailable",
      reason: "server-error",
      message: spanish.auth.errors.generic,
    });
  });
});
