import { beforeAll, describe, expect, it, mock } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { AppButton, ThemedText } from "@/components";
import { createHookHarness } from "@/context/__tests__/hook-harness";
import { fakeKvStore } from "@/i18n/__tests__/fake-kv-store";
import {
  AuthenticationError,
  type SessionService,
  type SessionUser,
  type SignInInput,
  type SignUpInput,
} from "@/infrastructure/auth/session-service";
import {
  GoogleSignInError,
  type GoogleControlContainer,
  type GoogleIdTokenProvider,
  type GoogleSignInControlHandlers,
} from "@/features/auth/google/google-id-token-provider.contract";
import { AuthField } from "../auth-field";
import { AuthSwitchLink } from "../auth-switch-link";

/**
 * The auth surfaces (S13, T6c `m4`).
 *
 * Two kinds of assertion, and the split matters. Static markup is about what a person (and
 * a screen reader) gets: a persistent accessible label on every input — a placeholder
 * disappears on the first keystroke, so it cannot be the accessible name — the submit
 * control itself (a `role="button"` carrying the action's label, not a string the page
 * title already satisfies), and no Google button, because S8's federated path has no
 * native module or client IDs here (where a platform does draw the control itself, what
 * the screen reserves is the container for it, never a press of ours). Behaviour is driven
 * through the hook harness, because
 * a static render never runs an event handler: a sign-in the service rejects has to reach
 * the error element.
 *
 * Every screen reads its language from `useLocale` (S1), so each render happens beneath the
 * real `LocaleProvider`, with a storage that answers with the language the case is about.
 * The English cases are pinned as English, never as "whatever the default is"; the Spanish
 * cases are the new surface the feature adds.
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

// The screens read their transitions from the real session provider, which binds the
// platform token store on import; only that binding is replaced here. Mocking
// `@/context/session-context` itself would hide the provider from every other test file
// in the run, because Bun registers module mocks for the whole run.
const unusedService: SessionService = {
  async signIn() {
    throw new Error("The static render never signs in");
  },
  async signUp() {
    throw new Error("The static render never signs up");
  },
  async signOut() {},
  async restore() {
    return { status: "unauthenticated" };
  },
};

/** The identity a successful sign-up would produce. */
const SESSION_USER = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Ada Lovelace",
  email: "ada@example.com",
  role: null,
};

/** A service whose sign-in always fails the way an invalid password does. */
const rejectingService: SessionService = {
  ...unusedService,
  async signIn() {
    throw new AuthenticationError("Email or password is incorrect.", {
      code: "INVALID_EMAIL_OR_PASSWORD",
      status: 401,
    });
  },
};

mock.module("@/infrastructure/auth/session-service-instance", () => ({
  sessionService: unusedService,
}));

const { SessionProvider, useSession } =
  await import("@/context/session-context");
const { LocaleProvider } = await import("@/context/locale-context");

/** The storage a provider reads its language from, so a screen renders in it. */
function localeStorage(locale: "es" | "en") {
  return {
    async read() {
      return locale;
    },
    async write() {},
  };
}

/**
 * What a screen may be given here: the sign-in screen's one test seam (S4). Every other
 * screen ignores it, which is what lets one type cover both.
 */
type ScreenProps = { googleProvider?: GoogleIdTokenProvider };
type ScreenComponent = React.ComponentType<ScreenProps>;
let SignInScreen: ScreenComponent;
let SignUpScreen: ScreenComponent;

beforeAll(async () => {
  const signIn = await import("../sign-in-screen");
  const signUp = await import("../sign-up-screen");
  SignInScreen = signIn.SignInScreen;
  SignUpScreen = signUp.SignUpScreen;
});

/** Static markup for a language: the provider's default is Spanish (S3). */
function renderHtml(
  locale: "es" | "en",
  children: React.ReactNode,
  service: SessionService = unusedService,
): string {
  return renderToString(
    <LocaleProvider storage={localeStorage(locale)}>
      <SessionProvider service={service}>{children}</SessionProvider>
    </LocaleProvider>,
  );
}

/** A harness render, so state, effects and hydration all run. */
async function harnessFor(
  locale: "es" | "en",
  children: React.ReactNode,
  service: SessionService = unusedService,
): Promise<ReturnType<typeof createHookHarness>> {
  const harness = createHookHarness();
  harness.render(
    <LocaleProvider storage={localeStorage(locale)}>
      <SessionProvider service={service}>{children}</SessionProvider>
    </LocaleProvider>,
  );
  await harness.flush();
  return harness;
}

function labelledInputs(html: string): string[] {
  return Array.from(
    html.matchAll(/aria-label="([^"]*)"/g),
    (match) => match[1],
  );
}

/**
 * The accessible names of `role="button"` elements, i.e. of the controls a person can
 * press. A page title is not one of these, which is what makes the assertion non-tautological.
 */
function buttonLabels(html: string): string[] {
  const labels: string[] = [];
  for (const tag of html.matchAll(/<[a-zA-Z][^>]*role="button"[^>]*>/g)) {
    const label = /aria-label="([^"]*)"/.exec(tag[0]);
    if (label) labels.push(label[1]);
  }
  return labels;
}

/** The labels the fields of a harness render received. */
function fieldLabels(harness: ReturnType<typeof createHookHarness>): string[] {
  return harness
    .components()
    .filter((component) => component.type === AuthField)
    .map((component) => String(component.props.label));
}

/** The titles of the buttons a harness render drew, in order. */
function buttonTitles(harness: ReturnType<typeof createHookHarness>): string[] {
  return harness
    .components()
    .filter((component) => component.type === AppButton)
    .map((component) => String(component.props.title));
}

/** The labels of the switch links a harness render drew, in order. */
function switchLinkLabels(
  harness: ReturnType<typeof createHookHarness>,
): string[] {
  return harness
    .components()
    .filter((component) => component.type === AuthSwitchLink)
    .map((component) => String(component.props.label));
}

describe("sign-in screen", () => {
  it("labels the email and password inputs persistently in English", async () => {
    const harness = await harnessFor("en", <SignInScreen />);

    expect(fieldLabels(harness)).toEqual(["Email address", "Password"]);
  });

  it("labels the email and password inputs persistently in Spanish (S1)", async () => {
    const harness = await harnessFor("es", <SignInScreen />);

    expect(fieldLabels(harness)).toEqual(["Email", "Contraseña"]);
  });

  it("renders the submit control itself, not just the page title", async () => {
    const harness = await harnessFor("en", <SignInScreen />);

    // "Sign in" alone proves nothing: the page title contains it. The control is a button
    // whose accessible name is the action.
    expect(buttonTitles(harness)).toEqual(["Sign in"]);
    expect(switchLinkLabels(harness)).toEqual(["Reset it", "Create one"]);
    // And the switch is still announced as a link, not as plain text.
    expect(renderHtml("es", <SignInScreen />)).toContain('role="link"');
  });

  it("renders no dead Google button", () => {
    const html = renderHtml("es", <SignInScreen />);

    expect(html).not.toContain("Google");
  });

  it("shows the error element when the service rejects the sign-in", async () => {
    const harness = await harnessFor("en", <SignInScreen />, rejectingService);

    fillField(harness, "Email address", "myself@example.com");
    fillField(harness, "Password", "not-the-password");
    await harness.flush();

    const submit = harness
      .components()
      .find(
        (component) =>
          component.type === AppButton && component.props.title === "Sign in",
      );
    expect(submit).toBeDefined();

    await (submit!.props.onPress as () => Promise<void>)();
    await harness.flush();

    expect(errorElement(harness)).toBe("Email or password is incorrect.");
  });

  it("renders the sign-in copy in Spanish (S1)", () => {
    const html = renderHtml("es", <SignInScreen />);

    expect(html).toContain("Iniciar sesión");
    expect(html).toContain("Contraseña");
    expect(html).toContain("Crear una");
  });

  it("shows a refused sign-in in Spanish (S1, S7)", async () => {
    const harness = await harnessFor("es", <SignInScreen />, rejectingService);

    fillField(harness, "Email", "myself@example.com");
    fillField(harness, "Contraseña", "not-the-password");
    await harness.flush();

    const submit = harness
      .components()
      .find(
        (component) =>
          component.type === AppButton &&
          component.props.title === "Iniciar sesión",
      );
    expect(submit).toBeDefined();

    await (submit!.props.onPress as () => Promise<void>)();
    await harness.flush();

    expect(errorElement(harness)).toBe(
      "El email o la contraseña son incorrectos.",
    );
  });

  it("asks a Spanish reader for the password in Spanish (S1)", async () => {
    const harness = await harnessFor("es", <SignInScreen />);

    fillField(harness, "Email", "myself@example.com");
    fillField(harness, "Contraseña", "   ");
    await harness.flush();

    const submit = harness
      .components()
      .find(
        (component) =>
          component.type === AppButton &&
          component.props.title === "Iniciar sesión",
      );
    expect(submit).toBeDefined();

    await (submit!.props.onPress as () => Promise<void>)();
    await harness.flush();

    // The rule is sign-in's own ("something was typed"), and its sentence is the
    // dictionary's, never the English marker the schema carries (S1).
    expect(fieldError(harness, "Contraseña")).toBe(
      "La contraseña es obligatoria",
    );
  });

  it("keeps an unmapped server failure out of the Spanish screen (S7)", async () => {
    const service: SessionService = {
      ...unusedService,
      async signIn() {
        throw new AuthenticationError("Internal Server Error", {
          code: "SOME_NEW_BETTER_AUTH_CODE",
          message: "Internal Server Error",
          status: 500,
        });
      },
    };

    const harness = await harnessFor("es", <SignInScreen />, service);

    fillField(harness, "Email", "myself@example.com");
    fillField(harness, "Contraseña", "not-the-password");
    await harness.flush();

    const submit = harness
      .components()
      .find(
        (component) =>
          component.type === AppButton &&
          component.props.title === "Iniciar sesión",
      );
    expect(submit).toBeDefined();

    await (submit!.props.onPress as () => Promise<void>)();
    await harness.flush();

    expect(errorElement(harness)).toBe(
      "No pudimos autenticarte. Probá de nuevo.",
    );
  });
});

/**
 * The Google control (S4).
 *
 * The screen's whole job here is to ask the platform port for one ID token and hand it to
 * the same transition the email form uses, so the port is what is faked: the token a fake
 * provider hands back is the token a real one hands back. Google's own script is not
 * exercised anywhere — it only runs in a browser, after a person presses a button.
 *
 * The case above ("renders no dead Google button") stays as it was, and it is the
 * unconfigured half of the same rule: with the platform provider, which is the native one
 * in this run, nothing is configured and nothing is rendered.
 */
const GOOGLE_ID_TOKEN = "google-id-token-from-the-browser";

/**
 * The two sentences the web port writes for the two refusals a person can act on, verbatim
 * (S1, S7). They are different advice — "allow third-party sign-in" is not "check your
 * connection" — so each keeps its own kind and its own dictionary line instead of the one
 * generic refusal the dictionary once had.
 */
const NOT_SHOWN_SENTENCE =
  "This browser could not show the Google sign-in window. Allow third-party sign-in, or use your email and password.";
const COULD_NOT_LOAD_SENTENCE =
  "Google sign-in could not be loaded. Check your connection and try again.";

/** A port that hands out one token, and counts how often it was asked to. */
function fakeGoogleProvider(
  overrides: Partial<GoogleIdTokenProvider> = {},
): GoogleIdTokenProvider & { requests: () => number } {
  let requests = 0;
  return {
    available: true,
    async requestIdToken() {
      requests += 1;
      return GOOGLE_ID_TOKEN;
    },
    ...overrides,
    requests: () => requests,
  };
}

/** Every identity the session holds, as the provider renders it (oldest first). */
let sessionUsers: (SessionUser | null)[] = [];

function SessionProbe() {
  const { user } = useSession();
  sessionUsers.push(user);
  return null;
}

describe("sign-in screen and the Google control (S4)", () => {
  it("renders the control when the platform can complete it", async () => {
    const harness = await harnessFor(
      "en",
      <SignInScreen googleProvider={fakeGoogleProvider()} />,
    );

    // The copy a person reads, and the label a screen reader announces.
    expect(buttonTitles(harness)).toEqual(["Sign in", "Continue with Google"]);
  });

  it("renders no control at all when the platform reports it cannot complete one", async () => {
    const harness = await harnessFor(
      "en",
      <SignInScreen
        googleProvider={fakeGoogleProvider({ available: false })}
      />,
    );

    expect(renderHtml("es", <SignInScreen />)).not.toContain("Google");
    expect(buttonTitles(harness)).toEqual(["Sign in"]);
  });

  it("exchanges the provider's token for the session the screen then holds", async () => {
    const provider = fakeGoogleProvider();
    const signIns: SignInInput[] = [];
    const service: SessionService = {
      ...unusedService,
      async signIn(input) {
        signIns.push(input);
        return SESSION_USER;
      },
    };

    sessionUsers = [];
    const harness = await harnessFor(
      "en",
      <>
        <SessionProbe />
        <SignInScreen googleProvider={provider} />
      </>,
      service,
    );

    const control = harness
      .components()
      .find(
        (component) =>
          component.type === AppButton &&
          component.props.title === "Continue with Google",
      );
    expect(control).toBeDefined();

    await (control!.props.onPress as () => Promise<void>)();
    await harness.flush();

    // Asked once, handed over exactly as received, and the identity it bought is the one
    // the session now renders. Nothing about this path is Google-specific.
    expect(provider.requests()).toBe(1);
    expect(signIns).toEqual([{ idToken: GOOGLE_ID_TOKEN }]);
    expect(sessionUsers.at(-1)).toEqual(SESSION_USER);
  });

  it("shows the provider's refusal and signs nobody in when no token arrives", async () => {
    // The provider's own sentence, i.e. the English dictionary line for this kind (S1, S7):
    // "allow third-party sign-in" is advice no other refusal gives, so it survives verbatim.
    const refusal = new GoogleSignInError(NOT_SHOWN_SENTENCE, "not-shown");
    const provider = fakeGoogleProvider({
      async requestIdToken() {
        throw refusal;
      },
    });
    const signIns: SignInInput[] = [];
    const service: SessionService = {
      ...unusedService,
      async signIn(input) {
        signIns.push(input);
        return SESSION_USER;
      },
    };

    sessionUsers = [];
    const harness = await harnessFor(
      "en",
      <>
        <SessionProbe />
        <SignInScreen googleProvider={provider} />
      </>,
      service,
    );

    const control = harness
      .components()
      .find(
        (component) =>
          component.type === AppButton &&
          component.props.title === "Continue with Google",
      );
    await (control!.props.onPress as () => Promise<void>)();
    await harness.flush();

    expect(errorElement(harness)).toBe(NOT_SHOWN_SENTENCE);
    expect(signIns).toEqual([]);
    expect(provider.requests()).toBe(0);
    expect(sessionUsers.at(-1)).toBeNull();
  });

  it("gives a Spanish reader the same advice when the browser could not show the window (S1)", async () => {
    const refusal = new GoogleSignInError(NOT_SHOWN_SENTENCE, "not-shown");
    const provider = fakeGoogleProvider({
      async requestIdToken() {
        throw refusal;
      },
    });

    const harness = await harnessFor(
      "es",
      <SignInScreen googleProvider={provider} />,
    );

    const control = harness
      .components()
      .find(
        (component) =>
          component.type === AppButton &&
          component.props.title === "Continuar con Google",
      );
    expect(control).toBeDefined();

    await (control!.props.onPress as () => Promise<void>)();
    await harness.flush();

    // The same two pieces of advice, in the register the rest of the dictionary uses: the
    // provider's English sentence is the English record, never what a Spanish screen shows.
    expect(errorElement(harness)).toBe(
      "Este navegador no pudo mostrar la ventana de inicio de sesión de Google. Permití el inicio de sesión de terceros o usá tu email y contraseña.",
    );
  });
});

/**
 * The control Google draws (S4).
 *
 * On the web the entry point cannot be our own press: `prompt()` is One Tap, which only
 * appears when the browser already has a Google session and stays away after a dismissal,
 * so a person without one would have no way in. The screen therefore reserves a container
 * and the port draws Google's button into it; the token that comes back is the same token,
 * exchanged through the same `signIn`.
 *
 * The container is asserted in the static markup and the wiring through the harness. The
 * harness has no DOM, so the element the screen's ref fills is an empty slot there — what
 * is asserted is that the screen offers exactly one mount point, never re-offers it on a
 * re-render, and hands the credential or the refusal straight to the screen's exchange.
 */

/** A port that draws the entry point itself, as the browser's does. */
function renderingGoogleProvider(
  overrides: Partial<GoogleIdTokenProvider> = {},
): GoogleIdTokenProvider & {
  mounts: () => number;
  disposes: () => number;
  requests: () => number;
  containers: () => GoogleControlContainer[];
  produceCredential: (idToken: string) => void;
  refuse: (error: GoogleSignInError) => void;
} {
  let mounts = 0;
  let disposes = 0;
  let requests = 0;
  const containers: GoogleControlContainer[] = [];
  let handlers: GoogleSignInControlHandlers | undefined;

  return {
    available: true,

    async requestIdToken() {
      requests += 1;
      return GOOGLE_ID_TOKEN;
    },

    mountControl(
      container: GoogleControlContainer,
      next: GoogleSignInControlHandlers,
    ) {
      mounts += 1;
      containers.push(container);
      handlers = next;
      return () => {
        disposes += 1;
      };
    },

    ...overrides,

    mounts: () => mounts,
    disposes: () => disposes,
    requests: () => requests,
    containers: () => containers,
    produceCredential(idToken) {
      handlers?.onCredential(idToken);
    },
    refuse(error) {
      handlers?.onRefusal(error);
    },
  };
}

describe("sign-in screen and the control Google draws (S4)", () => {
  it("reserves the container Google draws into instead of a button of its own", () => {
    const html = renderHtml(
      "es",
      <SignInScreen googleProvider={renderingGoogleProvider()} />,
    );

    // The place the port draws into, and no control of ours beside it: our "Continue with
    // Google" button cannot be the entry point on a platform that draws its own.
    expect(html).toContain('data-testid="google-sign-in-control"');
    expect(buttonLabels(html)).toEqual(["Iniciar sesión"]);
  });

  it("reserves no container when the platform cannot complete a Google sign-in", () => {
    const html = renderHtml(
      "es",
      <SignInScreen
        googleProvider={renderingGoogleProvider({ available: false })}
      />,
    );

    // `available` is still the whole gate: no client ID, no container, no button.
    expect(html).not.toContain("google-sign-in-control");
    expect(html).not.toContain("Google");
    expect(buttonLabels(html)).toEqual(["Iniciar sesión"]);
  });

  it("offers the control one mount point and never draws it again on a re-render", async () => {
    const provider = renderingGoogleProvider();
    const harness = await harnessFor(
      "en",
      <SignInScreen googleProvider={provider} />,
    );

    expect(provider.mounts()).toBe(1);
    expect(provider.containers()).toHaveLength(1);

    fillField(harness, "Email address", "myself@example.com");
    await harness.flush();

    // A keystroke re-renders the screen; Google's button is not drawn a second time.
    expect(provider.mounts()).toBe(1);
  });

  it("signs the person in with the token the control produces, with no press of ours", async () => {
    const provider = renderingGoogleProvider();
    const signIns: SignInInput[] = [];
    const service: SessionService = {
      ...unusedService,
      async signIn(input) {
        signIns.push(input);
        return SESSION_USER;
      },
    };

    sessionUsers = [];
    const harness = await harnessFor(
      "en",
      <>
        <SessionProbe />
        <SignInScreen googleProvider={provider} />
      </>,
      service,
    );

    // What a person does is press the button Google drew; Google answers on the callback
    // the port registered, and everything after it is the exchange the email form uses.
    provider.produceCredential(GOOGLE_ID_TOKEN);
    await harness.flush();

    expect(signIns).toEqual([{ idToken: GOOGLE_ID_TOKEN }]);
    expect(sessionUsers.at(-1)).toEqual(SESSION_USER);
    // The token came from the rendered control, never from the One Tap request.
    expect(provider.requests()).toBe(0);
    // And the session the exchange established did not redraw Google's button.
    expect(provider.mounts()).toBe(1);
  });

  it("shows the port's refusal from the control and signs nobody in", async () => {
    // A script that never loaded is its own kind, and its own sentence: "check your
    // connection" is not the same advice as "allow third-party sign-in".
    const refusal = new GoogleSignInError(
      COULD_NOT_LOAD_SENTENCE,
      "could-not-load",
    );
    const provider = renderingGoogleProvider();
    const signIns: SignInInput[] = [];
    const service: SessionService = {
      ...unusedService,
      async signIn(input) {
        signIns.push(input);
        return SESSION_USER;
      },
    };

    sessionUsers = [];
    const harness = await harnessFor(
      "en",
      <>
        <SessionProbe />
        <SignInScreen googleProvider={provider} />
      </>,
      service,
    );

    provider.refuse(refusal);
    await harness.flush();

    expect(errorElement(harness)).toBe(COULD_NOT_LOAD_SENTENCE);
    expect(signIns).toEqual([]);
    expect(sessionUsers.at(-1)).toBeNull();
  });

  it("removes the control it drew when the screen goes away", async () => {
    const provider = renderingGoogleProvider();
    const harness = await harnessFor(
      "en",
      <SignInScreen googleProvider={provider} />,
    );

    harness.unmount();

    expect(provider.disposes()).toBe(1);
  });
});

describe("sign-up screen", () => {
  it("labels the name, email and password inputs persistently in English", async () => {
    const harness = await harnessFor("en", <SignUpScreen />);

    expect(fieldLabels(harness)).toEqual([
      "Full name",
      "Email address",
      "Password",
    ]);
  });

  it("labels the name, email and password inputs persistently in Spanish (S1)", async () => {
    const harness = await harnessFor("es", <SignUpScreen />);

    expect(fieldLabels(harness)).toEqual([
      "Nombre completo",
      "Email",
      "Contraseña",
    ]);
  });

  it("renders the submit control itself, not just the page title", async () => {
    const harness = await harnessFor("en", <SignUpScreen />);

    // The title and the button share the text on purpose, so the assertion is on the
    // control: a page with no submit button must fail here.
    expect(buttonTitles(harness)).toEqual(["Create account"]);
    expect(switchLinkLabels(harness)).toEqual(["Sign in"]);
    expect(renderHtml("es", <SignUpScreen />)).toContain('role="link"');
  });

  it("creates an account with exactly what the form collected (S17)", async () => {
    // S17's mobile clause: sign-up creates an account. A static render never presses
    // anything, so this drives the control a person presses and asserts what reached the
    // service — the screen's whole job is to hand the collected fields over unaltered.
    const signUps: SignUpInput[] = [];
    const recordingService: SessionService = {
      ...unusedService,
      async signUp(input) {
        signUps.push(input);
        return SESSION_USER;
      },
    };

    const harness = await harnessFor("en", <SignUpScreen />, recordingService);

    fillField(harness, "Full name", "Ada Lovelace");
    fillField(harness, "Email address", "ada@example.com");
    fillField(harness, "Password", "a-long-enough-password");
    await harness.flush();

    const submit = harness
      .components()
      .find(
        (component) =>
          component.type === AppButton &&
          component.props.title === "Create account",
      );
    expect(submit).toBeDefined();

    await (submit!.props.onPress as () => Promise<void>)();
    await harness.flush();

    expect(signUps).toEqual([
      {
        name: "Ada Lovelace",
        email: "ada@example.com",
        password: "a-long-enough-password",
      },
    ]);
  });

  it("says the name and the whitespace password in Spanish (S1)", async () => {
    const harness = await harnessFor("es", <SignUpScreen />);

    fillField(harness, "Nombre completo", "   ");
    fillField(harness, "Email", "ada@example.com");
    fillField(harness, "Contraseña", "        ");
    await harness.flush();

    const submit = harness
      .components()
      .find(
        (component) =>
          component.type === AppButton &&
          component.props.title === "Crear cuenta",
      );
    expect(submit).toBeDefined();

    await (submit!.props.onPress as () => Promise<void>)();
    await harness.flush();

    // Both rules belong to the shared schemas, which word themselves in English; the form
    // is where they become the sentence a Spanish reader can act on.
    expect(fieldError(harness, "Nombre completo")).toBe(
      "El nombre es obligatorio",
    );
    expect(fieldError(harness, "Contraseña")).toBe(
      "La contraseña no puede tener solo espacios.",
    );
  });
});

/** Types into the field the screen labelled `label`, as a person would. */
function fillField(
  harness: ReturnType<typeof createHookHarness>,
  label: string,
  value: string,
): void {
  const field = harness
    .components()
    .find(
      (component) =>
        component.type === AuthField && component.props.label === label,
    );
  expect(field).toBeDefined();
  (field!.props.onChangeText as (next: string) => void)(value);
}

/** The text of the screen's error element, or `null` when it is not rendered. */
function errorElement(
  harness: ReturnType<typeof createHookHarness>,
): string | null {
  const element = harness
    .components()
    .find(
      (component) =>
        component.type === ThemedText &&
        component.props.testID === "auth-error",
    );
  return element ? String(element.props.children) : null;
}

/** The error the field labelled `label` is showing, or `undefined` when it shows none. */
function fieldError(
  harness: ReturnType<typeof createHookHarness>,
  label: string,
): string | undefined {
  const field = harness
    .components()
    .find(
      (component) =>
        component.type === AuthField && component.props.label === label,
    );
  return field?.props.error as string | undefined;
}
