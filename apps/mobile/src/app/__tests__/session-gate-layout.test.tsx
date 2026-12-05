import { describe, expect, it, mock } from "bun:test";
import React from "react";
import { createHookHarness } from "@/context/__tests__/hook-harness";
import { fakeKvStore } from "@/i18n/__tests__/fake-kv-store";
import {
  appShellScreens,
  deriveSessionGate,
  type AppShellMode,
  type SessionGateState,
} from "@/context/session-gate";
import type {
  PasswordResetOutcome,
  PasswordResetService,
} from "@/infrastructure/auth/password-reset-service";
import type {
  SessionRestore,
  SessionRevoke,
  SessionService,
  SessionUser,
} from "@/infrastructure/auth/session-service";

/**
 * The gate a completed reset leaves behind (S6).
 *
 * The finding is that the recovery path ended on a route the guard does not mount: a signed-in
 * reset kept the identity, so the gate stayed on the app branch, and `/sign-in` — declared only
 * in the auth branch — was not registered while the action pointed at it. This file drives the
 * real screen and the real provider, and reads the same two decisions the root layout makes
 * (`deriveSessionGate`, then `appShellScreens`) around them, so the route the outcome names is
 * checked against the branch the gate actually opens.
 *
 * It does not render `_layout.tsx`: a route file cannot be imported in a run with more than one
 * test file, because the real `expo-router` module record wins over the navigator mock once a
 * sibling file has loaded it (`SyntaxError: Export named 'Stack' not found`). The shell's own
 * surfaces are pinned where they can be — the settings screen's sign-out in
 * `settings-screen.test.tsx`, the notice in the provider's state there, and the reset's
 * transition in `password-recovery-screens.test.tsx`.
 */

/**
 * The two decisions the root layout makes, in the order it makes them: a gate state that
 * never resolved a session renders a full-screen surface instead of a navigator, and every
 * other state names the branch it opens.
 */
function shellFor(user: SessionUser | null) {
  const state: SessionGateState = deriveSessionGate({
    user,
    isLoading: false,
  });
  if (state !== "authenticated" && state !== "unauthenticated") {
    throw new Error(`A settled gate cannot be ${state}`);
  }
  const mode: AppShellMode = state;
  return appShellScreens(mode);
}

/** The identity the launch restore finds. */
const USER: SessionUser = {
  id: "e0000000-0000-4000-8000-000000000001",
  name: "My self",
  email: "myself@example.com",
  role: "user",
};

/** The script both services answer with. */
const script = {
  restore: { status: "authenticated", user: USER } as SessionRestore,
  revokes: [] as (SessionRevoke | void)[],
  reset: { status: "reset" } as PasswordResetOutcome,
  calls: { reset: 0 },
};

const layoutService: SessionService = {
  async signIn() {
    return USER;
  },
  async signUp() {
    return USER;
  },
  async signOut() {
    return script.revokes.shift();
  },
  async restore() {
    return script.restore;
  },
};

const layoutResetService: PasswordResetService = {
  async request() {
    return { status: "sent" };
  },
  async complete() {
    script.calls.reset += 1;
    return script.reset;
  },
};

mock.module("@/infrastructure/auth/session-service-instance", () => ({
  sessionService: layoutService,
}));

mock.module("@/infrastructure/auth/password-reset-service-instance", () => ({
  passwordResetService: layoutResetService,
}));

// The reset screen reads its copy through the locale provider, which persists through
// `expo-sqlite/kv-store`: the native module behind it has no implementation in this process.
mock.module("expo-sqlite/kv-store", () => ({ default: fakeKvStore.module }));

const { LocaleProvider } = await import("@/context/locale-context");
const { LOCALE_STORAGE_KEY } = await import("@/i18n/locale-store");
const { SessionProvider, useSession } =
  await import("@/context/session-context");
const { AppButton } = await import("@/components");
const { AuthField } = await import("@/features/auth/auth-field");
const { ResetPasswordScreen } =
  await import("@/features/auth/reset-password-screen");

type SessionContextValue = ReturnType<typeof useSession>;

/** Renders the reset screen for a signed-in person, and reports who they are. */
function renderSignedInReset() {
  const targets: string[] = [];
  const seen: SessionContextValue[] = [];
  function Probe() {
    seen.push(useSession());
    return null;
  }

  const harness = createHookHarness();
  // This file reads the screen's fields by their English labels, so it asks for the language
  // those labels belong to instead of relying on the app's default (S3).
  fakeKvStore.entries.set(LOCALE_STORAGE_KEY, "en");
  harness.render(
    <LocaleProvider>
      <SessionProvider service={layoutService}>
        <Probe />
        <ResetPasswordScreen
          params={{ token: "the-token" }}
          navigate={(href) => targets.push(href)}
        />
      </SessionProvider>
    </LocaleProvider>,
  );

  return {
    harness,
    targets,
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
  await harness.flush();
  const control = harness
    .components()
    .find(
      (component) =>
        component.type === AppButton && component.props.title === title,
    );
  expect(control).toBeDefined();
  await (control!.props.onPress as () => Promise<void>)();
  await harness.flush();
}

describe("a completed reset and the branch its Continue action needs (S6)", () => {
  it("opens the auth branch, which is the only one that mounts the form it names", async () => {
    script.reset = { status: "reset" };
    script.calls.reset = 0;

    const { harness, targets, user } = renderSignedInReset();
    await harness.flush();
    expect(user()).toEqual(USER);
    // Signed in, the gate is on the app branch and `/sign-in` is not mounted at all.
    expect(shellFor(user())).toEqual({ app: true, auth: false });

    fill(harness, "New password", "a-long-enough-password");
    await press(harness, "Set new password");

    expect(script.calls.reset).toBe(1);
    // The server revoked every session of the account, so this client stops presenting the
    // identity it can no longer prove...
    expect(user()).toBeNull();
    // ... and the gate resolves to the branch that declares `/sign-in`.
    expect(shellFor(user())).toEqual({ app: false, auth: true });

    // The action the outcome offers names that route, and only that route.
    await press(harness, "Continue");
    expect(targets).toEqual(["/sign-in"]);
  });

  it("leaves the app branch up when the reset did not complete", async () => {
    script.reset = {
      status: "failed",
      message:
        "This reset link is no longer valid: it may have expired or already have been used. Request a new one.",
    };
    script.calls.reset = 0;

    const { harness, targets, user } = renderSignedInReset();
    await harness.flush();

    fill(harness, "New password", "a-long-enough-password");
    await press(harness, "Set new password");

    expect(script.calls.reset).toBe(1);
    // Nothing was revoked, so nothing about the identity changed and no report was made.
    expect(user()).toEqual(USER);
    expect(targets).toEqual([]);
  });
});
