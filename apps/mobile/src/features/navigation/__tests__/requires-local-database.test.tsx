import { afterEach, describe, expect, it, mock } from "bun:test";
import React from "react";
import { createHookHarness } from "@/context/__tests__/hook-harness";

/**
 * The simulation guard above the screens that need SQLite (S4, T3).
 *
 * A simulation tab renders the app shell without the database providers, so a screen that
 * calls `useSQLiteContext()` throws before it can render anything of its own. The guard
 * therefore has to sit **above** those hooks, and the only placement that does is a parent
 * that decides whether the screen is rendered at all: a wrapper placed inside the screen
 * would run after the hooks that already threw.
 *
 * These cases pin exactly that: in a simulation tab the screen component is never rendered —
 * its hooks never run — and the explanation is rendered in its place. A case that only
 * asserted "the notice is visible" would pass for a wrapper placed inside the screen too,
 * which is the defect this file exists to rule out.
 *
 * The flag is mocked rather than driven through `sessionStorage` because the harness has no
 * window: the real `isBarterSimulationTab` answers `false` on every platform but web, which
 * is also what the other test files in the run see here, so the mock keeps the suite's
 * behaviour identical everywhere outside this file.
 */
let simulationTab = false;

mock.module("@/features/barter/simulation-tab", () => ({
  SIMULATION_TAB_STORAGE_KEY: "p2p_barter_simulation_tab",
  isBarterSimulationTab: () => simulationTab,
}));

const { RequiresLocalDatabase } = await import("../requires-local-database");

/** How many times the screen behind the guard was rendered. */
let screenRenders = 0;

/** Stands in for a tab screen: the harness renders it only if the guard lets it through. */
function SqliteScreen() {
  screenRenders += 1;
  return null;
}

function render(guard: React.ReactNode) {
  const harness = createHookHarness();
  harness.render(<>{guard}</>);
  return harness;
}

/** The notice is the guard's answer; its test id is how this file names it. */
function noticeShown(harness: ReturnType<typeof createHookHarness>): boolean {
  return harness
    .components()
    .some((component) => component.props.testID === "simulation-tab-notice");
}

afterEach(() => {
  simulationTab = false;
  screenRenders = 0;
});

describe("RequiresLocalDatabase", () => {
  it("renders the screen in a normal tab", () => {
    const harness = render(
      <RequiresLocalDatabase>
        <SqliteScreen />
      </RequiresLocalDatabase>,
    );

    expect(screenRenders).toBe(1);
    expect(noticeShown(harness)).toBe(false);
  });

  it("never renders the screen in a simulation tab", () => {
    simulationTab = true;

    const harness = render(
      <RequiresLocalDatabase>
        <SqliteScreen />
      </RequiresLocalDatabase>,
    );

    // The whole point: not one hook of the screen ran, because the screen never rendered.
    expect(screenRenders).toBe(0);
    expect(noticeShown(harness)).toBe(true);
  });
});
