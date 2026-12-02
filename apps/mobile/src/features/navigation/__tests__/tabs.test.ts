import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "bun:test";
import { ADMIN_ROLE, ROLES, TAB_ACCESS, USER_ROLE } from "@myself/shared";
import { TABS, visibleTabs } from "../tabs";

/**
 * The tab bar and the permission matrix have to agree, and only the matrix decides.
 *
 * This file owns presentation, `TAB_ACCESS` owns visibility. The assertions here are the
 * seam between them: a tab without a row, a row without a tab, or a row without a route
 * file each break something at runtime, and none of them is caught by the type alone.
 */
describe("tab catalogue", () => {
  it("keeps one entry per tab name", () => {
    const names: string[] = TABS.map((tab) => tab.name);
    expect(names).toEqual([...new Set(names)]);
  });

  it("names exactly the rows the permission matrix holds", () => {
    // Both directions: a tab with no row cannot compile, so this catches the other side
    // — a row added to `TAB_ACCESS` that no tab renders.
    const names: string[] = TABS.map((tab) => tab.name).sort();
    expect(names).toEqual(Object.keys(TAB_ACCESS).sort());
  });

  it("matches the routes that exist in the tabs group", () => {
    const groupDir = join(import.meta.dir, "../../../app/(tabs)");
    const routes = readdirSync(groupDir)
      .filter((entry) => entry.endsWith(".tsx") && !entry.startsWith("_"))
      .map((entry) => entry.replace(/\.tsx$/, ""))
      .sort();

    const names: string[] = TABS.map((tab) => tab.name).sort();
    expect(names).toEqual(routes);
  });
});

/**
 * What the tab bar actually gets to render, read through the matrix.
 *
 * The predicate itself is covered where it lives (`permissions.test.ts`); what matters
 * here is that the catalogue applies it and keeps its order.
 */
describe("visibleTabs", () => {
  it("lists every tab the matrix allows, in catalogue order", () => {
    for (const role of ROLES) {
      const expected = TABS.filter((tab) => TAB_ACCESS[tab.name][role]).map(
        (tab) => tab.name,
      );
      expect(`${role}:${visibleTabs(role).map((tab) => tab.name)}`).toBe(
        `${role}:${expected}`,
      );
    }
  });

  it("is empty when the session holds no role the matrix knows", () => {
    for (const role of [null, undefined, "", "   ", "Admin", "superuser"]) {
      expect(`${String(role)}:${visibleTabs(role).length}`).toBe(
        `${String(role)}:0`,
      );
    }
  });

  it("shows today's catalogue to both roles", () => {
    // Every row allows both roles right now; this is the statement a future restriction
    // has to come and change, in the matrix and nowhere else.
    const all = TABS.map((tab) => tab.name);
    expect(visibleTabs(USER_ROLE).map((tab) => tab.name)).toEqual(all);
    expect(visibleTabs(ADMIN_ROLE).map((tab) => tab.name)).toEqual(all);
  });
});
