import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  mock,
  spyOn,
} from "bun:test";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createHookHarness } from "@/context/__tests__/hook-harness";
import { fakeKvStore } from "@/i18n/__tests__/fake-kv-store";
import { appShellScreens, deriveSessionGate } from "@/context/session-gate";
import type {
  SessionRevoke,
  SessionService,
  SessionUser,
} from "@/infrastructure/auth/session-service";

/**
 * The incomplete-sign-out notice (S5).
 *
 * The finding is about where the notice lives, so the cases here render it where the app does:
 * around the real session provider and the app branch's real screen, as a sibling of the gate.
 * The branch's screen is the settings screen — the one that asks for the sign-out — and the
 * branch the shell opens is decided by the layout's own two calls (`deriveSessionGate`, then
 * `appShellScreens`), so "the gate unmounted the screen" is the real decision and not a test
 * flag.
 *
 * `_layout.tsx` itself is still not importable from a test: a route file links `Stack` against
 * the real `expo-router` once a sibling test file has loaded it. The shell is therefore
 * composed from the same decisions the layout makes, and the layout's own side of the wiring is
 * the one import of this module it renders.
 */
mock.module("expo-sqlite", () => ({
  SQLiteProvider: ({ children }: { children?: React.ReactNode }) => children,
  // One stable handle for the whole tree: the mirror re-runs when its database changes.
  useSQLiteContext: () => ({ getFirstAsync: async () => null }),
}));
// The settings screen reads its language through the locale provider, which persists through
// `expo-sqlite/kv-store`: the native module behind it has no implementation in this process.
mock.module("expo-sqlite/kv-store", () => ({ default: fakeKvStore.module }));

/** The identity the launch restore finds. */
const USER: SessionUser = {
  id: "e0000000-0000-4000-8000-000000000001",
  name: "My self",
  email: "myself@example.com",
  role: "user",
};

const INCOMPLETE =
  "Your session may still be active: the server could not be reached to end it.";

/** The script the provider's sign-out answers with; reset before every case. */
const script = {
  revokes: [] as (SessionRevoke | void)[],
  /** Set to make the next sign-out wait for the test instead of answering at once. */
  hold: false,
  /** The `resolve` of every sign-out started while `hold` was set, in press order. */
  held: [] as ((outcome: SessionRevoke | void) => void)[],
  calls: { signOut: 0 },
};

const shellService: SessionService = {
  async signIn() {
    return USER;
  },
  async signUp() {
    return USER;
  },
  async signOut() {
    script.calls.signOut += 1;
    if (script.hold) {
      return new Promise<SessionRevoke | void>((resolve) => {
        script.held.push(resolve);
      });
    }
    return script.revokes.shift();
  },
  async restore() {
    return { status: "authenticated", user: USER };
  },
};

mock.module("@/infrastructure/auth/session-service-instance", () => ({
  sessionService: shellService,
}));

const { SessionProvider, useSession } =
  await import("@/context/session-context");
const { LocaleProvider } = await import("@/context/locale-context");
const { SignOutIncompleteNotice } = await import("../sign-out-notice");
const { AppButton, ChipButton, ThemedText } = await import("@/components");
const { default: SettingsScreen } = await import("@/app/(tabs)/settings");

/**
 * The app shell `_layout.tsx` builds, without the navigator.
 *
 * The children are the routes declared outside both guards (reachable in either state);
 * `(tabs)` is what the app branch contains, and its Settings tab is the real screen that asks
 * for the sign-out. The notice is a sibling of that branch, exactly as the tree renders it.
 */
function Shell() {
  const { user, isLoading, restoreProblem } = useSession();
  const state = deriveSessionGate({ user, isLoading, restoreProblem });
  const showsApp =
    state === "authenticated" || state === "unauthenticated"
      ? appShellScreens(state).app
      : false;

  return (
    <>
      {showsApp ? <SettingsScreen /> : null}
      <SignOutIncompleteNotice />
    </>
  );
}

/**
 * Holds the cache drop open, which is where the review measured the gap (R1-003).
 *
 * The provider's own single-flight covers the revoke; this is the window after it settles and
 * before the sequence reaches `clear()`, where no provider flag is up and a press on the other
 * control would otherwise start a whole second sequence.
 */
function createResetGate(realReset: () => Promise<void>) {
  const gate = {
    holding: false,
    pending: [] as (() => void)[],
    /** Makes every later `resetQueries` wait for {@link release}. */
    hold() {
      gate.holding = true;
    },
    /** Answers every reset the gate caught, and stops catching. */
    release() {
      gate.holding = false;
      for (const resolve of gate.pending.splice(0)) resolve();
    },
  };

  return {
    gate,
    run: () => {
      if (!gate.holding) return realReset();
      return new Promise<void>((resolve) => {
        gate.pending.push(resolve);
      });
    },
  };
}

/**
 * Renders the shell and settles the launch, as the app does.
 *
 * The language is the one the `LocaleProvider` is given, so the notice is asserted in the
 * language a reader chose rather than in whatever the default happens to be (S1, S3).
 */
async function renderShell(locale: "en" | "es" = "en") {
  const harness = createHookHarness();
  const queryClient = new QueryClient();
  const realReset = queryClient.resetQueries.bind(queryClient);
  // The two writes the sign-out sequence makes, counted: they are what a second sign-out
  // would duplicate, and the cache drop is the half a joined press must not repeat (R1-003).
  const cacheDrops = {
    reset: spyOn(queryClient, "resetQueries"),
    clear: spyOn(queryClient, "clear"),
  };
  const resets = createResetGate(realReset);
  cacheDrops.reset.mockImplementation(resets.run);
  harness.render(
    <QueryClientProvider client={queryClient}>
      <LocaleProvider storage={localeStorage(locale)}>
        <SessionProvider service={shellService}>
          <Shell />
        </SessionProvider>
      </LocaleProvider>
    </QueryClientProvider>,
  );
  await harness.flush();
  return { harness, queryClient, cacheDrops, resets: resets.gate };
}

/** The storage the provider reads its language from, so the shell renders in it. */
function localeStorage(locale: "en" | "es") {
  return {
    async read() {
      return locale;
    },
    async write() {},
  };
}

/** Whether a component of this type is in the tree that is currently rendered. */
function isRendered(
  harness: ReturnType<typeof createHookHarness>,
  type: unknown,
): boolean {
  return harness.components().some((component) => component.type === type);
}

/** The notice's message, or `null` when the shell shows no notice. */
function notice(harness: ReturnType<typeof createHookHarness>): string | null {
  const element = harness
    .components()
    .find((component) => component.props.testID === "sign-out-incomplete");
  return element ? String(element.props.children) : null;
}

/** How many copies of the notice the shell rendered. */
function noticeCopies(harness: ReturnType<typeof createHookHarness>): number {
  return harness
    .components()
    .filter((component) => component.props.testID === "sign-out-incomplete")
    .length;
}

/** Every control the tree currently offers, by the label it carries. */
function titles(harness: ReturnType<typeof createHookHarness>): string[] {
  return harness
    .components()
    .filter(
      (component) =>
        component.type === ChipButton || component.type === AppButton,
    )
    .map((component) => String(component.props.title));
}

/** Presses the control a person presses, by the label it carries. */
async function press(
  harness: ReturnType<typeof createHookHarness>,
  title: string,
) {
  const control = harness
    .components()
    .find(
      (component) =>
        (component.type === ChipButton || component.type === AppButton) &&
        component.props.title === title,
    );
  expect(control).toBeDefined();
  await (control!.props.onPress as () => Promise<void>)();
  await harness.flush();
}

/**
 * Starts a press and lets the tree settle without waiting for its answer.
 *
 * What an overlapping press needs: the first control is still waiting for its revoke
 * deadline when the second one is pressed, and the harness cannot flush a promise nobody has
 * answered yet.
 */
async function startPress(
  harness: ReturnType<typeof createHookHarness>,
  title: string,
): Promise<{ done: Promise<void> }> {
  const control = harness
    .components()
    .find(
      (component) =>
        (component.type === ChipButton || component.type === AppButton) &&
        component.props.title === title,
    );
  expect(control).toBeDefined();
  const done = (control!.props.onPress as () => Promise<void>)();
  await harness.flush();
  return { done };
}

/** The control carrying a label, whether or not it is disabled. */
function controlTitled(
  harness: ReturnType<typeof createHookHarness>,
  title: string,
) {
  return harness
    .components()
    .find(
      (component) =>
        (component.type === ChipButton || component.type === AppButton) &&
        component.props.title === title,
    );
}

/** Presses the notice's own text child, as a person reads it. */
function noticeText(harness: ReturnType<typeof createHookHarness>) {
  return harness
    .components()
    .find(
      (component) =>
        component.type === ThemedText &&
        component.props.testID === "sign-out-incomplete",
    );
}

beforeEach(() => {
  script.revokes = [];
  script.hold = false;
  script.held = [];
  script.calls.signOut = 0;
  restoreErrorLog = null;
});

afterEach(() => {
  restoreErrorLog?.();
});

/**
 * The console report a surface publishes about an incomplete sign-out, captured.
 *
 * A joined press must not report the outcome the press that opened the sequence is already
 * reporting (R1-003), so how many times the sentence is logged is the observable.
 */
let restoreErrorLog: (() => void) | null = null;

function captureReports() {
  const reports: string[] = [];
  const spy = spyOn(console, "error").mockImplementation(
    (...args: unknown[]) => {
      reports.push(args.map((arg) => String(arg)).join(" "));
    },
  );
  restoreErrorLog = () => spy.mockRestore();
  return {
    reports,
    /** How many reports were about the session the server did not end. */
    incomplete: () =>
      reports.filter((report) => report.includes("may still be active")).length,
  };
}

describe("an incomplete sign-out survives the gate (S5)", () => {
  it("keeps the notice after the native identity clears", async () => {
    // Native: the cleared token was the only proof this device held, so the identity goes.
    script.revokes = [
      {
        revoke: "unreachable",
        revokeError: new Error("fetch failed"),
        endsSessionOnClear: true,
      },
    ];

    const { harness } = await renderShell();
    expect(isRendered(harness, SettingsScreen)).toBe(true);
    expect(notice(harness)).toBeNull();

    await press(harness, "Sign out");

    // The app branch closed, so the screen that used to hold the notice is gone...
    expect(script.calls.signOut).toBe(1);
    expect(isRendered(harness, SettingsScreen)).toBe(false);
    // ... and the person still reads that the sign-out is incomplete.
    expect(notice(harness)).toBe(INCOMPLETE);
    expect(noticeText(harness)?.props.color).toBeDefined();
    // The way to act on it is there too.
    expect(titles(harness)).toContain("Try again");
  });

  it("shows exactly one copy of the notice when the identity is kept", async () => {
    // Web: the cookie is the session and nothing local can clear it, so the identity stays.
    script.revokes = [
      {
        revoke: "unreachable",
        revokeError: new Error("fetch failed"),
        endsSessionOnClear: false,
      },
    ];

    const { harness } = await renderShell();
    await press(harness, "Sign out");

    // The session is still the one the person is using, so its screen is still up.
    expect(script.calls.signOut).toBe(1);
    expect(isRendered(harness, SettingsScreen)).toBe(true);
    // One fact, one notice: the shell's. A second copy on the screen was the old shape.
    expect(noticeCopies(harness)).toBe(1);
    expect(
      harness
        .components()
        .filter(
          (component) => component.props.testID === "sign-out-incomplete",
        ),
    ).toHaveLength(1);
    // The screen's own control is the ordinary sign-out again: the retry is the notice's.
    expect(titles(harness)).toContain("Sign out");
  });

  it("asks the same sign-out from the retry, cache drop included", async () => {
    script.revokes = [
      {
        revoke: "unreachable",
        revokeError: new Error("fetch failed"),
        endsSessionOnClear: true,
      },
      { revoke: "unreachable", revokeError: new Error("fetch failed") },
    ];

    const { harness, queryClient } = await renderShell();
    await press(harness, "Sign out");
    expect(notice(harness)).toBe(INCOMPLETE);

    // A cached answer for the identity that is leaving.
    queryClient.setQueryData(["readings"], [{ id: "reading-1" }]);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(1);

    await press(harness, "Try again");

    // The retry is the same sign-out the screen performs, not a second one: the same provider
    // transition, and the same `runSignOutSequence` sequence around it.
    expect(script.calls.signOut).toBe(2);
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    expect(notice(harness)).toBe(INCOMPLETE);
  });

  it("clears the notice once the retry reaches the server", async () => {
    script.revokes = [
      {
        revoke: "unreachable",
        revokeError: new Error("fetch failed"),
        endsSessionOnClear: true,
      },
      { revoke: "revoked", endsSessionOnClear: true },
    ];

    const { harness } = await renderShell();
    await press(harness, "Sign out");
    expect(notice(harness)).toBe(INCOMPLETE);

    await press(harness, "Try again");

    expect(script.calls.signOut).toBe(2);
    expect(notice(harness)).toBeNull();
    expect(noticeCopies(harness)).toBe(0);
    expect(titles(harness)).not.toContain("Try again");
  });

  it("shows no notice when the server ended the session", async () => {
    script.revokes = [{ revoke: "revoked", endsSessionOnClear: true }];

    const { harness } = await renderShell();
    await press(harness, "Sign out");

    expect(script.calls.signOut).toBe(1);
    expect(noticeCopies(harness)).toBe(0);
  });

  it("says the notice and its retry in the language the app is read in (S1)", async () => {
    script.revokes = [
      {
        revoke: "unreachable",
        revokeError: new Error("fetch failed"),
        endsSessionOnClear: true,
      },
    ];

    const { harness } = await renderShell("es");
    await press(harness, "Sign out");

    // The provider records the fact in English; the surface that states it reads the
    // dictionary of the active locale, so a Spanish reader is not told it in English.
    expect(notice(harness)).toBe(
      "Tu sesión puede seguir activa: no pudimos conectar con el servidor para cerrarla.",
    );
    expect(titles(harness)).toContain("Reintentar");
    expect(titles(harness)).not.toContain("Try again");
  });

  it("never states the provider's English message in Spanish (S1)", async () => {
    script.revokes = [
      {
        revoke: "unreachable",
        revokeError: new Error("fetch failed"),
        endsSessionOnClear: false,
      },
    ];

    const { harness } = await renderShell("es");
    await press(harness, "Sign out");

    // The same fact the provider carries, and not the sentence it carries it in.
    expect(notice(harness)).not.toBe(INCOMPLETE);
    expect(notice(harness)).not.toContain("still be active");
  });
});

/**
 * The two controls that ask for a sign-out are one transition (R1-003).
 *
 * The banner's retry and the settings screen's own control run the same provider transition,
 * and either can be pressed while the other is still waiting for its revoke deadline. Two
 * sequences would mean two service calls, two cache drops and two outcomes racing for the same
 * fact, so the second press is refused: the provider answers it with the run already open, and
 * the surface it was pressed on starts no sequence of its own.
 */
describe("one sign-out across the two controls (R1-003)", () => {
  /** An unreachable revoke that keeps the identity, so both controls stay on screen. */
  const KEEPS_IDENTITY: SessionRevoke = {
    revoke: "unreachable",
    revokeError: new Error("fetch failed"),
    endsSessionOnClear: false,
  };

  /** The revoke that did reach the server: the identity and the notice both go with it. */
  const ENDS_SESSION: SessionRevoke = {
    revoke: "revoked",
    endsSessionOnClear: true,
  };

  it("refuses the screen's press while the banner's retry is in flight", async () => {
    script.revokes = [KEEPS_IDENTITY];
    const { harness, cacheDrops } = await renderShell();

    // One earlier attempt left the notice up and the session in front of the person.
    await press(harness, "Sign out");
    expect(notice(harness)).toBe(INCOMPLETE);
    expect(isRendered(harness, SettingsScreen)).toBe(true);

    const callsBefore = script.calls.signOut;
    const dropsBefore = cacheDrops.clear.mock.calls.length;

    script.hold = true;
    const retry = await startPress(harness, "Try again");
    expect(script.calls.signOut).toBe(callsBefore + 1);

    // The screen's own control says a sign-out is in flight, and a press on it is refused:
    // no second sequence, so no second service call and no second cache drop.
    expect(controlTitled(harness, "Sign out")).toBeUndefined();
    expect(controlTitled(harness, "Signing out…")?.props.disabled).toBe(true);
    await startPress(harness, "Signing out…");

    expect(script.calls.signOut).toBe(callsBefore + 1);
    expect(cacheDrops.clear.mock.calls.length).toBe(dropsBefore);

    // The outcome the first press is waiting for is the outcome that lands.
    script.held[0](ENDS_SESSION);
    await retry.done;
    await harness.flush();

    expect(script.calls.signOut).toBe(callsBefore + 1);
    expect(cacheDrops.clear.mock.calls.length).toBe(dropsBefore + 1);
    expect(cacheDrops.reset.mock.calls.length).toBe(dropsBefore + 1);
    expect(notice(harness)).toBeNull();
    expect(isRendered(harness, SettingsScreen)).toBe(false);
  });

  it("refuses the banner's retry while the screen's press is in flight", async () => {
    script.revokes = [KEEPS_IDENTITY];
    const { harness, cacheDrops } = await renderShell();

    await press(harness, "Sign out");
    expect(notice(harness)).toBe(INCOMPLETE);

    const callsBefore = script.calls.signOut;
    const dropsBefore = cacheDrops.clear.mock.calls.length;

    script.hold = true;
    const screenPress = await startPress(harness, "Sign out");
    expect(script.calls.signOut).toBe(callsBefore + 1);

    // The banner says a sign-out is in flight and refuses its own press.
    expect(controlTitled(harness, "Try again")).toBeUndefined();
    expect(controlTitled(harness, "Trying again…")?.props.disabled).toBe(true);
    await startPress(harness, "Trying again…");

    expect(script.calls.signOut).toBe(callsBefore + 1);
    expect(cacheDrops.clear.mock.calls.length).toBe(dropsBefore);

    script.held[0](ENDS_SESSION);
    await screenPress.done;
    await harness.flush();

    expect(script.calls.signOut).toBe(callsBefore + 1);
    expect(cacheDrops.clear.mock.calls.length).toBe(dropsBefore + 1);
    expect(cacheDrops.reset.mock.calls.length).toBe(dropsBefore + 1);
    expect(notice(harness)).toBeNull();
    expect(isRendered(harness, SettingsScreen)).toBe(false);
  });
});

/**
 * The whole sequence is one run, not only the provider transition (R1-003).
 *
 * The review measured the residual exactly: the provider's flag drops when its transition
 * settles, and the sequence still has the cache drop to do, so a press on the *other* control
 * inside that window started a second sequence — two service calls and two cache drops for what
 * the person believes is one sign-out, in both surface orders. The provider cannot close that
 * window, because it has no fact to read in it; the sequence can, because the window is inside
 * the sequence.
 *
 * These cases reproduce the verifier's probe: a notice is seeded so both controls are on screen,
 * the cache drop is held open, and the other control is pressed inside the window. One service
 * call, one cache drop, one outcome, reported once.
 */
describe("one sign-out sequence across the two controls (R1-003)", () => {
  /** An unreachable revoke that keeps the identity, so both controls stay on screen. */
  const KEEPS_IDENTITY: SessionRevoke = {
    revoke: "unreachable",
    revokeError: new Error("fetch failed"),
    endsSessionOnClear: false,
  };

  /**
   * Seeds the notice: one sign-out the server did not end, with the identity kept.
   *
   * Two revokes are scripted because the seed consumes the first; the second is what a second
   * sequence would consume, so a run that asked the service twice would still find an answer
   * instead of reporting an outcome of its own.
   */
  async function renderWithNotice() {
    script.revokes = [KEEPS_IDENTITY, KEEPS_IDENTITY];
    const shell = await renderShell();
    await press(shell.harness, "Sign out");
    expect(notice(shell.harness)).toBe(INCOMPLETE);
    return shell;
  }

  it("runs one sequence when the screen's control is pressed inside the banner's cache drop", async () => {
    const { harness, cacheDrops, resets } = await renderWithNotice();
    const reports = captureReports();

    // The pair is measured on its own: the seed above already asked the service once.
    script.calls.signOut = 0;
    cacheDrops.reset.mockClear();
    cacheDrops.clear.mockClear();

    resets.hold();
    const retry = await startPress(harness, "Try again");
    expect(script.calls.signOut).toBe(1);

    // The window the review measured: the revoke has settled, the sequence is waiting on the
    // cache drop, and no provider flag is up — the screen's control is offered again.
    expect(controlTitled(harness, "Sign out")?.props.disabled).toBe(false);
    expect(controlTitled(harness, "Sign out")).toBeDefined();

    // Pressed inside that window, the other control joins the run that is open instead of
    // opening a second one. The count is taken here, before the releases, so the diff says
    // which press asked the service twice.
    const screenPress = await startPress(harness, "Sign out");
    const duringWindow = script.calls.signOut;

    resets.release();
    await retry.done;
    await screenPress.done;
    await harness.flush();

    // One sequence: one service call, one cache drop, and the notice is still the one fact.
    expect({
      duringWindow,
      serviceCalls: script.calls.signOut,
      resets: cacheDrops.reset.mock.calls.length,
      clears: cacheDrops.clear.mock.calls.length,
    }).toEqual({ duringWindow: 1, serviceCalls: 1, resets: 1, clears: 1 });
    // One outcome: the press that opened the run reports it, the joined press does not.
    expect(reports.incomplete()).toBe(1);
    expect(notice(harness)).toBe(INCOMPLETE);
    expect(noticeCopies(harness)).toBe(1);
  });

  it("runs one sequence when the banner's retry is pressed inside the screen's cache drop", async () => {
    const { harness, cacheDrops, resets } = await renderWithNotice();
    const reports = captureReports();

    script.calls.signOut = 0;
    cacheDrops.reset.mockClear();
    cacheDrops.clear.mockClear();

    resets.hold();
    const screenPress = await startPress(harness, "Sign out");
    expect(script.calls.signOut).toBe(1);

    // Same window, other order: the banner's retry is offered while the screen's sequence is
    // still dropping the cache.
    expect(controlTitled(harness, "Try again")).toBeDefined();
    expect(controlTitled(harness, "Try again")?.props.disabled).toBe(false);

    const retry = await startPress(harness, "Try again");
    const duringWindow = script.calls.signOut;

    resets.release();
    await screenPress.done;
    await retry.done;
    await harness.flush();

    expect({
      duringWindow,
      serviceCalls: script.calls.signOut,
      resets: cacheDrops.reset.mock.calls.length,
      clears: cacheDrops.clear.mock.calls.length,
    }).toEqual({ duringWindow: 1, serviceCalls: 1, resets: 1, clears: 1 });
    expect(reports.incomplete()).toBe(1);
    expect(notice(harness)).toBe(INCOMPLETE);
    expect(noticeCopies(harness)).toBe(1);
  });
});
