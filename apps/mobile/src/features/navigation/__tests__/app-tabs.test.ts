import { describe, expect, it, mock } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import {
  ADMIN_ROLE,
  PRODUCER_ROLE,
  ROLES,
  SCREEN_ACCESS,
  USER_ROLE,
  type ScreenName,
} from "@myself/shared";
import { resetTabBadges, setTabBadge } from "../tab-badges";
import { canRenderTabBar } from "../tab-gate";

/**
 * The platform's badge element renders nothing on its own (`Badge` is `() => null`; the web
 * navigator reads its children out of the options it collects), so a server render needs a
 * marker to say "the badge was rendered" and what it carried.
 */
mock.module("expo-router/unstable-native-tabs", () => ({
  NativeTabs: {
    Trigger: {
      Badge: ({ children }: { children?: string }) =>
        React.createElement("span", { "data-tab-badge": "" }, children),
      Icon: () => null,
      Label: ({ children }: { children?: string }) =>
        React.createElement("span", null, children),
    },
  },
}));

const { tabBadgeElement } = await import("../tab-badge");
const { useTabBadge } = await import("../tab-badges");

/**
 * What one trigger renders: the count its own tab published (`useTabBadge`), handed to the
 * element builder `app-tabs` calls. A component here because the trigger cannot carry one:
 * the platform filters a badge that is not a direct child, so `app-tabs` reads the counts for
 * the whole catalogue before it maps the triggers.
 */
function TabBadgeProbe({ name }: { name: ScreenName }) {
  return tabBadgeElement(useTabBadge(name));
}

/**
 * The gate in front of the tab navigator (S1, S2, T3).
 *
 * `NativeTabs` refuses to display a *focused* tab whose trigger is `hidden`:
 * `NativeBottomTabsNavigator` filters the routes by `hidden` and, when the focused one is not
 * among what is left, throws in development ("The focused tab in NativeTabsView cannot be
 * displayed", `node_modules/expo-router/build/native-tabs/NativeBottomTabsNavigator.js:105`)
 * and silently focuses the first visible tab in production. That throw happens during render,
 * so no effect — including the screen guard's redirect — can correct it first.
 *
 * Barter is the first restricted row, which makes that state reachable: a `user` who types
 * `/barter` or follows a deep link focuses a tab their role may not see. The navigator
 * therefore renders only when the guard's own decision is not a refusal, which is what these
 * cases pin. The decision itself is `decideScreenAccess`, so there is one rule, not two.
 */
describe("canRenderTabBar", () => {
  it("refuses to render a tab the session may not see, even when it is focused", () => {
    // The deep-link path: `(tabs)/barter` is the focused route and the role is refused, so
    // the navigator must not be given this state at all.
    expect(canRenderTabBar(["(tabs)", "barter"], USER_ROLE)).toBe(false);
  });

  it("renders when the role may see the focused tab", () => {
    expect(canRenderTabBar(["(tabs)", "barter"], ADMIN_ROLE)).toBe(true);
    // The producer's tabs are the gondola and settings, so both are states it may be handed.
    expect(canRenderTabBar(["(tabs)", "barter"], PRODUCER_ROLE)).toBe(true);
    expect(canRenderTabBar(["(tabs)", "settings"], PRODUCER_ROLE)).toBe(true);
  });

  it("refuses the producer a tab that is not its own", () => {
    // The other direction of the same row: a producer that lands on `/` or follows another
    // tab's URL focuses a hidden tab, which is the state the navigator must not receive.
    for (const tab of ["index", "practice", "readings"]) {
      expect(`${tab}:${canRenderTabBar(["(tabs)", tab], PRODUCER_ROLE)}`).toBe(
        `${tab}:false`,
      );
    }
  });

  it("never refuses a screen the matrix allows", () => {
    // The gate may only remove a state the guard is already refusing; blocking anything else
    // would leave an allowed screen without a tab bar.
    for (const role of ROLES) {
      for (const screen of Object.keys(SCREEN_ACCESS)) {
        const allowed =
          SCREEN_ACCESS[screen as keyof typeof SCREEN_ACCESS][role];
        if (!allowed) {
          continue;
        }
        const segments = screen === "index" ? ["(tabs)"] : ["(tabs)", screen];
        expect(`${role}/${screen}:${canRenderTabBar(segments, role)}`).toBe(
          `${role}/${screen}:true`,
        );
      }
    }
  });

  it("still renders for a session the guard cannot redirect anywhere", () => {
    // No visible screen is the notice's state, not a redirect: the tab bar renders
    // `NoTabAccessNotice` and an unknown role still gets the explanation instead of a blank
    // frame.
    expect(canRenderTabBar([], null)).toBe(true);
    expect(canRenderTabBar([], "superuser")).toBe(true);
  });
});

/**
 * The badge a trigger draws, and nothing at zero (S2, T3).
 *
 * It reads the navigation layer's own registry, so a tab with no count and a tab whose count is
 * zero are the same answer: no badge element at all. An empty badge would still be a dot the
 * platform draws.
 */
describe("TabBadgeProbe", () => {
  it("draws the published count of its own tab and nothing at zero", () => {
    resetTabBadges();

    expect(
      renderToString(
        React.createElement(TabBadgeProbe, { name: "barter-inbox" }),
      ),
    ).toBe("");

    setTabBadge("barter-inbox", 2);
    const badge = renderToString(
      React.createElement(TabBadgeProbe, { name: "barter-inbox" }),
    );

    expect(badge).toContain('data-tab-badge=""');
    expect(badge).toContain(">2<");

    // A count belongs to the tab that published it, never to every trigger.
    expect(
      renderToString(React.createElement(TabBadgeProbe, { name: "practice" })),
    ).toBe("");

    resetTabBadges();
  });
});
