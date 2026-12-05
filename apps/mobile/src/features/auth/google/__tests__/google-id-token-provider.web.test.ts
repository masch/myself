import { describe, expect, it } from "bun:test";
import {
  GOOGLE_SIGN_IN_NEVER_ANSWERED,
  GOOGLE_SIGN_IN_NOT_CONFIGURED,
  GOOGLE_WEB_CLIENT_ID_ENV,
  GoogleSignInError,
  isGoogleClientIdConfigured,
} from "../google-id-token-provider.contract";
import {
  createGoogleIdTokenProvider,
  GOOGLE_SIGN_IN_CLOSED,
  GOOGLE_SIGN_IN_COULD_NOT_LOAD,
  GOOGLE_SIGN_IN_NOT_SHOWN,
  requestIdTokenWith,
  type GisCredentialResponse,
  type GisPromptMoment,
  type GoogleIdentityServices,
} from "../google-id-token-provider.web";
import { en } from "@/i18n/dictionary";

/**
 * The browser's Google ID token port (S4).
 *
 * Only the parts that are not Google's: the button appears exactly when the public client
 * ID is configured, and a build with nothing configured never reaches the network. Google
 * Identity Services itself is deliberately not exercised — it is Google's script and it
 * only runs in a browser, after a person presses a button.
 */

/** Awaits `promise` and returns what it rejected with, for a readable assertion. */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
    return "resolved";
  } catch (error) {
    return error;
  }
}

/** The slice of Google's client the request path touches, without Google. */
function fakeIdentityServices(options: {
  reports: "nothing" | "displayed" | "not-displayed";
  credential?: string;
  credentialAfterMs?: number;
}): GoogleIdentityServices {
  let credentialCallback:
    ((response: GisCredentialResponse) => void) | undefined;

  return {
    accounts: {
      id: {
        initialize(config: {
          client_id: string;
          callback: (response: GisCredentialResponse) => void;
        }) {
          credentialCallback = config.callback;
        },
        prompt(listener?: (moment: GisPromptMoment) => void) {
          if (options.reports === "nothing") return;
          const notDisplayed = options.reports === "not-displayed";
          queueMicrotask(() => {
            // `isNotDisplayed` is what GIS reports when the browser refused to show the
            // window at all, which is a refusal of its own; none of the terminal moments
            // fired in the displayed case, so the request stays open.
            listener?.({
              isNotDisplayed: () => notDisplayed,
              isSkippedMoment: () => false,
              isDismissedMoment: () => false,
            });
            if (notDisplayed) return;
            setTimeout(
              () => credentialCallback?.({ credential: options.credential }),
              options.credentialAfterMs ?? 0,
            );
          });
        },
        // The prompt path never draws a button. These two exist only because the slice is
        // one interface for both paths, so the fake has to be a fake of all of it.
        renderButton() {},
        cancel() {},
      },
    },
  };
}

describe("the web Google ID token provider (S4)", () => {
  it("is available only when the public client ID is configured", () => {
    // The rule S4 states: one input, the client ID. Nothing about the platform, the build
    // or the network is allowed to decide it.
    expect(createGoogleIdTokenProvider(undefined).available).toBe(false);
    expect(createGoogleIdTokenProvider("").available).toBe(false);
    expect(createGoogleIdTokenProvider("   ").available).toBe(false);
    expect(
      createGoogleIdTokenProvider("1234-abc.apps.googleusercontent.com")
        .available,
    ).toBe(true);
  });

  it("names the public variable the value comes from", () => {
    expect(GOOGLE_WEB_CLIENT_ID_ENV).toBe("EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID");
  });

  it("ignores surrounding whitespace and refuses anything that is only whitespace", () => {
    expect(
      isGoogleClientIdConfigured("  1234-abc.apps.googleusercontent.com "),
    ).toBe(true);
    expect(isGoogleClientIdConfigured("")).toBe(false);
    expect(isGoogleClientIdConfigured(undefined)).toBe(false);
    expect(isGoogleClientIdConfigured(null)).toBe(false);
  });

  it("refuses before it touches the browser when nothing is configured", async () => {
    // There is no `document` in this runtime, so a provider that tried to load Google's
    // script anyway would throw a `ReferenceError`: the error type and its message are the
    // assertion that it never got that far.
    const failure = await rejection(
      createGoogleIdTokenProvider(undefined).requestIdToken(),
    );

    expect(failure).toBeInstanceOf(GoogleSignInError);
    expect((failure as Error).message).toBe(GOOGLE_SIGN_IN_NOT_CONFIGURED);
  });

  it("gives up when Google's prompt never reports anything at all", async () => {
    // The window never appeared and nothing will ever call back — a script that
    // misbehaves is the only case this deadline covers. A person who IS signing in has a
    // window on screen, so the case below proves the deadline is disarmed for them.
    const failure = await rejection(
      requestIdTokenWith(
        fakeIdentityServices({ reports: "nothing" }),
        "cid",
        10,
      ),
    );

    expect(failure).toBeInstanceOf(GoogleSignInError);
    expect((failure as Error).message).toBe(GOOGLE_SIGN_IN_NEVER_ANSWERED);
  });

  it("keeps a window the browser would not show apart from every other refusal", async () => {
    const failure = await rejection(
      requestIdTokenWith(
        fakeIdentityServices({ reports: "not-displayed" }),
        "cid",
        10,
      ),
    );

    expect(failure).toBeInstanceOf(GoogleSignInError);
    expect((failure as Error).message).toBe(GOOGLE_SIGN_IN_NOT_SHOWN);
    // Its own kind, because its own advice: "allow third-party sign-in" is not the
    // "check your connection" of a script that never loaded, nor the generic line
    // `unusable` covers (S1, S7).
    expect((failure as GoogleSignInError).kind).toBe("not-shown");
  });

  it("words each refusal exactly as the English dictionary line for its kind (S1, S7)", () => {
    // The dictionary is the text source and the port writes the English record, so the two
    // must not drift: the screen picks the line by `kind`, never by the message.
    expect(GOOGLE_SIGN_IN_CLOSED).toBe(en.auth.errors.googleCancelled);
    expect(GOOGLE_SIGN_IN_NOT_SHOWN).toBe(en.auth.errors.googleNotShown);
    expect(GOOGLE_SIGN_IN_COULD_NOT_LOAD).toBe(
      en.auth.errors.googleCouldNotLoad,
    );
  });

  it("keeps waiting while the window is up, however long the person takes", async () => {
    // The deadline is about a silent script, not a slow human: once the moment reports a
    // window, the promise stays open until the person picks an account or closes it.
    const services = fakeIdentityServices({
      reports: "displayed",
      credentialAfterMs: 40,
      credential: "header.payload.signature",
    });

    const credential = await requestIdTokenWith(services, "cid", 10);
    expect(credential).toBe("header.payload.signature");
  });
});
