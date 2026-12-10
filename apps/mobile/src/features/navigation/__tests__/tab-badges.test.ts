import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { SCREEN_ACCESS, type ScreenName } from "@myself/shared";
import {
  getTabBadge,
  getTabBadges,
  resetTabBadges,
  setTabBadge,
  subscribeToTabBadges,
  useTabBadge,
  useTabBadges,
} from "../tab-badges";

/**
 * The badge registry the tab bar draws from (S2, T3).
 *
 * It knows a screen name and a number: which feature publishes a count is somebody else's
 * business, so these cases only ever ask about those two. `useTabBadge` is the render side and
 * is read here through a server render, because this repo ships no renderer that runs a
 * subscription; the notification itself is asserted on `subscribeToTabBadges`, the same
 * function `useSyncExternalStore` receives.
 */

beforeEach(resetTabBadges);
afterEach(resetTabBadges);

const TAB_NAMES = Object.keys(SCREEN_ACCESS) as ScreenName[];

/** What a trigger would render: the count `useTabBadge` hands it. */
function readThroughHook(name: ScreenName): string {
  function Probe() {
    return React.createElement("span", null, String(useTabBadge(name)));
  }

  return renderToString(React.createElement(Probe));
}

/** What the bar would render: every count it asked for, in the order it asked. */
function readBarThroughHook(names: readonly ScreenName[]): string {
  function BarProbe() {
    return React.createElement("span", null, useTabBadges(names).join(","));
  }

  return renderToString(React.createElement(BarProbe));
}

describe("tab badges", () => {
  it("starts at zero for every screen, including one nobody published", () => {
    for (const name of TAB_NAMES) {
      expect(`${name}:${getTabBadge(name)}`).toBe(`${name}:0`);
    }

    // A name the matrix does not hold is a count nobody published, not a crash.
    expect(getTabBadge("not-a-tab" as ScreenName)).toBe(0);
    expect(readThroughHook("barter-inbox")).toBe("<span>0</span>");
  });

  it("reads back a published count", () => {
    setTabBadge("barter-inbox", 2);

    expect(getTabBadge("barter-inbox")).toBe(2);
    expect(readThroughHook("barter-inbox")).toBe("<span>2</span>");

    // The publish is for one tab: the rest stay at zero.
    expect(getTabBadge("barter")).toBe(0);
    expect(readThroughHook("barter")).toBe("<span>0</span>");
  });

  it("notifies its subscribers when a count changes, and only then", () => {
    let notifications = 0;
    const unsubscribe = subscribeToTabBadges(() => {
      notifications += 1;
    });

    setTabBadge("barter-inbox", 1);
    expect(notifications).toBe(1);

    // The same count is the same badge: nobody redraws.
    setTabBadge("barter-inbox", 1);
    expect(notifications).toBe(1);

    setTabBadge("barter-inbox", 2);
    expect(notifications).toBe(2);

    // Zero removes the badge, which is a change like any other.
    setTabBadge("barter-inbox", 0);
    expect(notifications).toBe(3);
    expect(getTabBadge("barter-inbox")).toBe(0);

    unsubscribe();
    setTabBadge("barter-inbox", 5);
    expect(notifications).toBe(3);
  });

  it("publishes no badge for a count that is not a positive whole number", () => {
    // The platform's badge is a label, so these are not states it can draw.
    for (const count of [
      -1,
      0,
      0.5,
      2.7,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      setTabBadge("barter-inbox", count);
      expect(`${count}:${getTabBadge("barter-inbox")}`).toBe(`${count}:0`);
    }
  });

  it("forgets every badge on reset, which is a change too", () => {
    setTabBadge("barter-inbox", 3);
    setTabBadge("barter", 1);

    let notifications = 0;
    subscribeToTabBadges(() => {
      notifications += 1;
    });

    resetTabBadges();

    expect(getTabBadge("barter-inbox")).toBe(0);
    expect(getTabBadge("barter")).toBe(0);
    expect(notifications).toBe(1);

    // An already-empty registry has nothing to announce.
    resetTabBadges();
    expect(notifications).toBe(1);
  });

  it("hands the bar a snapshot whose identity changes with the data", () => {
    // `useSyncExternalStore` compares a snapshot by identity: two reads with no publish in
    // between must be the same object, or every render re-renders forever.
    const empty = getTabBadges();
    expect(getTabBadges()).toBe(empty);
    expect(Object.isFrozen(empty)).toBe(true);

    setTabBadge("barter-inbox", 2);

    // ...and a publish must replace it, because the bar derives its numbers from this value.
    // React Compiler memoises that derivation on its arguments, so a snapshot read out of a
    // mutable registry behind the hook (`names.map(getTabBadge)`, which is what this was)
    // froze on the first render and drew its first zeros forever — the Trueques badge that
    // never appeared on web or native, however many times the count was published.
    const published = getTabBadges();
    expect(published).not.toBe(empty);
    expect(published["barter-inbox"]).toBe(2);
    expect(Object.isFrozen(published)).toBe(true);

    // Zero is the absence of an entry, not a stored 0: the badge is a count, not a label.
    setTabBadge("barter-inbox", 0);
    expect(getTabBadges()).not.toBe(published);
    expect("barter-inbox" in getTabBadges()).toBe(false);
  });

  it("hands the bar every count at once, in the order it asked", () => {
    setTabBadge("barter", 1);
    setTabBadge("barter-inbox", 3);

    expect(readBarThroughHook(["practice", "barter-inbox", "barter"])).toBe(
      "<span>0,3,1</span>",
    );
  });
});
