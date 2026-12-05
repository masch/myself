/**
 * The Google ID token port (S4).
 *
 * The app needs exactly one thing from Google: an `id_token` the API can verify. It must
 * not care where it came from, because the answer differs by platform — the browser gets
 * one from Google Identity Services, and a native client would have to get one from a
 * native module that does not exist here yet. The two implementations (`available` and
 * `requestIdToken`) live in the bundler-resolved pair next to this file, the same way
 * `deep-links.ts`/`deep-links.web.ts` and
 * `request-credentials.ts`/`request-credentials.web.ts` already split.
 *
 * `available` is the whole gate for the entry point (S4): a platform whose own client ID is
 * not configured reports `false`, and the sign-in screen renders no control at all.
 * Nothing else may decide it — not a build flag, not the platform, not a feature toggle —
 * because a button that cannot complete is worse than no button.
 *
 * There are two entry points, and `available` gates both. A platform that can only produce
 * a token when the person presses something of ours is `requestIdToken()`: the screen draws
 * its own control and awaits the promise. A platform whose sign-in is a control the
 * platform itself draws — the browser, where Google Identity Services renders the button —
 * also offers {@link GoogleIdTokenProvider.mountControl}, and the screen then only
 * reserves a container and never renders a control of its own beside it. Neither entry
 * point may depend on the other: whichever the platform offers has to be able to complete a
 * sign-in on its own, or the screen would be rendering a dead control again.
 */
export interface GoogleIdTokenProvider {
  /** True only when this platform can actually produce an ID token right now. */
  readonly available: boolean;
  /**
   * Asks Google for one ID token, through whatever this platform uses.
   *
   * Rejects with a {@link GoogleSignInError} — never a library error, which the screens
   * would have to show as-is — when the person closes the window, when the browser cannot
   * show it, or when this platform has no way to produce one.
   */
  requestIdToken(): Promise<string>;
  /**
   * Draws this platform's own sign-in control into `container`.
   *
   * Present only where the platform *is* the entry point — on the web, Google Identity
   * Services draws the "Continue with Google" button, and its credential arrives in the
   * callback `initialize` registered. Absent everywhere the token comes from
   * {@link GoogleIdTokenProvider.requestIdToken} instead; the screen then renders its own
   * control. Present means the rendered control is the entry point, and the screen draws
   * none of its own beside it.
   *
   * The container is opaque here on purpose: the screen reserves it, and only the platform
   * that draws into it knows what it is. It may be empty on a platform's first pass — the
   * screen fills it through a ref — so a port that is given nothing to draw into draws
   * nothing.
   *
   * Returns the disposer. It must remove everything it drew and drop the credential
   * callback, so nothing outlives the screen that reserved the container.
   */
  mountControl?(
    container: GoogleControlContainer,
    handlers: GoogleSignInControlHandlers,
  ): () => void;
}

/**
 * The place a platform that draws its own control is given to draw into.
 *
 * Deliberately untyped: the sign-in screen owns the place, and the only code that
 * interprets it is the platform half that draws there. Typing it as a DOM element here
 * would put the browser's DOM in the contract every target has to satisfy.
 */
export type GoogleControlContainer = unknown;

/**
 * What a rendered control reports, in this app's words.
 *
 * The control is Google's, but everything after it is ours: the token goes through the same
 * exchange a password does, and a control that produced no token reaches the same error
 * element as any other refused sign-in (S4, S8).
 */
export interface GoogleSignInControlHandlers {
  /** The ID token Google produced for a person who used the control it drew. */
  onCredential(idToken: string): void;
  /** The control could not produce a token, and `error` is what a person reads. */
  onRefusal(error: GoogleSignInError): void;
}

/**
 * A Google sign-in that did not produce a token, with a message a person can read.
 *
 * Deliberately not `AuthenticationError`: nothing was refused by this app's server, so the
 * screen must not present it as a rejected sign-in. The message is written here, not
 * passed through from Google, because Google's own errors are not user-facing prose.
 *
 * The message is not what a person reads, though: the screen renders a line of the
 * dictionary for the *kind* (S1, S7), so a Spanish build says it in Spanish while these
 * sentences stay the English record of what the platform refused to do. `kind` is the one
 * thing a screen branches on, and it is as narrow as the advice it carries, because two
 * refusals that ask a person to do different things must not collapse into one sentence:
 *
 * - `cancelled` — the person closed the window. Nothing went wrong; they can try again.
 * - `not-shown` — the browser refused to display a window at all, so a third-party
 *   sign-in setting is what has to change.
 * - `could-not-load` — Google's script did not arrive, which is a connection to check.
 * - `unusable` — the fallback for every other "no token": nothing configured, a script
 *   that never answered, or a platform with no provider at all.
 */
export type GoogleSignInErrorKind =
  "cancelled" | "not-shown" | "could-not-load" | "unusable";

export class GoogleSignInError extends Error {
  /** Which dictionary line this refusal is told with. */
  readonly kind: GoogleSignInErrorKind;

  constructor(message: string, kind: GoogleSignInErrorKind = "unusable") {
    super(message);
    this.name = "GoogleSignInError";
    this.kind = kind;
  }
}

/**
 * The public variable that carries the web client ID (`EXPO_PUBLIC_*`).
 *
 * Expo inlines `EXPO_PUBLIC_*` values into the client bundle at build time, which is why
 * the web implementation reads the literal `process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`
 * member expression instead of indexing with this constant. It is named here so the
 * documentation, `.env.example` and the tests all say the same thing.
 *
 * This is the **Web application** OAuth client ID from Google Cloud, and it must equal the
 * API's `GOOGLE_CLIENT_ID`: that value is the `aud` claim the server checks before it
 * accepts the token. It is public by design — a client ID is not a secret; the client
 * secret never leaves the server.
 */
export const GOOGLE_WEB_CLIENT_ID_ENV = "EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID";

/** This platform has no Google sign-in, and says so instead of pretending. */
export const GOOGLE_SIGN_IN_UNAVAILABLE =
  "Google sign-in is not available on this platform. Sign in with your email and password instead.";

/** The build carries no client ID, so there is nothing for Google to verify against. */
export const GOOGLE_SIGN_IN_NOT_CONFIGURED =
  "Google sign-in is not configured in this build. Sign in with your email and password instead.";

/**
 * Google's script accepted the prompt and then never reported anything, so no window was
 * ever shown and nothing will ever call back (R3-004).
 *
 * This is the only thing the deadline covers. A person who IS signing in has a window on
 * screen and reports a moment, which disarms the deadline — waiting for them is not a
 * failure, and cutting them off mid-2FA would be.
 */
export const GOOGLE_SIGN_IN_NEVER_ANSWERED =
  "Google sign-in did not answer. Check that your browser allows it, then try again, or use your email and password.";

/**
 * How long to wait for `prompt` to report *anything* before treating it as silent.
 *
 * Ten seconds is generous for a script that normally reports a moment within a frame, and
 * it is not a limit on the person: the deadline is disarmed the moment the window reports.
 */
export const GOOGLE_PROMPT_NEVER_ANSWERED_MS = 10_000;

/**
 * Whether a client ID is configured at all (S4).
 *
 * The single definition of "configured", so the provider's `available` and every refusal
 * agree: a value that is missing, empty or only whitespace is no client ID.
 */
export function isGoogleClientIdConfigured(
  raw: string | undefined | null,
): boolean {
  return typeof raw === "string" && raw.trim().length > 0;
}
