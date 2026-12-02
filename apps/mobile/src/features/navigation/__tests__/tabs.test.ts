import { describe, expect, it } from "bun:test";
import { ADMIN_ROLE, ROLES, USER_ROLE } from "@myself/shared";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { canSeeTab, TABS, visibleTabs } from "../tabs";

/**
 * The tab bar's access lists.
 *
 * A tab says who may see it, per tab, with no default: an omitted list would make a new
 * tab public by accident, which is the one failure mode this catalogue exists to prevent.
 */
describe("tab catalogue", () => {
  it("declares an access list on every tab", () => {
    for (const tab of TABS) {
      expect(Array.isArray(tab.visibleTo)).toBe(true);
      expect(tab.visibleTo.length).toBeGreaterThan(0);
    }
  });

  it("only lists roles the catalogue knows", () => {
    for (const tab of TABS) {
      for (const role of tab.visibleTo) {
        expect(ROLES).toContain(role as never);
      }
    }
  });

  it("gives every role at least one tab", () => {
    // A role nobody can reach is a broken assignment, not a policy.
    for (const role of ROLES) {
      expect(TABS.some((tab) => tab.visibleTo.includes(role))).toBe(true);
    }
  });

  it("keeps one entry per tab name", () => {
    const names = TABS.map((tab) => tab.name);
    expect(names).toEqual([...new Set(names)]);
  });

  it("matches the routes that exist in the tabs group", () => {
    // The other direction of drift: a route file with no trigger is a screen nobody can
    // reach, and a trigger with no route file crashes the navigator.
    const groupDir = join(import.meta.dir, "../../../app/(tabs)");
    const routes = readdirSync(groupDir)
      .filter((entry) => entry.endsWith(".tsx") && !entry.startsWith("_"))
      .map((entry) => entry.replace(/\.tsx$/, ""))
      .sort();

    const tabNames: string[] = TABS.map((tab) => tab.name).sort();

    expect(tabNames).toEqual(routes);
  });
});

/**
 * The predicate that decides visibility (S5: membership, not equality).
 *
 * The cases name allowlists directly rather than reading them off the catalogue, so a tab
 * that later becomes admin-only is already covered here.
 */
describe("canSeeTab", () => {
  it("intersects the roles a session holds with the roles a tab allows", () => {
    expect(canSeeTab("user", [USER_ROLE])).toBe(true);
    expect(canSeeTab("admin", [ADMIN_ROLE])).toBe(true);
    expect(canSeeTab("admin", [USER_ROLE])).toBe(false);
    expect(canSeeTab("user", [USER_ROLE, ADMIN_ROLE])).toBe(true);
    expect(canSeeTab("user,admin", [ADMIN_ROLE])).toBe(true);
    expect(canSeeTab(" admin ", [ADMIN_ROLE])).toBe(true);
  });

  it("fails closed without a usable role", () => {
    for (const value of [null, undefined, "", "   ", "Admin", "superuser"]) {
      expect(canSeeTab(value, [USER_ROLE, ADMIN_ROLE])).toBe(false);
    }
  });

  it("treats an empty allowlist as nobody", () => {
    expect(canSeeTab("admin", [])).toBe(false);
  });

  it("keeps a role it knows when the value also carries one it does not", () => {
    for (const tab of TABS) {
      expect(canSeeTab("user,editor", tab.visibleTo)).toBe(
        tab.visibleTo.includes(USER_ROLE),
      );
    }
  });
});

/**
 * What the tab bar actually gets to render.
 *
 * Expo Router cannot register a navigator with zero tabs, so an empty answer here is a
 * state the layout has to handle itself rather than a tab bar that is merely empty.
 */
describe("visibleTabs", () => {
  it("lists every tab a known role may see, in catalogue order", () => {
    const all = TABS.map((tab) => tab.name);
    expect(visibleTabs(USER_ROLE).map((tab) => tab.name)).toEqual(all);
    expect(visibleTabs(ADMIN_ROLE).map((tab) => tab.name)).toEqual(all);
  });

  it("is empty when the session holds no role the catalogue knows", () => {
    for (const value of [null, undefined, "", "   ", "Admin", "superuser"]) {
      expect(visibleTabs(value)).toEqual([]);
    }
  });

  it("only returns tabs whose own list allows the role", () => {
    for (const tab of visibleTabs("admin")) {
      expect(tab.visibleTo.includes(ADMIN_ROLE)).toBe(true);
    }
  });
});
