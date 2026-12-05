import { describe, expect, it } from "bun:test";
import {
  GOOGLE_SIGN_IN_NOT_CONFIGURED,
  type GoogleControlContainer,
  type GoogleSignInControlHandlers,
  type GoogleSignInError,
} from "../google-id-token-provider.contract";
import {
  GOOGLE_IDENTITY_SCRIPT_URL,
  GOOGLE_SIGN_IN_CLOSED,
  GOOGLE_SIGN_IN_COULD_NOT_LOAD,
  createGoogleIdTokenProvider,
  mountControlWith,
  type GisCredentialResponse,
  type GisPromptMoment,
  type GoogleIdentityServices,
} from "../google-id-token-provider.web";

/**
 * The control Google draws, and the token it produces (S4).
 *
 * This is what fixes the entry point: `prompt()` is One Tap, which only appears when the
 * browser already has a Google session and stays away after a dismissal — so on its own it
 * cannot sign in a person who has no Google session at all. Google documents
 * `renderButton(parent, options)` as the explicit sign-in path, and the credential still
 * arrives in the callback `initialize` registered, so the token itself is unchanged.
 *
 * Google's script is not exercised here, and does not need to be: `mountControlWith` takes
 * the services and the container as parameters, so every rule about the wiring is asserted
 * against a fake that behaves like the documented API — it appends the button it "draws",
 * and it calls back with the credential.
 */

const ID_TOKEN = "header.payload.signature";
const CLIENT_ID = "1234-abc.apps.googleusercontent.com";

/** What Google's button needs from a container: somewhere to put what it draws. */
const DRAWN_BUTTON = { drawnBy: "google" } as const;

interface FakeContainer {
  nodes: unknown[];
  appendChild(node: unknown): unknown;
  replaceChildren(): void;
}

/**
 * A container, as the screen's ref hands one over on the web.
 *
 * A plain object rather than a DOM element: this runtime has no DOM, and the only thing
 * the port asks of the container is that something can be put into it and taken out again.
 */
function fakeContainer(): FakeContainer & GoogleControlContainer {
  const nodes: unknown[] = [];
  return {
    nodes,
    appendChild(node: unknown) {
      nodes.push(node);
      return node;
    },
    replaceChildren() {
      nodes.length = 0;
    },
  };
}

interface FakeIdentityServices {
  services: GoogleIdentityServices;
  /** Every call Google's button was drawn with, in order. */
  renders: { container: unknown; options: unknown }[];
  /** Every client ID Google was initialized with, in order. */
  initializedWith: string[];
  prompts: number;
  cancels: number;
  /** Fires the callback `initialize` registered, as a completed sign-in does. */
  report(response: GisCredentialResponse): void;
  /** Fires the moment listener, as One Tap reports what became of the prompt. */
  reportMoment(moment: GisPromptMoment): void;
}

/** The slice of `google.accounts.id` the rendered control touches, without Google. */
function fakeIdentityServices(): FakeIdentityServices {
  const renders: { container: unknown; options: unknown }[] = [];
  const initializedWith: string[] = [];
  let credentialCallback:
    ((response: GisCredentialResponse) => void) | undefined;
  let momentListener: ((moment: GisPromptMoment) => void) | undefined;

  const fake: FakeIdentityServices = {
    renders,
    initializedWith,
    prompts: 0,
    cancels: 0,
    services: {
      accounts: {
        id: {
          initialize(config) {
            initializedWith.push(config.client_id);
            credentialCallback = config.callback;
          },
          prompt(listener) {
            fake.prompts += 1;
            momentListener = listener;
          },
          renderButton(container, options) {
            renders.push({ container, options });
            // Google appends the button it drew into the element it was given.
            (container as FakeContainer).appendChild(DRAWN_BUTTON);
          },
          cancel() {
            fake.cancels += 1;
          },
        },
      },
    },
    report(response) {
      credentialCallback?.(response);
    },
    reportMoment(moment) {
      momentListener?.(moment);
    },
  };

  return fake;
}

/** What the screen hears back, recorded instead of rendered. */
function credentialSink(): {
  handlers: GoogleSignInControlHandlers;
  credentials: string[];
  refusals: GoogleSignInError[];
} {
  const credentials: string[] = [];
  const refusals: GoogleSignInError[] = [];
  return {
    credentials,
    refusals,
    handlers: {
      onCredential(idToken) {
        credentials.push(idToken);
      },
      onRefusal(error) {
        refusals.push(error);
      },
    },
  };
}

describe("the control Google draws (S4)", () => {
  it("draws the button into the container the screen reserved, and hands its token over", () => {
    const container = fakeContainer();
    const gis = fakeIdentityServices();
    const sink = credentialSink();

    mountControlWith(gis.services, CLIENT_ID, container, sink.handlers);

    // The container that arrived from the screen is what Google draws into, with the
    // client ID the server will check as the token's audience.
    expect(gis.initializedWith).toEqual([CLIENT_ID]);
    expect(gis.renders.map((render) => render.container)).toEqual([container]);
    expect(container.nodes).toEqual([DRAWN_BUTTON]);

    // A completed sign-in: the credential arrives in the callback `initialize` registered,
    // exactly where the One Tap path receives it.
    gis.report({ credential: ID_TOKEN });

    expect(sink.credentials).toEqual([ID_TOKEN]);
    expect(sink.refusals).toEqual([]);
  });

  it("removes the button when the screen goes away, and ignores a late credential", () => {
    const container = fakeContainer();
    const gis = fakeIdentityServices();
    const sink = credentialSink();

    const dispose = mountControlWith(
      gis.services,
      CLIENT_ID,
      container,
      sink.handlers,
    );
    expect(container.nodes).toEqual([DRAWN_BUTTON]);

    dispose();

    // Nothing Google drew outlives the screen that reserved the container, and the One Tap
    // prompt it opened does not float over the next screen either.
    expect(container.nodes).toEqual([]);
    expect(gis.cancels).toBe(1);

    // Google's callback can still fire after the container is gone; a screen that has
    // unmounted must never hear about it.
    gis.report({ credential: ID_TOKEN });
    expect(sink.credentials).toEqual([]);
  });

  it("leaves exactly one button when it is mounted again into the same container", () => {
    const container = fakeContainer();
    const gis = fakeIdentityServices();
    const sink = credentialSink();

    mountControlWith(gis.services, CLIENT_ID, container, sink.handlers)();
    mountControlWith(gis.services, CLIENT_ID, container, sink.handlers);

    // A second mount replaces the first button instead of stacking a second one on it.
    expect(container.nodes).toEqual([DRAWN_BUTTON]);
  });

  it("refuses in the app's words when Google answers without a credential", () => {
    const container = fakeContainer();
    const gis = fakeIdentityServices();
    const sink = credentialSink();

    mountControlWith(gis.services, CLIENT_ID, container, sink.handlers);
    gis.report({});

    expect(sink.credentials).toEqual([]);
    expect(sink.refusals.map((error) => error.message)).toEqual([
      GOOGLE_SIGN_IN_CLOSED,
    ]);
    // Answered without a credential is the window the person closed, which the screen tells
    // with its own cancelled line rather than with this English sentence (S1).
    expect(sink.refusals.map((error) => error.kind)).toEqual(["cancelled"]);
  });

  it("does not treat One Tap as the entry point", () => {
    // The prompt is a hint for a person who already has a Google session, never the flow:
    // a prompt that is not displayed, skipped or dismissed is not a refusal, because the
    // button Google drew is on screen and still works.
    const container = fakeContainer();
    const gis = fakeIdentityServices();
    const sink = credentialSink();

    mountControlWith(gis.services, CLIENT_ID, container, sink.handlers);
    expect(gis.prompts).toBe(1);

    gis.reportMoment({
      isNotDisplayed: () => true,
      isSkippedMoment: () => true,
      isDismissedMoment: () => true,
    });

    expect(sink.refusals).toEqual([]);
    expect(container.nodes).toEqual([DRAWN_BUTTON]);

    gis.report({ credential: ID_TOKEN });
    expect(sink.credentials).toEqual([ID_TOKEN]);
  });

  it("draws nothing into a container it was not given", () => {
    // The screen reserves the container with a ref, so the first pass can arrive with an
    // empty slot. The port draws nothing then, and the disposer it returns is still safe.
    const gis = fakeIdentityServices();
    const sink = credentialSink();

    const dispose = mountControlWith(
      gis.services,
      CLIENT_ID,
      null,
      sink.handlers,
    );

    expect(gis.initializedWith).toEqual([]);
    expect(gis.renders).toEqual([]);
    expect(() => dispose()).not.toThrow();
  });
});

/**
 * The same control, reached the way the screen reaches it: through the web port, which
 * loads Google's script first.
 *
 * The browser is faked at the two places the port touches it — `document.head` receiving
 * the script element, and the two events that element reports — so the load path (and its
 * failure) is proven without a network or a real DOM. The fake is installed and removed by
 * each case, so nothing leaks into another file's run.
 */
interface FakeScript {
  src: string;
  async: boolean;
  defer: boolean;
  emit(event: "load" | "error"): void;
}

function installFakeBrowser(): {
  scripts: FakeScript[];
  setGoogle(google: GoogleIdentityServices): void;
  restore(): void;
} {
  const scripts: FakeScript[] = [];
  const globals = globalThis as { document?: unknown; google?: unknown };
  const previous = { document: globals.document, google: globals.google };

  globals.google = undefined;
  globals.document = {
    head: {
      appendChild(node: FakeScript) {
        scripts.push(node);
        return node;
      },
    },
    createElement() {
      const registered: Record<"load" | "error", (() => void)[]> = {
        load: [],
        error: [],
      };
      return {
        src: "",
        async: false,
        defer: false,
        addEventListener(event: "load" | "error", listener: () => void) {
          registered[event].push(listener);
        },
        emit(event: "load" | "error") {
          for (const listener of registered[event]) listener();
        },
      };
    },
  };

  return {
    scripts,
    setGoogle(google) {
      globals.google = google;
    },
    restore() {
      globals.document = previous.document;
      globals.google = previous.google;
    },
  };
}

/** Lets the load promise's continuations run. */
function settle(): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

/** The web port, with its own control, or a failure that says why it has none. */
function webPort(clientId: string | undefined) {
  const provider = createGoogleIdTokenProvider(clientId);
  const mountControl = provider.mountControl;
  if (!mountControl) {
    throw new Error("The web port must draw its own Google control");
  }
  return mountControl;
}

describe("the rendered Google control in a browser (S4)", () => {
  it("refuses before it touches the browser when no client ID is configured", () => {
    const browser = installFakeBrowser();
    const container = fakeContainer();
    const sink = credentialSink();

    try {
      const dispose = webPort(undefined)(container, sink.handlers);

      // No script, no network, nothing drawn: the absence rule holds at the port too.
      expect(browser.scripts).toEqual([]);
      expect(container.nodes).toEqual([]);
      expect(sink.refusals.map((error) => error.message)).toEqual([
        GOOGLE_SIGN_IN_NOT_CONFIGURED,
      ]);
      expect(() => dispose()).not.toThrow();
    } finally {
      browser.restore();
    }
  });

  it("says so when Google's script cannot be loaded, instead of leaving an empty slot", async () => {
    const browser = installFakeBrowser();
    const container = fakeContainer();
    const sink = credentialSink();

    try {
      const dispose = webPort(CLIENT_ID)(container, sink.handlers);

      expect(browser.scripts).toHaveLength(1);
      expect(browser.scripts[0].src).toBe(GOOGLE_IDENTITY_SCRIPT_URL);

      browser.scripts[0].emit("error");
      await settle();

      expect(sink.refusals.map((error) => error.message)).toEqual([
        GOOGLE_SIGN_IN_COULD_NOT_LOAD,
      ]);
      // A script that never loaded is its own kind: the screen tells it with the line about
      // checking the connection, not the generic refusal (S1, S7).
      expect(sink.refusals.map((error) => error.kind)).toEqual([
        "could-not-load",
      ]);
      expect(container.nodes).toEqual([]);
      dispose();
    } finally {
      browser.restore();
    }
  });

  it("draws Google's button into the container once the script is there", async () => {
    const browser = installFakeBrowser();
    const container = fakeContainer();
    const sink = credentialSink();
    const gis = fakeIdentityServices();

    try {
      const dispose = webPort(CLIENT_ID)(container, sink.handlers);

      browser.setGoogle(gis.services);
      browser.scripts[0].emit("load");
      await settle();

      expect(gis.initializedWith).toEqual([CLIENT_ID]);
      expect(container.nodes).toEqual([DRAWN_BUTTON]);

      gis.report({ credential: ID_TOKEN });
      expect(sink.credentials).toEqual([ID_TOKEN]);
      expect(sink.refusals).toEqual([]);

      dispose();
      expect(container.nodes).toEqual([]);
    } finally {
      browser.restore();
    }
  });

  it("draws nothing into a container whose screen went away before Google arrived", async () => {
    // The script is loaded once and shared (the case above is what loaded it), so a second
    // mount is served from the same promise — and that promise still settles after the
    // screen that asked for it has gone. Nothing may be drawn into a container that no
    // longer exists, and no second `<script>` may appear.
    const browser = installFakeBrowser();
    const container = fakeContainer();
    const sink = credentialSink();

    try {
      const dispose = webPort(CLIENT_ID)(container, sink.handlers);
      dispose();
      await settle();

      expect(browser.scripts).toEqual([]);
      expect(container.nodes).toEqual([]);
      expect(sink.refusals).toEqual([]);
    } finally {
      browser.restore();
    }
  });
});
