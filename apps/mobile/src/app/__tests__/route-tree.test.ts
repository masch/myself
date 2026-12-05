import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "bun:test";
import { ANONYMOUS_ROUTES, SCREEN_ACCESS } from "@myself/shared";
import { screenNameFromFile } from "@/features/navigation/screen-access";

/**
 * Every route in the app is either a screen the matrix decides or an explicit anonymous one
 * (S1, D2, T1).
 *
 * The matrix is only a gate if it covers the whole tree: a screen file that nobody gave a row
 * is a screen every session reaches, and a row with no file is a decision about nothing. Both
 * directions are asserted, so neither a new screen nor a deleted one can slip through — which
 * is the failure mode the tab-only matrix had, since only the five tab routes were covered.
 *
 * The two exclusions are structural, not policy: `_layout` files declare navigators instead of
 * rendering a route, `+html` is the web document, and `__tests__` holds tests rather than
 * routes. Everything else under `src/app` must be named below.
 */

const APP_DIR = join(import.meta.dir, "..");

/** Route files under `src/app`, relative to it, with `/` separators. */
function routeFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);

    if (statSync(path).isDirectory()) {
      return entry === "__tests__" ? [] : routeFiles(path);
    }
    if (entry.startsWith("_") || entry.startsWith("+")) {
      return [];
    }
    return entry.endsWith(".tsx")
      ? [relative(APP_DIR, path).split(sep).join("/")]
      : [];
  });
}

/** Every route's name: the file name, without the extension or a group segment. */
function routeNames(): string[] {
  return routeFiles(APP_DIR).map(screenNameFromFile).sort();
}

/** Every screen the app declares, whether the matrix decides it or it is anonymous. */
function declaredRoutes(): string[] {
  return [...Object.keys(SCREEN_ACCESS), ...ANONYMOUS_ROUTES].sort();
}

describe("route tree", () => {
  it("declares exactly the routes that exist", () => {
    // Both directions in one comparison; the two tests below name which one broke.
    expect(routeNames()).toEqual(declaredRoutes());
  });

  it("fails a route with no row", () => {
    for (const route of routeNames()) {
      const declared =
        Object.hasOwn(SCREEN_ACCESS, route) ||
        (ANONYMOUS_ROUTES as readonly string[]).includes(route);
      expect(`${route}:${declared}`).toBe(`${route}:true`);
    }
  });

  it("fails a row with no route", () => {
    const routes = routeNames();
    for (const screen of Object.keys(SCREEN_ACCESS)) {
      expect(`${screen}:${routes.includes(screen)}`).toBe(`${screen}:true`);
    }
    for (const route of ANONYMOUS_ROUTES) {
      expect(`${route}:${routes.includes(route)}`).toBe(`${route}:true`);
    }
  });

  it("keeps the two lists apart", () => {
    // A route in both lists would be a row the session gate never consults, so the anonymous
    // gap has to be exactly the routes the gate does not mount.
    for (const route of ANONYMOUS_ROUTES) {
      expect(`${route}:${Object.hasOwn(SCREEN_ACCESS, route)}`).toBe(
        `${route}:false`,
      );
    }
  });
});
