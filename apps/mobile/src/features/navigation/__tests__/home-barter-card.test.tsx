import { afterEach, describe, expect, it, mock } from "bun:test";
import React from "react";
import { ADMIN_ROLE, PRODUCER_ROLE, USER_ROLE } from "@myself/shared";
import { createHookHarness } from "@/context/__tests__/hook-harness";

/**
 * The gondola card on the home screen (S2, T3).
 *
 * Barter became a tab restricted to `admin` and `producer`, so the home screen's
 * "Abrir Góndola de Trueque" card is a link to a screen the guard refuses the ordinary role: a
 * `user` session pressed it and was bounced straight back to `/`. The card therefore asks the
 * same question the guard asks — `canSeeScreen(role, "barter")` — instead of assuming the
 * destination exists for everyone. The producer answers yes to that question and never gets
 * to ask it from this screen, because Home is not one of its rows.
 *
 * The card is asserted through the button it renders, because that button exists only
 * inside it: a case that asserted "the home screen still renders" would pass either way.
 *
 * Two seams, both one level below the screen. `@/hooks/use-tasks` is replaced because it
 * opens the local database, and `@/features/navigation/home-navigation` because the
 * preload's `expo-router` mock is fixed for the whole run and carries neither `router` nor
 * `useFocusEffect` (the same seam `features/readings/readings-navigation` provides).
 */

mock.module("@/features/navigation/home-navigation", () => ({
  router: { push: () => {}, back: () => {}, replace: () => {} },
  // expo-router runs the callback as an effect keyed on its identity.
  useFocusEffect: (effect: () => void | (() => void)) => {
    React.useEffect(effect, [effect]);
  },
}));

/** The session the screen sees; each test sets the role before rendering. */
const session: { role: string } = { role: USER_ROLE };

mock.module("@/hooks/use-tasks", () => ({
  useTasks: () => ({
    user: { id: "user-1", name: "My self", role: session.role },
    tasks: [],
    isLoading: false,
    refreshTasks: async () => {},
    toggleTask: async () => {},
    deleteTask: async () => {},
  }),
}));

const { default: HomeRoute } = await import("@/app/(tabs)/index");
const { AppButton } = await import("@/components");

const CARD_ACTION = "Abrir Góndola de Trueque";

/** Whether the home screen rendered the card's action for the session's role. */
function showsGondolaCard(role: string): boolean {
  session.role = role;
  const harness = createHookHarness();
  harness.render(<HomeRoute />);

  return harness
    .components()
    .some(
      (component) =>
        component.type === AppButton && component.props.title === CARD_ACTION,
    );
}

afterEach(() => {
  session.role = USER_ROLE;
});

describe("the gondola card on the home screen", () => {
  it("is hidden from a role the guard would bounce back from barter", () => {
    expect(showsGondolaCard(USER_ROLE)).toBe(false);
  });

  it("is shown to both roles that may open the gondola", () => {
    // The same matrix answer as the tab bar's and the guard's: barter's row, nothing else.
    // The producer reaches the gondola as its only tab, so this card is not how it gets
    // there — the row is still the one answer, and this screen is not one of its rows.
    expect(showsGondolaCard(ADMIN_ROLE)).toBe(true);
    expect(showsGondolaCard(PRODUCER_ROLE)).toBe(true);
  });
});
