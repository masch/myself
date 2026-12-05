import {
  GOOGLE_PROMPT_NEVER_ANSWERED_MS,
  GOOGLE_SIGN_IN_NEVER_ANSWERED,
  GOOGLE_SIGN_IN_NOT_CONFIGURED,
  GoogleSignInError,
  isGoogleClientIdConfigured,
  type GoogleControlContainer,
  type GoogleIdTokenProvider,
  type GoogleSignInControlHandlers,
  type GoogleSignInErrorKind,
} from "./google-id-token-provider.contract";

/**
 * Google sign-in in the browser (S4), through Google Identity Services.
 *
 * Why this and not a redirect: the API already accepts `{ provider: "google", idToken }`
 * and answers with a session (`apps/api/src/routes/__tests__/google-sign-in.test.ts`
 * proves it against a mocked IdP). Google Identity Services hands the same `id_token` to
 * the page directly, so nothing here redirects, nothing here needs the API's cookie dance,
 * and the token reaches the existing auth client exactly as a password does.
 *
 * The entry point is the button Google draws, not a prompt: `accounts.id.prompt()` is One
 * Tap, which only appears when the browser already has a Google session and stays away
 * after a dismissal, so a person with no Google session would have no way in.
 * `accounts.id.renderButton(parent, options)` is Google's documented sign-in path, and the
 * credential still arrives in the callback `initialize` registered.
 *
 * What this file owns: loading Google's script, drawing that button into the container the
 * screen reserved, and refusing in words a person can read when it cannot. It does not
 * verify the token — the server does — and it never touches the session.
 *
 * The bundler resolves this file for a web build and `google-id-token-provider.ts`
 * (which reports `available: false`) everywhere else.
 */

/** Google's Identity Services client. The only script this module ever loads. */
export const GOOGLE_IDENTITY_SCRIPT_URL =
  "https://accounts.google.com/gsi/client";

/** Refusals, in the app's words: Google's own errors are not user-facing prose. */
export const GOOGLE_SIGN_IN_CLOSED =
  "The Google sign-in window was closed before it finished. Try again, or use your email and password.";
export const GOOGLE_SIGN_IN_NOT_SHOWN =
  "This browser could not show the Google sign-in window. Allow third-party sign-in, or use your email and password.";
export const GOOGLE_SIGN_IN_COULD_NOT_LOAD =
  "Google sign-in could not be loaded. Check your connection and try again.";

/** What `google.accounts.id` hands the configured callback on success. */
export interface GisCredentialResponse {
  /** The ID token: a signed JWT whose audience is the client ID below. */
  credential?: string;
}

/** How `prompt` reports what became of the window it tried to show. */
export interface GisPromptMoment {
  isNotDisplayed?(): boolean;
  isSkippedMoment?(): boolean;
  isDismissedMoment?(): boolean;
}

/**
 * The button Google draws, in this app's words and shape.
 *
 * `continue_with` is the text that matches what this screen used to say — "Continue with
 * Google" — and `outline` is the theme that sits on the app's dark background without the
 * blue fill competing with the primary action, which is still the email form.
 */
export const GOOGLE_SIGN_IN_BUTTON_OPTIONS = {
  type: "standard",
  theme: "outline",
  size: "large",
  text: "continue_with",
  shape: "rectangular",
} as const;

/** The `GsiButtonConfiguration` fields this port sets. */
export type GoogleSignInButtonOptions = typeof GOOGLE_SIGN_IN_BUTTON_OPTIONS;

/**
 * The part of an element Google's button needs: somewhere to put the button it draws.
 *
 * Structural rather than `HTMLElement`, so the container stays opaque in the contract and
 * the tests can hand over something that behaves the same without a DOM.
 */
export interface GoogleButtonParent {
  appendChild(node: unknown): unknown;
  replaceChildren(): void;
}

/** The slice of `google.accounts.id` this port uses. Exported for the tests. */
export interface GoogleIdentityServices {
  accounts: {
    id: {
      initialize(config: {
        client_id: string;
        callback: (response: GisCredentialResponse) => void;
      }): void;
      prompt(listener?: (moment: GisPromptMoment) => void): void;
      /** Draws Google's own "Continue with Google" button into `parent`. */
      renderButton(
        parent: GoogleButtonParent,
        options: GoogleSignInButtonOptions,
      ): void;
      /** Hides a One Tap prompt this page opened. */
      cancel?(): void;
    };
  };
}

/**
 * Google's button container, when the screen has handed over something it can draw into.
 *
 * The screen reserves the container with a ref, so its first pass can arrive before the
 * element exists; that is "nothing to draw into", not an error.
 */
function drawableParent(
  container: GoogleControlContainer,
): GoogleButtonParent | undefined {
  if (typeof container !== "object" || container === null) return undefined;
  const candidate = container as Partial<GoogleButtonParent>;
  if (typeof candidate.appendChild !== "function") return undefined;
  if (typeof candidate.replaceChildren !== "function") return undefined;
  return candidate as GoogleButtonParent;
}

/** The ID token in one credential response, when Google reported one. */
function readCredential(
  response: GisCredentialResponse | undefined,
): string | undefined {
  const credential = response?.credential;
  if (typeof credential !== "string" || credential.length === 0)
    return undefined;
  return credential;
}

/**
 * The in-flight load, shared by every caller.
 *
 * One script element, one promise: a press while the first load is still running joins it
 * instead of appending a second `<script>`, and so does the container the rendered control
 * is drawn into. A failed load is forgotten so the next caller can retry.
 */
let loading: Promise<GoogleIdentityServices> | null = null;

function currentGoogle(): GoogleIdentityServices | undefined {
  return (globalThis as { google?: GoogleIdentityServices }).google;
}

function loadGoogleIdentityServices(): Promise<GoogleIdentityServices> {
  if (loading) return loading;

  loading = new Promise<GoogleIdentityServices>((resolve, reject) => {
    const alreadyLoaded = currentGoogle();
    if (alreadyLoaded?.accounts?.id) {
      resolve(alreadyLoaded);
      return;
    }

    const fail = (message: string) => {
      loading = null;
      // The script itself did not arrive: its own kind, because "check your connection" is
      // not the advice a browser that will not show a window needs (S1, S7).
      reject(new GoogleSignInError(message, "could-not-load"));
    };

    const script = document.createElement("script");
    script.src = GOOGLE_IDENTITY_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    // Both handlers run long after the executor below returns, so clearing `loading` in
    // `fail` cannot race the assignment that follows it.
    script.addEventListener("load", () => {
      const loaded = currentGoogle();
      if (loaded?.accounts?.id) resolve(loaded);
      else fail(GOOGLE_SIGN_IN_COULD_NOT_LOAD);
    });
    script.addEventListener("error", () => fail(GOOGLE_SIGN_IN_COULD_NOT_LOAD));
    document.head.appendChild(script);
  });

  return loading;
}

/**
 * Initializes Google's prompt with the configured client ID and resolves the ID token.
 *
 * `prompt()` is what shows the window; the token arrives in `initialize`'s callback, not
 * from `prompt()`'s return value. The promise settles exactly once: on the credential, on
 * a window that could not be shown, on a window the person closed, or on a script that
 * reported nothing at all within `neverAnsweredMs` (R3-004).
 *
 * The deadline is a guard against a silent script, never against a slow person: the moment
 * the window reports anything, it is disarmed, because from then on a human is in control
 * and the dismissal or the credential will settle it. Waiting for someone to finish a 2FA
 * challenge is not a failure; hanging on a script that will never speak is.
 *
 * Exported with its services and its deadline as parameters so both halves of that rule
 * are provable without a browser.
 */
export function requestIdTokenWith(
  gis: GoogleIdentityServices,
  clientId: string,
  neverAnsweredMs: number = GOOGLE_PROMPT_NEVER_ANSWERED_MS,
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    let deadline: ReturnType<typeof setTimeout> | undefined;

    const disarm = () => {
      if (deadline !== undefined) clearTimeout(deadline);
      deadline = undefined;
    };
    const settle = (action: () => void) => {
      if (settled) return;
      settled = true;
      disarm();
      action();
    };
    const refuse = (
      message: string,
      kind: GoogleSignInErrorKind = "unusable",
    ) => settle(() => reject(new GoogleSignInError(message, kind)));

    gis.accounts.id.initialize({
      client_id: clientId,
      callback: (response) => {
        const credential = readCredential(response);
        if (credential) {
          settle(() => resolve(credential));
          return;
        }
        refuse(GOOGLE_SIGN_IN_CLOSED, "cancelled");
      },
    });

    deadline = setTimeout(
      () => refuse(GOOGLE_SIGN_IN_NEVER_ANSWERED),
      neverAnsweredMs,
    );

    gis.accounts.id.prompt((moment) => {
      // Anything at all means a window is real: stop guarding against silence.
      disarm();
      if (moment?.isNotDisplayed?.()) {
        refuse(GOOGLE_SIGN_IN_NOT_SHOWN, "not-shown");
        return;
      }
      if (moment?.isSkippedMoment?.() || moment?.isDismissedMoment?.()) {
        refuse(GOOGLE_SIGN_IN_CLOSED, "cancelled");
      }
    });
  });
}

async function requestIdTokenFromGoogle(clientId: string): Promise<string> {
  return requestIdTokenWith(await loadGoogleIdentityServices(), clientId);
}

/**
 * Draws Google's own button into `container` and reports the credential it produces (S4).
 *
 * This is the entry point One Tap cannot be. `requestIdTokenWith` settles a promise that
 * only a prompt made visible can complete, and Google shows that prompt only to a browser
 * that already has a Google session — after a dismissal it stops showing it at all, so a
 * person with none would sit on a screen with no way in. `renderButton` is the documented
 * sign-in path, and the credential it produces arrives in the callback `initialize`
 * registered, which is the same place the prompt path gets its token, so the token itself
 * is unchanged.
 *
 * `prompt()` stays, as the hint it is: One Tap for a person who is already signed in to
 * Google. Nothing depends on it, so it is called without a listener — a prompt that is not
 * displayed, skipped, dismissed or silent is not a refusal, because the button is on
 * screen and still works. The refusals that do keep their meaning belong to the prompt
 * path, where the prompt *is* the entry point.
 *
 * The disposer removes the button, closes the hint and drops the callback: nothing Google
 * drew outlives the screen, and a credential that arrives afterwards reaches nobody.
 *
 * Exported with its services and container as parameters, so all of that is provable
 * without a browser.
 */
export function mountControlWith(
  gis: GoogleIdentityServices,
  clientId: string,
  container: GoogleControlContainer,
  handlers: GoogleSignInControlHandlers,
): () => void {
  const parent = drawableParent(container);
  if (!parent) return () => {};

  let disposed = false;

  gis.accounts.id.initialize({
    client_id: clientId,
    callback: (response) => {
      if (disposed) return;
      const credential = readCredential(response);
      if (credential) {
        handlers.onCredential(credential);
        return;
      }
      handlers.onRefusal(
        new GoogleSignInError(GOOGLE_SIGN_IN_CLOSED, "cancelled"),
      );
    },
  });

  gis.accounts.id.renderButton(parent, GOOGLE_SIGN_IN_BUTTON_OPTIONS);
  gis.accounts.id.prompt();

  return () => {
    disposed = true;
    parent.replaceChildren();
    gis.accounts.id.cancel?.();
  };
}

/**
 * Builds the port for one client ID (S4).
 *
 * A factory rather than a hard-wired singleton, so the availability rule is testable
 * without a browser: `available` is `true` if and only if a client ID is configured, and
 * a provider built with nothing refuses before it touches `document` at all.
 */
export function createGoogleIdTokenProvider(
  clientId: string | undefined,
): GoogleIdTokenProvider {
  const configuredClientId = (clientId ?? "").trim();

  return {
    available: isGoogleClientIdConfigured(configuredClientId),

    requestIdToken(): Promise<string> {
      if (!isGoogleClientIdConfigured(configuredClientId)) {
        return Promise.reject(
          new GoogleSignInError(GOOGLE_SIGN_IN_NOT_CONFIGURED),
        );
      }
      return requestIdTokenFromGoogle(configuredClientId);
    },

    mountControl(
      container: GoogleControlContainer,
      handlers: GoogleSignInControlHandlers,
    ): () => void {
      // The screen only reserves a container when `available` already said yes, so this is
      // the same defensive answer `requestIdToken` gives: nothing is drawn, and the person
      // reads why instead of an empty slot that would never fill.
      if (!isGoogleClientIdConfigured(configuredClientId)) {
        handlers.onRefusal(
          new GoogleSignInError(GOOGLE_SIGN_IN_NOT_CONFIGURED),
        );
        return () => {};
      }

      let disposed = false;
      let disposeControl: (() => void) | undefined;

      // The load is shared with the prompt path (`loading`), so a second mount never appends
      // a second `<script>`. A script that cannot be loaded reaches the person as a refusal
      // instead of an empty slot: the control will never appear, and the email form next to
      // it still works.
      void loadGoogleIdentityServices().then(
        (gis) => {
          // The screen can be gone before the script arrives; then nothing is drawn at all.
          if (disposed) return;
          disposeControl = mountControlWith(
            gis,
            configuredClientId,
            container,
            handlers,
          );
        },
        (error: unknown) => {
          if (disposed) return;
          handlers.onRefusal(
            error instanceof GoogleSignInError
              ? error
              : new GoogleSignInError(
                  GOOGLE_SIGN_IN_COULD_NOT_LOAD,
                  "could-not-load",
                ),
          );
        },
      );

      return () => {
        disposed = true;
        disposeControl?.();
        disposeControl = undefined;
      };
    },
  };
}

/**
 * The web instance, built from the value Expo inlined at build time.
 *
 * The literal member expression is deliberate: Expo replaces exactly
 * `process.env.EXPO_PUBLIC_*` accesses, so indexing `process.env` with a constant would
 * read `undefined` in a real build. `GOOGLE_WEB_CLIENT_ID_ENV` in the contract names the
 * same variable for documentation and tests.
 */
export const googleIdTokenProvider = createGoogleIdTokenProvider(
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
);
