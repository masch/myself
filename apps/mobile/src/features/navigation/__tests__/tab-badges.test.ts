import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { SCREEN_ACCESS, type ScreenName } from "@myself/shared";
import {
  getTabBadge,
  resetTabBadges,
  setTabBadge,
  subscribeToTabBadges,
  useTabBadge,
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
});
