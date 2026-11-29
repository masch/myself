import { beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createHookHarness } from "@/context/__tests__/hook-harness";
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

/** Renders the shell and settles the launch, as the app does. */
async function renderShell() {
  const harness = createHookHarness();
  const queryClient = new QueryClient();
  // The two writes `signOutAndClearCache` makes, counted: they are what a second sign-out
  // would duplicate, and the cache drop is the half a joined press must not repeat (R1-003).
  const cacheDrops = {
    reset: spyOn(queryClient, "resetQueries"),
    clear: spyOn(queryClient, "clear"),
  };
  harness.render(
    <QueryClientProvider client={queryClient}>
      <SessionProvider service={shellService}>
        <Shell />
      </SessionProvider>
    </QueryClientProvider>,
  );
  await harness.flush();
  return { harness, queryClient, cacheDrops };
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
});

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
    // transition, and the same `signOutAndClearCache` sequence around it.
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
