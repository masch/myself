import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "bun:test";
import {
  ADMIN_ROLE,
  PRODUCER_ROLE,
  ROLES,
  SCREEN_ACCESS,
  USER_ROLE,
} from "@myself/shared";
import { TABS, visibleTabs } from "../tabs";

/**
 * The tab bar and the permission matrix have to agree, and only the matrix decides.
 *
 * This file owns presentation, `SCREEN_ACCESS` owns visibility — for every screen, of which
 * the tab bar renders six. The two practice screens share one tab because Android's native
 * bar is documented as holding at most five, and the trade inbox is the entry that charges
 * that limit: no role but `admin` ever sees six of them. The assertions here are the seam
 * between the two: a tab without a
 * row, or a row without a route file, each break something at runtime, and neither is caught
 * by the type alone. That the matrix covers the rest of the route tree is asserted where the
 * tree is (`src/app/__tests__/route-tree.test.ts`).
 */
describe("tab catalogue", () => {
  it("keeps one entry per tab name", () => {
    const names: string[] = TABS.map((tab) => tab.name);
    expect(names).toEqual([...new Set(names)]);
  });

  it("names a row the permission matrix holds", () => {
    // A tab with no row cannot compile; this states the same fact where it can be read.
    for (const tab of TABS) {
      expect(`${tab.name}:${Object.hasOwn(SCREEN_ACCESS, tab.name)}`).toBe(
        `${tab.name}:true`,
      );
    }
  });

  it("matches the routes that exist in the tabs group", () => {
    const groupDir = join(import.meta.dir, "../../../app/(tabs)");
    const routes = readdirSync(groupDir)
      .filter((entry) => entry.endsWith(".tsx") && !entry.startsWith("_"))
      .map((entry) => entry.replace(/\.tsx$/, ""))
      .sort();

    // Six routes: the five long-standing tabs and the trade inbox, which moved out of the
    // gondola's header and into the bar. The count is asserted because the bar's budget is
    // the reason two practice screens share one tab, and because `admin` now spends it to
    // the end — a seventh entry is a decision, not an accident.
    expect(routes).toHaveLength(6);

    const names: string[] = TABS.map((tab) => tab.name).sort();
    expect(names).toEqual(routes);
  });

  it("names the fair, its trades and the profile in the producer's bar", () => {
    // The producer's whole bar, and the request that named it: Feria (the gondola it
    // browses), Trueques (the inbox it owed answers on) and Perfil (the only surface that
    // ends a session). The ordinary role keeps the four content tabs it always had.
    const label = (name: string) =>
      TABS.find((tab) => tab.name === name)?.label;

    expect(["barter", "barter-inbox", "settings"].map(label)).toEqual([
      "Feria",
      "Trueques",
      "Perfil",
    ]);
  });

  it("merges the two practice screens into one tab", () => {
    // The merge is the catalogue's business only: `/meditation` and `/reflections` stay
    // reachable as routes (they are rows of the matrix and deep links seven browser specs
    // open), but neither is a tab any more.
    const names: string[] = TABS.map((tab) => tab.name);

    expect(names).toContain("practice");
    expect(names).not.toContain("meditation");
    expect(names).not.toContain("reflections");
    expect(TABS.find((tab) => tab.name === "practice")?.label).toBe("Práctica");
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
      const expected = TABS.filter((tab) => SCREEN_ACCESS[tab.name][role]).map(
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

  it("hides the trading tabs from the ordinary role, and all but three from the producer", () => {
    // Barter is the first restricted row, and the request pins both sides of it: the ordinary
    // role gets every tab but the two the producer trades through, the producer gets the
    // fair, its trades and the profile — the only surface where a session can be ended — and
    // the admin gets the whole catalogue, six entries wide.
    // This is the statement the matrix makes, applied by the catalogue, in catalogue order.
    const names = (role: string | null) =>
      visibleTabs(role).map((tab) => tab.name);
    const catalogue = TABS.map((tab) => tab.name);

    expect(names(USER_ROLE)).toEqual(
      catalogue.filter((name) => name !== "barter" && name !== "barter-inbox"),
    );
    expect(names(ADMIN_ROLE)).toEqual(catalogue);
    expect(names(PRODUCER_ROLE)).toEqual([
      "barter",
      "barter-inbox",
      "settings",
    ]);
  });
});
