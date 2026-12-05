import type { SessionTokenStorage } from "./session-token-storage.contract";
import { createSessionGeneration } from "./session-generation";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@myself/shared";
import { dictionaryFor, type Dictionary } from "@/i18n/dictionary";

/**
 * The session identity the app works with (S13).
 *
 * Deliberately not Better Auth's `Session["user"]` type: the app needs four fields,
 * and importing the library's inferred types (or the API package's) would couple the
 * screen layer to the server's wire shape. `role` is the admin plugin's field and is
 * read defensively because it is not part of the library's base user type.
 */
export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: string | null;
}

export interface EmailSignInInput {
  email: string;
  password: string;
}

/**
 * A Google sign-in, reduced to the one thing the server needs (S4).
 *
 * The ID token is obtained by the platform (the browser's Google Identity Services, or a
 * native module once one exists) and is sent unchanged; the API verifies its signature and
 * audience and answers with the same session a password sign-in gets.
 */
export interface GoogleSignInInput {
  idToken: string;
}

/**
 * Everything a sign-in may carry (S4).
 *
 * A union rather than a second transition: the screens call one `signIn`, the provider
 * exposes one, and the shape of the input says which credential to exchange. The email
 * member keeps its exact previous shape, so every existing caller is unchanged and no
 * screen has to learn a new transition to offer Google.
 */
export type SignInInput = EmailSignInInput | GoogleSignInInput;

export interface SignUpInput extends EmailSignInInput {
  name: string;
}

export interface AuthFailure {
  code?: string;
  message?: string;
  status?: number;
}

export interface AuthResult {
  user: SessionUser | null;
  error: AuthFailure | null;
}

/**
 * What the server answered about a revoke (T2, S3).
 *
 * There is no identity here: a revoke ends a session, it never establishes one. The failure is
 * the response envelope's, because that is where the library reports an HTTP failure — it
 * resolves with `{ data, error }` rather than rejecting, so a caller that only caught
 * rejections reported a refused sign-out as a completed one.
 */
export interface SignOutAnswer {
  error: AuthFailure | null;
}

/**
 * Why a restore could not judge the stored credential (T6c `M2`).
 *
 * `offline` is a transport failure (no response at all), `timeout` is the restore
 * outliving its deadline (T6c `M1`) and `server-error` is a response from a server that
 * failed before it could answer the question — none of the three is a rejection of the
 * credential, so none of them may be rendered as "signed out".
 */
export type SessionRestoreProblemReason =
  "offline" | "timeout" | "server-error";

/** The state the root gate shows with a retry affordance. */
export interface SessionRestoreProblem {
  reason: SessionRestoreProblemReason;
  message: string;
}

/**
 * What a cold-start restore found.
 *
 * Three outcomes, not two (T6c `M2`): a stored session the server still accepts, a
 * credential the server rejected (or an explicit "no session"), and a session the app
 * could not check at all. The third keeps the token and is the one the gate must offer a
 * retry for, because asking a user with a valid session for a password does not work
 * against a server that is not answering.
 */
export type SessionRestore =
  | { status: "authenticated"; user: SessionUser }
  | { status: "unauthenticated" }
  | ({ status: "unavailable" } & SessionRestoreProblem);

/**
 * The narrow port the session service needs from the auth client.
 *
 * It exists so the service can be tested without HTTP, and so the `better-auth/client`
 * adapter is the only place that knows the library's response shape.
 */
export interface AuthApiPort {
  signInEmail(input: EmailSignInInput): Promise<AuthResult>;
  /**
   * Exchanges a provider ID token for a session (S4).
   *
   * No redirect and no browser: the token is the whole request, which is what lets the same
   * path serve a web page and, later, a native client.
   */
  signInWithGoogle(idToken: string): Promise<AuthResult>;
  signUpEmail(input: SignUpInput): Promise<AuthResult>;
  getSession(): Promise<AuthResult>;
  /**
   * Ends the server session and reports what the server said (S3).
   *
   * `token` is the credential the caller just cleared: the client reads the store lazily, so
   * without it the request would identify nothing. Only an answer without a failure means the
   * session is gone; a rejection is read the same way by the caller.
   */
  signOut(token?: string): Promise<SignOutAnswer>;
}

/** A failed sign-in or sign-up whose message is safe to show to the user. */
export class AuthenticationError extends Error {
  /**
   * The failure the service refused with, when there was one (S7).
   *
   * Carried so a screen can word it again in the language the person is reading: the
   * service writes its message in the dictionary it was built with, but the screen is the
   * only one that knows the language currently selected. `null` for the app's own generic
   * refusals, which a screen re-derives from the same dictionary.
   */
  readonly failure: AuthFailure | null;

  constructor(message: string, failure: AuthFailure | null = null) {
    super(message);
    this.name = "AuthenticationError";
    this.failure = failure;
  }
}

/**
 * What the server half of a sign-out did (T2, S3).
 *
 * `"unreachable"` is not a rejection of the sign-out: the local credential is already
 * cleared, and what did not happen is the revoke. On the web the browser owns the session
 * cookie and only the server can end it, so a revoke that never arrived leaves the session
 * live and the caller must not report a completed sign-out. The same answer is worth
 * reporting on native, where the session survives on the server until its expiry, so
 * nothing about this is decided per platform.
 */
export interface SessionRevoke {
  revoke: "revoked" | "unreachable";
  /**
   * Why the server did not end the session, when `revoke` is `"unreachable"`.
   *
   * Either what the transport threw (no answer arrived) or the failure the endpoint answered
   * with, read out of the response envelope.
   */
  revokeError?: unknown;
  /**
   * The cleared store's answer to "did clearing the token end the session?" (S3).
   *
   * Carried from the store so the caller decides on a fact instead of on the platform: `true`
   * where the token was the session, `false` where something outside the app owns it. Absent
   * when the store cannot say, which must be read the way the contract reads it — the session
   * may still be live — and never as a licence to keep an identity.
   */
  endsSessionOnClear?: boolean;
}

export interface SessionService {
  /**
   * Signs in with an email and a password, or with a Google ID token (S4, S13).
   *
   * The social credential travels the same transition as the password one: a
   * {@link GoogleSignInInput} goes to the auth client's `signIn.social`, which verifies it
   * with the server and captures the same `set-auth-token` credential it captures for a
   * password sign-in. A refusal arrives as an {@link AuthenticationError} whose message is
   * the app's, not the server's.
   */
  signIn(input: SignInInput): Promise<SessionUser>;
  signUp(input: SignUpInput): Promise<SessionUser>;
  /**
   * Clears the local credential and reports what the server did (T2).
   *
   * `void` is tolerated for a service that reports nothing, and callers must read it as
   * "unknown" rather than as a completed revoke.
   */
  signOut(): Promise<SessionRevoke | void>;
  restore(): Promise<SessionRestore>;
}

const GENERIC_FAILURE = (dictionary: Dictionary) =>
  dictionary.auth.errors.generic;
const UNREACHABLE_SERVER = (dictionary: Dictionary) =>
  dictionary.auth.errors.unreachable;
const RESTORE_TIMED_OUT = (dictionary: Dictionary) =>
  dictionary.auth.errors.restoreTimedOut;

/**
 * The dictionary a legacy caller gets when it does not say which language it reads.
 *
 * The auth screens word their own failures from the selected dictionary (S1). This default
 * keeps the vocabulary's original English for the callers that have no language yet — the
 * direct callers in the existing tests, and the session gate, whose copy is T5's. It is a
 * default, never a module-level constant, so a passed dictionary always wins.
 */
function legacyDictionary(): Dictionary {
  return dictionaryFor("en");
}

/**
 * The local credential store refused the write (T6c `m7`).
 *
 * A client-side code, not an API one: nothing about the request failed. It exists because
 * a keychain failure used to arrive as a transport failure, and the message then told the
 * user to check a connection that had just carried a successful sign-in.
 */
export const SESSION_TOKEN_STORAGE_FAILURE = "SESSION_TOKEN_STORAGE_FAILED";

/** A response-less failure: the transport never reached the server. */
const NO_RESPONSE_STATUS = 0;

/**
 * One sentence per Better Auth code these endpoints can answer with (S1, S7).
 *
 * The table is keyed by the library's own codes (`@better-auth/core`'s `BASE_ERROR_CODES`,
 * and the codes the API's own tests observe) rather than by its messages, which are English
 * and not stable. Every code that reaches this table has a dictionary line; every code that
 * does not is deliberately absent and falls to the generic line, never to the server's own
 * sentence (S7).
 *
 * Absent on purpose: `INVALID_TOKEN`/`TOKEN_EXPIRED` (the reset and verification flows word
 * their own links), `SESSION_EXPIRED` (read as "signed out" before any text is needed),
 * `RESET_PASSWORD_DISABLED` (the reset service's own table), and the transport/config codes
 * (`PROVIDER_NOT_FOUND`, `ID_TOKEN_NOT_SUPPORTED`, `FAILED_TO_GET_USER_INFO`) whose only
 * truthful answer is that authentication failed.
 */
const FAILURE_MESSAGES: Record<string, (dictionary: Dictionary) => string> = {
  INVALID_EMAIL_OR_PASSWORD: (dictionary) =>
    dictionary.auth.errors.invalidCredentials,
  INVALID_PASSWORD: (dictionary) => dictionary.auth.errors.invalidCredentials,
  USER_NOT_FOUND: (dictionary) => dictionary.auth.errors.invalidCredentials,
  INVALID_USER: (dictionary) => dictionary.auth.errors.invalidCredentials,
  CREDENTIAL_ACCOUNT_NOT_FOUND: (dictionary) =>
    dictionary.auth.errors.invalidCredentials,
  EMAIL_NOT_VERIFIED: (dictionary) => dictionary.auth.errors.invalidCredentials,
  USER_ALREADY_EXISTS: (dictionary) => dictionary.auth.errors.accountExists,
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: (dictionary) =>
    dictionary.auth.errors.accountExists,
  SOCIAL_ACCOUNT_ALREADY_LINKED: (dictionary) =>
    dictionary.auth.errors.accountExists,
  LINKED_ACCOUNT_ALREADY_EXISTS: (dictionary) =>
    dictionary.auth.errors.accountExists,
  OAUTH_LINK_ERROR: (dictionary) => dictionary.auth.errors.oauthLink,
  PASSWORD_TOO_SHORT: (dictionary) =>
    dictionary.auth.errors.passwordTooShort(PASSWORD_MIN_LENGTH),
  PASSWORD_TOO_LONG: (dictionary) =>
    dictionary.auth.errors.passwordTooLong(PASSWORD_MAX_LENGTH),
  INVALID_EMAIL: (dictionary) => dictionary.auth.errors.invalidEmail,
  // The sign-in worked and the device cannot remember it. This is deliberately not the
  // "check your connection" text: the connection is the one thing that did its job.
  [SESSION_TOKEN_STORAGE_FAILURE]: (dictionary) =>
    dictionary.auth.errors.sessionNotSaved,
};

/**
 * Turns a failed auth response into text a person can act on.
 *
 * A `status` of 0 means no response arrived at all (the transport failed), which is
 * the one failure whose cause the user can fix themselves. A local-storage failure has no
 * status at all and carries its own code, so it is read from the code table instead of
 * being mistaken for a connection problem (T6c `m7`).
 *
 * An unreadable failure never shows the server's `message` (S7): Better Auth writes those
 * in English, and the app has no way to know what an unmapped code means, so the generic
 * line of the caller's dictionary is the only honest answer.
 *
 * Only the table's own keys count (`Object.hasOwn`): the plain literal also answers for
 * `toString` and `constructor`, and calling one of those inherited functions returned a
 * non-string that a screen would have rendered as a React child.
 */
export function describeAuthFailure(
  failure: AuthFailure | null,
  dictionary: Dictionary = legacyDictionary(),
): string {
  if (!failure) return GENERIC_FAILURE(dictionary);
  if (failure.status === NO_RESPONSE_STATUS)
    return UNREACHABLE_SERVER(dictionary);
  const code = failure.code;
  if (code && Object.hasOwn(FAILURE_MESSAGES, code)) {
    return FAILURE_MESSAGES[code](dictionary);
  }
  return GENERIC_FAILURE(dictionary);
}

/** Maps a raw session user payload to the app's identity, or `null` if unusable. */
export function mapSessionUser(raw: unknown): SessionUser | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Record<string, unknown>;
  const { id, name, email } = candidate;
  if (typeof id !== "string" || typeof name !== "string") return null;
  if (typeof email !== "string") return null;

  return {
    id,
    name,
    email,
    role: typeof candidate.role === "string" ? candidate.role : null,
  };
}

export interface SessionServiceDeps {
  api: AuthApiPort;
  storage: SessionTokenStorage;
  /**
   * The language this service words its failures in (S1).
   *
   * Optional for the callers that predate the locale selector. The app-wide instance is
   * constructed without it, so its restore problems keep the English default until the gate
   * words them from `reason` (T5); the auth screens never show that message, and they
   * re-word a refused sign-in/sign-up from `AuthenticationError.failure` with the
   * dictionary they read.
   */
  dictionary?: Dictionary;
  /** Test seam: how long a restore may stay unanswered (T6c `M1`). */
  restoreDeadlineMs?: number;
  /** Test seam: how long a best-effort revoke may stay unanswered (T6c `m2`). */
  revokeDeadlineMs?: number;
}

/**
 * The hard deadline of a cold-start restore (T6c `M1`).
 *
 * The auth client already aborts its own request after `AUTH_REQUEST_TIMEOUT_MS` (10 s,
 * the same budget the app's HTTP client uses), so this deadline should only fire when the
 * transport ignores its abort. It is larger than that budget for exactly that reason, and
 * it is the guarantee that a launch can never be stuck on the loading screen: the gate
 * leaves `loading` even if the restore promise never settles.
 */
export const RESTORE_DEADLINE_MS = 15_000;

/**
 * How long the best-effort revoke of a sign-out may stay unanswered (T6c `m2`).
 *
 * Deliberately smaller than the restore deadline: the local sign-out has already happened
 * by the time the request leaves, so this only bounds how long the caller waits to learn
 * that the server was told.
 */
export const SIGN_OUT_REVOKE_DEADLINE_MS = 5_000;

/** How one restore call ended, before it is read as a session state. */
type RestoreAttempt =
  | { kind: "answer"; result: AuthResult }
  | { kind: "threw" }
  | { kind: "deadline" };

/** How one revoke call ended, before it is read as a `SessionRevoke`. */
type RevokeAttempt =
  | { kind: "revoked" }
  | { kind: "failed"; error: unknown }
  | { kind: "deadline" };

/** The reason carried for a revoke that outlived its deadline (T2). */
const REVOKE_TIMED_OUT = "The sign-out request was not answered in time.";

/**
 * Runs `operation` and settles no later than `deadlineMs`.
 *
 * Three invariants, all needed by its two callers (`M1`, `m2`): a synchronous throw inside
 * `operation` becomes a failed attempt instead of escaping the timer; both handlers are
 * attached before the deadline can win, so an abandoned request never becomes an
 * unhandled rejection; and the deadline **resolves** with `onFailure("deadline")` instead
 * of rejecting, because an unanswered request is a state the caller shows or records, not
 * an error it has to catch.
 */
function bounded<T>(
  operation: () => Promise<T>,
  deadlineMs: number,
  onFailure: (cause: "deadline" | "error") => T,
): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const settle = (value: T) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(value);
    };

    timer = setTimeout(() => settle(onFailure("deadline")), deadlineMs);

    Promise.resolve()
      .then(operation)
      .then(settle, () => settle(onFailure("error")));
  });
}

/** Calls `getSession` and gives up after `deadlineMs`. */
function attemptRestore(
  api: AuthApiPort,
  deadlineMs: number,
): Promise<RestoreAttempt> {
  return bounded(
    () =>
      api
        .getSession()
        .then<RestoreAttempt>((result) => ({ kind: "answer", result })),
    deadlineMs,
    (cause) =>
      cause === "deadline" ? { kind: "deadline" } : { kind: "threw" },
  );
}

/** Reads one attempt as the session state it means (T6c `M2`). */
function classifyRestore(
  attempt: RestoreAttempt,
  dictionary: Dictionary,
): SessionRestore {
  if (attempt.kind === "deadline") {
    return {
      status: "unavailable",
      reason: "timeout",
      message: RESTORE_TIMED_OUT(dictionary),
    };
  }

  if (attempt.kind === "threw") {
    // Defensive: `auth-client.ts` converts every transport throw into the status-0 answer
    // below, so this branch only runs for a port that throws. It never judged the stored
    // credential, so it is "unreachable", never "signed out".
    return {
      status: "unavailable",
      reason: "offline",
      message: UNREACHABLE_SERVER(dictionary),
    };
  }

  const { result } = attempt;
  if (result.user) return { status: "authenticated", user: result.user };

  const failure = result.error;
  // No error at all is the server's explicit answer: this credential has no session.
  if (!failure) return { status: "unauthenticated" };

  const rejected = failure.status === 401 || failure.code === "SESSION_EXPIRED";
  if (rejected) return { status: "unauthenticated" };

  if (failure.status === NO_RESPONSE_STATUS) {
    return {
      status: "unavailable",
      reason: "offline",
      message: UNREACHABLE_SERVER(dictionary),
    };
  }

  // A server that answered and failed judged no credential: keep it and let the user retry.
  return {
    status: "unavailable",
    reason: "server-error",
    message: describeAuthFailure(failure, dictionary),
  };
}

/** Reads one attempt as the revoke outcome it means (T2, S3). */
function classifyRevoke(attempt: RevokeAttempt): SessionRevoke {
  if (attempt.kind === "revoked") return { revoke: "revoked" };

  return {
    revoke: "unreachable",
    revokeError:
      attempt.kind === "failed" ? attempt.error : new Error(REVOKE_TIMED_OUT),
  };
}

/**
 * Attaches the store's answer about what clearing the token did (S3).
 *
 * The answer is a property of the store, not of this attempt, so it travels with every
 * revoke; it is written only when the store declares one, because an absent answer means "this
 * store cannot say" and inventing `false` would hide that from the caller.
 */
function withStoreCapability(
  outcome: SessionRevoke,
  storage: SessionTokenStorage,
): SessionRevoke {
  if (storage.endsSessionOnClear === undefined) return outcome;
  return { ...outcome, endsSessionOnClear: storage.endsSessionOnClear };
}

/**
 * Orchestrates the session lifecycle (S13).
 *
 * The token itself is captured by the auth client's response hook, so this service
 * never writes it: it only clears it, which is the one transition a stale credential
 * must not survive. Kept free of React so the whole lifecycle is testable without a
 * renderer.
 */
export function createSessionService({
  api,
  storage,
  dictionary = legacyDictionary(),
  restoreDeadlineMs = RESTORE_DEADLINE_MS,
  revokeDeadlineMs = SIGN_OUT_REVOKE_DEADLINE_MS,
}: SessionServiceDeps): SessionService {
  // One notion of which operation is current for everything this service does (T1 `S2`).
  // It holds its own instance: its transitions run *inside* the provider's, so a counter
  // shared with the provider would let a nested `begin()` make the provider's own fence
  // stale. What the two agree on is the rule, not the number.
  const generation = createSessionGeneration();

  /**
   * The credential a revoke that failed still has to send (S3).
   *
   * The store is cleared before the request leaves — that is what makes the local sign-out
   * authoritative — so the retry the person is offered has nothing left to read, and an
   * attempt without it asks the server to end a session it cannot attribute to anything. The
   * value is kept in memory only and never written back: the store staying empty is the very
   * fact that makes the local sign-out complete.
   *
   * What clears it, and when: a revoke that reached the server (the session it identified is
   * over), and a sign-in or sign-up that established a new identity (that session replaced
   * this one, so revoking it later would end one the person already left). It cannot outlive
   * the process either — the same lifetime as the notice that offers the retry — so a reload
   * or a restart drops both.
   */
  let pendingRevoke: string | null = null;

  async function authenticate(result: AuthResult): Promise<SessionUser> {
    if (result.user) return result.user;
    throw new AuthenticationError(
      describeAuthFailure(result.error, dictionary),
      result.error,
    );
  }

  async function signInWithGoogle(idToken: string): Promise<SessionUser> {
    return authenticate(await api.signInWithGoogle(idToken));
  }

  return {
    async signIn(input) {
      // A sign-in replaces whatever the store holds, so any restore still in flight is
      // judging a credential that is being superseded: its answer may not clear what this
      // transition stores (T1 `S2`).
      generation.begin();
      // One transition, two credential sources (S4). Detected structurally, so the email
      // shape every existing caller passes keeps taking the email path unchanged.
      const user =
        "idToken" in input
          ? await signInWithGoogle(input.idToken)
          : await authenticate(await api.signInEmail(input));
      // Only a session that actually exists supersedes the credential a failed revoke is still
      // holding (S3): a refused sign-in leaves the person where they were, with the same live
      // session to end.
      pendingRevoke = null;
      return user;
    },

    async signUp(input) {
      // The same supersession as a sign-in (T1 `S2`).
      generation.begin();
      const user = await authenticate(await api.signUpEmail(input));
      // The same rule as a sign-in: a new identity replaces the one a failed revoke was
      // still holding (S3).
      pendingRevoke = null;
      return user;
    },

    /**
     * Signs out (T6c `m2`, T2).
     *
     * The local decision is authoritative and comes first: the stored token is cleared
     * before anything is asked of the server, so an interruption between the two can never
     * leave a live credential on the device while the UI shows the signed-in tree.
     *
     * The revoke that follows is bounded by its own deadline, but it is no longer silent:
     * it resolves with what the server did, and a server that could not be reached is
     * reported as `"unreachable"` with its reason instead of being folded into a completed
     * sign-out (T2). That is the web target's whole session — the browser owns the cookie
     * and only the revoke ends it — and it is worth saying on native too. A failure of the
     * local clear itself still propagates: that is the one outcome the caller must not
     * mistake for a completed sign-out.
     *
     * The answer also carries what the store itself says about clearing the token (S3), so
     * whoever keeps or drops the identity reads a fact about the store rather than guessing
     * it from the platform.
     *
     * A retry is the same transition, so it has to end the same session (S3): the credential
     * the store no longer holds is the one the failed attempt kept in memory (the service's
     * pending revoke), which is what lets the person's "Try again" do anything at all.
     */
    async signOut(): Promise<SessionRevoke> {
      // A sign-out ends the session every restore still in flight was judging.
      generation.begin();
      // Read before the clear: the revoke has to identify which session to end, and the
      // store is empty by the time the request could look. The local clear stays first
      // and authoritative (T6c `m2`); the captured value travels with this one request.
      // A retry finds nothing in the store by definition, so the credential the previous
      // attempt kept is what it sends (S3).
      const captured = (await storage.get()) ?? pendingRevoke;
      await storage.clear();

      const attempt = await bounded<RevokeAttempt>(
        () =>
          api.signOut(captured ?? undefined).then(
            (answer): RevokeAttempt =>
              answer.error
                ? { kind: "failed", error: answer.error }
                : { kind: "revoked" },
            (error: unknown): RevokeAttempt => ({ kind: "failed", error }),
          ),
        revokeDeadlineMs,
        () => ({ kind: "deadline" }),
      );

      const outcome = withStoreCapability(classifyRevoke(attempt), storage);

      // The retained credential lives exactly as long as it can still be used (S3): an answer
      // that says the session ended leaves nothing to revoke, and one that does not keeps it
      // for the next press. The store is deliberately not part of this — it stays cleared.
      pendingRevoke = outcome.revoke === "revoked" ? null : captured;

      return outcome;
    },

    /**
     * Cold-start restore (T6c `M1`, `M2`).
     *
     * Only a rejection of the credential — a 401, an expired session, or an explicit
     * "no session" answer — clears the token. An unreachable server, a deadline and a
     * server-side failure keep it and report `unavailable`, because offline is not signed
     * out and the credential is still worth keeping.
     *
     * The clear is conditional on the credential it judged (T1 `S2`): a restore that was
     * still in flight when the person signed out and signed in again used to clear the
     * credential the *new* session stored, leaving the UI showing a user every request then
     * answered 401 for. It may only remove the credential it read, and only while it is
     * still the current restore.
     */
    async restore() {
      const operation = generation.begin();
      // The credential the request will carry, read once so the answer can be compared
      // against what the store holds when it lands. The request itself resolves its bearer
      // identity from the same store, so this is the value being judged.
      const judged = await storage.get();

      const outcome = classifyRestore(
        await attemptRestore(api, restoreDeadlineMs),
        dictionary,
      );

      if (outcome.status === "unauthenticated" && operation.isCurrent) {
        // A newer restore may have proven the credential live while this one was rejected.
        if ((await storage.get()) === judged) await storage.clear();
      }

      return outcome;
    },
  };
}
