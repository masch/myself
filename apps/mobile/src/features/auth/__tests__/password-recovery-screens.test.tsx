import { beforeAll, describe, expect, it, mock } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { AppButton } from "@/components";
import { createHookHarness } from "@/context/__tests__/hook-harness";
import { fakeKvStore } from "@/i18n/__tests__/fake-kv-store";
import { dictionaryFor } from "@/i18n/dictionary";
import type { SessionService } from "@/infrastructure/auth/session-service";
import type {
  PasswordResetOutcome,
  PasswordResetRequestOutcome,
  PasswordResetService,
} from "@/infrastructure/auth/password-reset-service";
import { AuthField } from "../auth-field";

/**
 * The three surfaces of T6b (S2, S13).
 *
 * Assertions are on the control and on the message a person would read, never on the page
 * title: the forgot-password form must not claim a mail was sent when the server has no
 * sender, a reset link without a token must fail with something to press instead of a
 * dead screen, and the verification landing must report the failure the redirect carried.
 *
 * Every case renders beneath the real `LocaleProvider`, with the storage answering the
 * language it is about. The English cases stay English, word for word; the Spanish cases
 * are the language the feature adds (S1).
 */
mock.module("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  useSafeAreaFrame: () => ({ x: 0, y: 0, width: 390, height: 844 }),
  SafeAreaProvider: ({ children }: { children?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
  SafeAreaView: ({ children }: { children?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
}));

mock.module("expo-sqlite/kv-store", () => ({ default: fakeKvStore.module }));

const unusedService: SessionService = {
  async signIn() {
    throw new Error("The screens never sign in");
  },
  async signUp() {
    throw new Error("The screens never sign up");
  },
  async signOut() {},
  async restore() {
    return { status: "unauthenticated" };
  },
};

mock.module("@/infrastructure/auth/session-service-instance", () => ({
  sessionService: unusedService,
}));

// Every case below passes its own reset service; this only keeps the platform binding out
// of the screen's module graph.
mock.module("@/infrastructure/auth/password-reset-service-instance", () => ({
  passwordResetService: {
    async request() {
      throw new Error("The screens are given their own service");
    },
    async complete() {
      throw new Error("The screens are given their own service");
    },
  },
}));

const { SessionProvider } = await import("@/context/session-context");
const { useSession } = await import("@/context/session-context");
const { LocaleProvider } = await import("@/context/locale-context");
type SessionContextValue = ReturnType<typeof useSession>;
type Locale = "es" | "en";

/** The storage a provider reads its language from, so a screen renders in it. */
function localeStorage(locale: Locale) {
  return {
    async read() {
      return locale;
    },
    async write() {},
  };
}

type Params = Record<string, string | string[] | undefined>;

let ForgotPasswordScreen: React.ComponentType<{
  service?: PasswordResetService;
}>;
let ResetPasswordScreen: React.ComponentType<{
  service?: PasswordResetService;
  params?: Params;
  navigate?: (href: string) => void;
  endSession?: () => void;
}>;
let VerifyEmailScreen: React.ComponentType<{ params?: Params }>;

beforeAll(async () => {
  const forgot = await import("../forgot-password-screen");
  const reset = await import("../reset-password-screen");
  const verify = await import("../verify-email-screen");
  ForgotPasswordScreen = forgot.ForgotPasswordScreen;
  ResetPasswordScreen = reset.ResetPasswordScreen;
  VerifyEmailScreen = verify.VerifyEmailScreen;
});

/** Records what the screens asked the reset service to do. */
function fakeResetService(answers: {
  request?: PasswordResetRequestOutcome;
  complete?: PasswordResetOutcome;
  /** Makes the named call reject, the way a transport defect would. */
  throws?: "request" | "complete";
}) {
  const calls: {
    request: string[];
    complete: { token: string; newPassword: string }[];
  } = { request: [], complete: [] };

  const service: PasswordResetService = {
    async request(email) {
      calls.request.push(email);
      if (answers.throws === "request") throw new Error("transport exploded");
      return answers.request ?? { status: "sent" };
    },
    async complete(token, newPassword) {
      calls.complete.push({ token, newPassword });
      if (answers.throws === "complete") throw new Error("transport exploded");
      return answers.complete ?? { status: "reset" };
    },
  };

  return { service, calls };
}

function render(element: React.ReactElement, locale: Locale = "es"): string {
  return renderToString(
    <LocaleProvider storage={localeStorage(locale)}>
      <SessionProvider service={unusedService}>{element}</SessionProvider>
    </LocaleProvider>,
  );
}

async function harnessFor(
  element: React.ReactElement,
  locale: Locale = "es",
): Promise<ReturnType<typeof createHookHarness>> {
  const harness = createHookHarness();
  harness.render(
    <LocaleProvider storage={localeStorage(locale)}>
      <SessionProvider service={unusedService}>{element}</SessionProvider>
    </LocaleProvider>,
  );
  await harness.flush();
  return harness;
}

/** The identity a signed-in visit to the reset link already has. */
const SIGNED_IN = {
  id: "e0000000-0000-4000-8000-000000000001",
  name: "My self",
  email: "myself@example.com",
  role: "user",
};

/**
 * Renders a screen for a person who is already signed in, and reports who the provider says
 * they are: a completed reset changes that answer, and the gate reads it (S6).
 */
async function harnessSignedIn(
  element: React.ReactElement,
  locale: Locale = "es",
) {
  const service: SessionService = {
    ...unusedService,
    async restore() {
      return { status: "authenticated", user: SIGNED_IN };
    },
  };
  const seen: SessionContextValue[] = [];
  function Probe() {
    seen.push(useSession());
    return null;
  }

  const harness = createHookHarness();
  harness.render(
    <LocaleProvider storage={localeStorage(locale)}>
      <SessionProvider service={service}>
        <Probe />
        {element}
      </SessionProvider>
    </LocaleProvider>,
  );
  await harness.flush();

  return {
    harness,
    user: () => seen[seen.length - 1]?.user ?? null,
  };
}

function fill(
  harness: ReturnType<typeof createHookHarness>,
  label: string,
  value: string,
) {
  const field = harness
    .components()
    .find(
      (component) =>
        component.type === AuthField && component.props.label === label,
    );
  expect(field).toBeDefined();
  (field!.props.onChangeText as (next: string) => void)(value);
}

async function press(
  harness: ReturnType<typeof createHookHarness>,
  title: string,
) {
  // Drain the field edits first: the handler closes over the state of the render that owns
  // it, so pressing before the update lands would submit the previous value.
  await harness.flush();
  const button = harness
    .components()
    .find(
      (component) =>
        component.type === AppButton && component.props.title === title,
    );
  expect(button).toBeDefined();
  await (button!.props.onPress as () => Promise<void>)();
  await harness.flush();
}

/** The text the element the screen marked with `testID` carries, or `null`. */
function textAt(harness: ReturnType<typeof createHookHarness>, testID: string) {
  const element = harness
    .components()
    .find((component) => component.props.testID === testID);
  if (!element) return null;

  const { children, title, description } = element.props;
  return [title, description, children]
    .filter((part): part is string => typeof part === "string")
    .join(" ");
}

function labelledInputs(html: string): string[] {
  return Array.from(
    html.matchAll(/aria-label="([^"]*)"/g),
    (match) => match[1],
  );
}

function fieldLabels(harness: ReturnType<typeof createHookHarness>): string[] {
  return harness
    .components()
    .filter((component) => component.type === AuthField)
    .map((component) => String(component.props.label));
}

function buttonTitles(harness: ReturnType<typeof createHookHarness>): string[] {
  return harness
    .components()
    .filter((component) => component.type === AppButton)
    .map((component) => String(component.props.title));
}

describe("forgot password (S2, S13)", () => {
  it("labels its input and offers the request as a control in English", async () => {
    const { service } = fakeResetService({});
    const harness = await harnessFor(
      <ForgotPasswordScreen service={service} />,
      "en",
    );

    expect(fieldLabels(harness)).toEqual(["Email address"]);
    expect(buttonTitles(harness)).toEqual(["Send reset link"]);
  });

  it("labels its input and offers the request as a control in Spanish (S1)", async () => {
    const { service } = fakeResetService({});
    const harness = await harnessFor(
      <ForgotPasswordScreen service={service} />,
      "es",
    );

    expect(fieldLabels(harness)).toEqual(["Email"]);
    expect(buttonTitles(harness)).toEqual(["Enviar enlace"]);
    expect(
      labelledInputs(render(<ForgotPasswordScreen service={service} />)),
    ).toContain("Email");
  });

  it("asks for the reset and says nothing about whether the address exists", async () => {
    const { service, calls } = fakeResetService({
      request: { status: "sent" },
    });
    const harness = await harnessFor(
      <ForgotPasswordScreen service={service} />,
      "en",
    );

    fill(harness, "Email address", "someone@example.com");
    await press(harness, "Send reset link");

    expect(calls.request).toEqual(["someone@example.com"]);
    const message = textAt(harness, "reset-request-sent") ?? "";
    expect(message).toContain("If an account exists");
  });

  it("says nothing about whether the address exists in Spanish either", async () => {
    const { service } = fakeResetService({ request: { status: "sent" } });
    const harness = await harnessFor(
      <ForgotPasswordScreen service={service} />,
      "es",
    );

    fill(harness, "Email", "someone@example.com");
    await press(harness, "Enviar enlace");

    const message = textAt(harness, "reset-request-sent") ?? "";
    expect(message).toContain("Si existe una cuenta");
  });

  it("reports a request that throws instead of swallowing it into a dead form", async () => {
    // The service maps every answer it can see to an outcome, so a rejection is a defect
    // rather than a case it models. Without a `catch` the press rejects with nothing
    // rendered and the person is left on a form that did nothing.
    const { service } = fakeResetService({ throws: "request" });
    const harness = await harnessFor(
      <ForgotPasswordScreen service={service} />,
      "en",
    );

    fill(harness, "Email address", "someone@example.com");
    await press(harness, "Send reset link");

    expect(textAt(harness, "auth-error")).toBe(
      "Authentication failed. Please try again.",
    );
    expect(textAt(harness, "reset-request-sent")).toBeNull();
  });

  it("reports that defect in Spanish too (S1)", async () => {
    const { service } = fakeResetService({ throws: "request" });
    const harness = await harnessFor(
      <ForgotPasswordScreen service={service} />,
      "es",
    );

    fill(harness, "Email", "someone@example.com");
    await press(harness, "Enviar enlace");

    expect(textAt(harness, "auth-error")).toBe(
      dictionaryFor("es").auth.errors.generic,
    );
    expect(textAt(harness, "reset-request-sent")).toBeNull();
  });

  it("reports a server without an email sender honestly instead of as a sent mail (T4)", async () => {
    const { service } = fakeResetService({
      request: {
        status: "disabled",
        message:
          "This server cannot send email yet, so no reset link was sent. Ask the operator to configure an email sender.",
      },
    });
    const harness = await harnessFor(
      <ForgotPasswordScreen service={service} />,
      "en",
    );

    fill(harness, "Email address", "someone@example.com");
    await press(harness, "Send reset link");

    const message = textAt(harness, "reset-request-disabled") ?? "";
    expect(message).toContain("no reset link was sent");
    expect(message.toLowerCase()).not.toContain("check your inbox");
    // The success element must be absent, not merely different.
    expect(textAt(harness, "reset-request-sent")).toBeNull();
  });

  it("reports the disabled server in Spanish as well (S1)", async () => {
    const { service } = fakeResetService({
      request: {
        status: "disabled",
        message: dictionaryFor("es").auth.errors.resetDisabled,
      },
    });
    const harness = await harnessFor(
      <ForgotPasswordScreen service={service} />,
      "es",
    );

    fill(harness, "Email", "someone@example.com");
    await press(harness, "Enviar enlace");

    const message = textAt(harness, "reset-request-disabled") ?? "";
    expect(message).toContain("no se envió ningún enlace");
    expect(textAt(harness, "reset-request-sent")).toBeNull();
  });

  it("refuses to ask for a malformed address", async () => {
    const { service, calls } = fakeResetService({});
    const harness = await harnessFor(
      <ForgotPasswordScreen service={service} />,
      "en",
    );

    fill(harness, "Email address", "not-an-email");
    await press(harness, "Send reset link");

    expect(calls.request).toEqual([]);
    const field = harness
      .components()
      .find(
        (component) =>
          component.type === AuthField &&
          component.props.label === "Email address",
      );
    expect(field?.props.error).toBeTruthy();
  });

  it("says the address is malformed in Spanish (S1)", async () => {
    const { service, calls } = fakeResetService({});
    const harness = await harnessFor(
      <ForgotPasswordScreen service={service} />,
      "es",
    );

    fill(harness, "Email", "not-an-email");
    await press(harness, "Enviar enlace");

    expect(calls.request).toEqual([]);
    const field = harness
      .components()
      .find(
        (component) =>
          component.type === AuthField && component.props.label === "Email",
      );
    expect(field?.props.error).toBe(
      dictionaryFor("es").auth.errors.invalidEmail,
    );
  });
});

describe("reset password (S2, S13)", () => {
  it("fails clearly and asks nothing when the link carries no token", async () => {
    const { service, calls } = fakeResetService({});
    const harness = await harnessFor(
      <ResetPasswordScreen service={service} params={{}} />,
      "en",
    );

    expect(textAt(harness, "reset-link-problem")).toContain("incomplete");
    expect(calls.complete).toEqual([]);
    // Not a dead end: the way out is a control, not text.
    expect(buttonTitles(harness)).toContain("Continue");
  });

  it("names the incomplete link in Spanish and keeps a way out (S1)", async () => {
    const { service } = fakeResetService({});
    const harness = await harnessFor(
      <ResetPasswordScreen service={service} params={{}} />,
      "es",
    );

    expect(textAt(harness, "reset-link-problem")).toContain("incompleto");
    expect(buttonTitles(harness)).toContain("Continuar");
  });

  it("applies the project's password rules before it calls the server", async () => {
    const { service, calls } = fakeResetService({});
    const harness = await harnessFor(
      <ResetPasswordScreen service={service} params={{ token: "the-token" }} />,
      "en",
    );

    fill(harness, "New password", "short");
    await press(harness, "Set new password");

    expect(calls.complete).toEqual([]);
    const field = harness
      .components()
      .find(
        (component) =>
          component.type === AuthField &&
          component.props.label === "New password",
      );
    expect(field?.props.error).toBe("Password must be at least 8 characters.");
  });

  it("applies the same rules with Spanish copy (S1)", async () => {
    const { service, calls } = fakeResetService({});
    const harness = await harnessFor(
      <ResetPasswordScreen service={service} params={{ token: "the-token" }} />,
      "es",
    );

    fill(harness, "Contraseña nueva", "short");
    await press(harness, "Guardar contraseña nueva");

    expect(calls.complete).toEqual([]);
    const field = harness
      .components()
      .find(
        (component) =>
          component.type === AuthField &&
          component.props.label === "Contraseña nueva",
      );
    expect(field?.props.error).toBe(
      dictionaryFor("es").auth.errors.passwordTooShort(8),
    );
  });

  it("sets the new password with the token the link carried", async () => {
    const { service, calls } = fakeResetService({
      complete: { status: "reset" },
    });
    const harness = await harnessFor(
      <ResetPasswordScreen service={service} params={{ token: "the-token" }} />,
      "en",
    );

    fill(harness, "New password", "a-long-enough-password");
    await press(harness, "Set new password");

    expect(calls.complete).toEqual([
      { token: "the-token", newPassword: "a-long-enough-password" },
    ]);
    expect(textAt(harness, "reset-complete")?.toLowerCase()).toContain(
      "sign in",
    );
  });

  it("sets the new password with the token and reports it in Spanish (S1)", async () => {
    const { service, calls } = fakeResetService({
      complete: { status: "reset" },
    });
    const harness = await harnessFor(
      <ResetPasswordScreen service={service} params={{ token: "the-token" }} />,
      "es",
    );

    fill(harness, "Contraseña nueva", "a-long-enough-password");
    await press(harness, "Guardar contraseña nueva");

    expect(calls.complete).toEqual([
      { token: "the-token", newPassword: "a-long-enough-password" },
    ]);
    expect(textAt(harness, "reset-complete")?.toLowerCase()).toContain(
      "iniciá sesión",
    );
  });

  it("reports a completion that throws instead of leaving the link dead", async () => {
    const { service } = fakeResetService({ throws: "complete" });
    const harness = await harnessFor(
      <ResetPasswordScreen service={service} params={{ token: "the-token" }} />,
      "en",
    );

    fill(harness, "New password", "a-long-enough-password");
    await press(harness, "Set new password");

    expect(textAt(harness, "auth-error")).toBe(
      "Authentication failed. Please try again.",
    );
    expect(textAt(harness, "reset-complete")).toBeNull();
  });

  it("reports that defect in Spanish too (S1)", async () => {
    const { service } = fakeResetService({ throws: "complete" });
    const harness = await harnessFor(
      <ResetPasswordScreen service={service} params={{ token: "the-token" }} />,
      "es",
    );

    fill(harness, "Contraseña nueva", "a-long-enough-password");
    await press(harness, "Guardar contraseña nueva");

    expect(textAt(harness, "auth-error")).toBe(
      dictionaryFor("es").auth.errors.generic,
    );
    expect(textAt(harness, "reset-complete")).toBeNull();
  });

  it("reports a token the server no longer accepts", async () => {
    const { service } = fakeResetService({
      complete: {
        status: "failed",
        message:
          "This reset link is no longer valid: it may have expired or already have been used. Request a new one.",
      },
    });
    const harness = await harnessFor(
      <ResetPasswordScreen
        service={service}
        params={{ token: "used-token" }}
      />,
      "en",
    );

    fill(harness, "New password", "a-long-enough-password");
    await press(harness, "Set new password");

    expect(textAt(harness, "auth-error")).toContain("no longer valid");
  });

  it("reports that stale token in Spanish too (S1)", async () => {
    const spanish = dictionaryFor("es");
    const { service } = fakeResetService({
      complete: {
        status: "failed",
        message: spanish.auth.errors.resetLinkInvalid,
      },
    });
    const harness = await harnessFor(
      <ResetPasswordScreen
        service={service}
        params={{ token: "used-token" }}
      />,
      "es",
    );

    fill(harness, "Contraseña nueva", "a-long-enough-password");
    await press(harness, "Guardar contraseña nueva");

    expect(textAt(harness, "auth-error")).toContain("ya no es válido");
  });

  /**
   * The reset ends every session on the server, including this one (S6).
   *
   * Arriving at the link while signed in used to leave the client holding an identity whose
   * sessions the server had just revoked — and the outcome's "Continue" pointed at
   * `/sign-in`, a route the guarded auth branch mounts only while nobody is signed in, so the
   * navigation named a screen that was not there. The identity has to go with the reset, and
   * the way out has to name the route that exists for the state it leaves behind.
   */
  it("ends the signed-in session the server just revoked, and lands the way out on the sign-in form", async () => {
    const { service, calls } = fakeResetService({
      complete: { status: "reset" },
    });
    const targets: string[] = [];
    const { harness, user } = await harnessSignedIn(
      <ResetPasswordScreen
        service={service}
        params={{ token: "the-token" }}
        navigate={(href) => targets.push(href)}
      />,
      "en",
    );
    expect(user()).toEqual(SIGNED_IN);

    fill(harness, "New password", "a-long-enough-password");
    await press(harness, "Set new password");

    expect(calls.complete).toHaveLength(1);
    // Signed out locally, which is what puts the gate on the branch that mounts `/sign-in`:
    // the route the outcome's Continue action names.
    expect(user()).toBeNull();

    await press(harness, "Continue");
    expect(targets).toEqual(["/sign-in"]);
  });

  /**
   * A transition that throws must not be read as a failed reset (R3-3).
   *
   * The provider's own `endSession` is a plain callback with no async work and no visible throw
   * path, which is exactly why the screen's claim about it was unproved: this case hands the
   * screen a transition that throws and asks what the person reads. The server did change the
   * password, and nothing the client does afterwards may turn that into a failure message.
   */
  it("still reports the completed reset when ending the session throws (R3-3)", async () => {
    const { service, calls } = fakeResetService({
      complete: { status: "reset" },
    });
    const targets: string[] = [];
    const { harness, user } = await harnessSignedIn(
      <ResetPasswordScreen
        service={service}
        params={{ token: "the-token" }}
        navigate={(href) => targets.push(href)}
        endSession={() => {
          throw new Error("the session transition broke");
        }}
      />,
      "en",
    );

    fill(harness, "New password", "a-long-enough-password");
    await press(harness, "Set new password");

    expect(calls.complete).toHaveLength(1);
    // The completed-reset surface, not the failure text: the reset happened.
    expect(textAt(harness, "reset-complete")?.toLowerCase()).toContain(
      "sign in",
    );
    expect(textAt(harness, "auth-error")).toBeNull();
    // Nothing ended this client's session, so the identity is still the one the way out has to
    // point past: the screen names the target that exists for the state it leaves behind.
    expect(user()).toEqual(SIGNED_IN);
    await press(harness, "Continue");
    expect(targets).toEqual(["/"]);
  });

  it("keeps the signed-in session when the reset did not complete", async () => {
    const { service } = fakeResetService({
      complete: {
        status: "failed",
        message:
          "This reset link is no longer valid: it may have expired or already have been used. Request a new one.",
      },
    });
    const { harness, user } = await harnessSignedIn(
      <ResetPasswordScreen
        service={service}
        params={{ token: "used-token" }}
      />,
      "en",
    );

    fill(harness, "New password", "a-long-enough-password");
    await press(harness, "Set new password");

    // Nothing was revoked, so the identity the person is using is still theirs.
    expect(user()).toEqual(SIGNED_IN);
  });
});

describe("verification landing (S2, S13, S17)", () => {
  it("reports a verified address when the redirect carried no error", async () => {
    const harness = await harnessFor(<VerifyEmailScreen params={{}} />, "en");

    const outcome = textAt(harness, "verification-outcome") ?? "";
    expect(outcome.toLowerCase()).toContain("verified");
    expect(buttonTitles(harness)).toEqual(["Continue"]);
  });

  it("reports a verified address in Spanish too (S1)", async () => {
    const harness = await harnessFor(<VerifyEmailScreen params={{}} />, "es");

    const outcome = textAt(harness, "verification-outcome") ?? "";
    expect(outcome.toLowerCase()).toContain("verificado");
    expect(buttonTitles(harness)).toEqual(["Continuar"]);
  });

  it("reports an expired token as a failure, never as success", async () => {
    const harness = await harnessFor(
      <VerifyEmailScreen params={{ error: "TOKEN_EXPIRED" }} />,
      "en",
    );

    const outcome = textAt(harness, "verification-outcome") ?? "";
    expect(outcome.toLowerCase()).toContain("expired");
    expect(outcome.toLowerCase()).not.toContain("is verified");
  });

  it("reports the expired token in Spanish (S1)", async () => {
    const harness = await harnessFor(
      <VerifyEmailScreen params={{ error: "TOKEN_EXPIRED" }} />,
      "es",
    );

    const outcome = textAt(harness, "verification-outcome") ?? "";
    expect(outcome.toLowerCase()).toContain("venció");
    expect(outcome.toLowerCase()).not.toContain("está verificado");
  });

  it("reports a token that was already used", async () => {
    const harness = await harnessFor(
      <VerifyEmailScreen params={{ error: "INVALID_TOKEN" }} />,
      "en",
    );

    expect(textAt(harness, "verification-outcome")).toContain(
      "no longer valid",
    );
  });

  it("reports the already-used token in Spanish (S1)", async () => {
    const harness = await harnessFor(
      <VerifyEmailScreen params={{ error: "INVALID_TOKEN" }} />,
      "es",
    );

    expect(textAt(harness, "verification-outcome")).toContain(
      "ya no es válido",
    );
  });

  it("keeps a way back into the app whatever the outcome (S17)", async () => {
    for (const params of [{}, { error: "TOKEN_EXPIRED" }, { error: "X" }]) {
      const harness = await harnessFor(
        <VerifyEmailScreen params={params} />,
        "en",
      );
      expect(buttonTitles(harness)).toContain("Continue");
    }
  });

  it("keeps that way back in Spanish too (S1)", async () => {
    for (const params of [{}, { error: "TOKEN_EXPIRED" }, { error: "X" }]) {
      const harness = await harnessFor(
        <VerifyEmailScreen params={params} />,
        "es",
      );
      expect(buttonTitles(harness)).toContain("Continuar");
    }
  });
});
