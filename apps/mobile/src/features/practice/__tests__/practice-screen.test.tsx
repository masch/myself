import { beforeEach, describe, expect, it, mock } from "bun:test";
import React from "react";
import { createHookHarness } from "@/context/__tests__/hook-harness";

/**
 * One tab, two views (T4).
 *
 * The tab bar holds five native tabs on Android, so `Meditación` and `Reflexiones` share a
 * tab behind a segmented control, and only the chosen view mounts: both views take a
 * database, a wake lock and a URL-state hook, so mounting the one nobody selected would run
 * all three against a screen that is not on show.
 *
 * That "only one" is the rule this file pins, and counting renders is the only way to see
 * it: a case that asserted "the reflections view is visible" would pass while the meditation
 * view was mounted underneath, which is the defect worth ruling out.
 *
 * Not asserted here, because this harness re-runs the component function each pass instead
 * of reconciling: that a visited view stays mounted (the meditation session surviving a
 * switch) and that the pushed screens offer no switcher. Both are pinned in
 * `e2e/practice-tab.spec.ts`, where the app actually runs.
 *
 * Not asserted here: that switching leaves the address alone. That is structural — this
 * module imports no router at all — and a test would have to read the source to see it, so
 * it is stated in the screen's own comment instead of pretended here.
 */
let meditationRenders = 0;
let reflectionsRenders = 0;

mock.module("../meditation-view", () => ({
  MeditationView: () => {
    meditationRenders += 1;
    return null;
  },
}));

mock.module("../reflections-view", () => ({
  ReflectionsView: () => {
    reflectionsRenders += 1;
    return null;
  },
}));

/** What the screen asked the control to render, and how it answers a change. */
let control: {
  values: readonly { value: string; label: string }[];
  selectedValue: string;
  onValueChange: (value: string) => void;
} | null = null;

const realComponents = await import("@/components");

mock.module("@/components", () => ({
  ...realComponents,
  SegmentedControl: (props: NonNullable<typeof control>) => {
    control = props;
    return null;
  },
}));

const { PracticeScreen } = await import("../practice-screen");

beforeEach(() => {
  meditationRenders = 0;
  reflectionsRenders = 0;
  control = null;
});

describe("PracticeScreen", () => {
  it("opens on meditation — the tab's default view", () => {
    createHookHarness().render(<PracticeScreen />);

    expect(`${meditationRenders}/${reflectionsRenders}`).toBe("1/0");
    expect(control?.selectedValue).toBe("meditation");
  });

  it("opens on the view the URL names, when a route asks for one", () => {
    // `/reflections` and `/meditation` stay live as pushed screens; the tab is `/practice`.
    createHookHarness().render(<PracticeScreen initialView="reflections" />);

    expect(`${meditationRenders}/${reflectionsRenders}`).toBe("0/1");
    expect(control?.selectedValue).toBe("reflections");
  });

  it("offers exactly the two views, in the order people read them", () => {
    createHookHarness().render(<PracticeScreen />);

    expect(control?.values.map((item) => item.label)).toEqual([
      "Meditación",
      "Reflexiones",
    ]);
    expect(control?.values.map((item) => item.value)).toEqual([
      "meditation",
      "reflections",
    ]);
  });

  it("keeps a visited view in the tree when the person switches away", () => {
    // The rule this file exists for, and the one a silent revert can break while every other
    // case still passes: the view nobody is looking at is still rendered, so its state (the
    // running session) is never thrown away.
    const harness = createHookHarness();
    harness.render(<PracticeScreen />);

    control?.onValueChange("reflections");
    meditationRenders = 0;
    reflectionsRenders = 0;
    harness.render(<PracticeScreen />);

    expect(`${meditationRenders}/${reflectionsRenders}`).toBe("1/1");
  });

  it("does not mount the second view until it is asked for", () => {
    // Lazy on purpose: a mounted view runs a database read, a wake lock and a URL-state
    // hook, and nobody asked for that view yet.
    const harness = createHookHarness();
    harness.render(<PracticeScreen />);

    expect(`${meditationRenders}/${reflectionsRenders}`).toBe("1/0");
  });
});
