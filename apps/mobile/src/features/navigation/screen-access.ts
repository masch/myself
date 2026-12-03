import { allows, LINK_ROUTES, type RoleMatrix } from "@myself/shared";

/**
 * The one guard of the authenticated tree (S1, D3, T1).
 *
 * Access used to be asked in one place, the tab bar, so every screen that is not a tab — the
 * modals, the showcase, barter — was reachable by whoever the session gate let in. Asking
 * per screen instead would be twenty places that can silently disagree, which is the defect
 * this line of work exists to remove; so one decision is taken here, from the current route,
 * the session's role and the matrix.
 *
 * The matrix is a **parameter**, not an import. Today every row allows everybody, so the
 * denial path would otherwise be unreachable code, and an unreachable guard is an untested
 * guard. Passing it also keeps this module pure: it names no route of its own, holds no
 * navigation state, and is decided entirely by what it is handed.
 */

/** What the guard decides for the route the session is on. */
export type ScreenAccessDecision =
  /** The route is a row the role may see; the session stays. */
  | { readonly kind: "stay"; readonly screen: string }
  /** The route is refused; the session is sent to `screen`, which it may see. */
  | { readonly kind: "redirect"; readonly screen: string }
  /**
   * The route is refused and no row of the matrix allows the role, so there is nowhere to
   * send it. Redirecting anyway would loop, and a session with no visible screen is a state
   * the tab bar already names (`NoTabAccessNotice`), so the guard leaves navigation alone.
   */
  | { readonly kind: "unreachable" };

/** The screen a URL with no segments answers: the tab group's index route. */
const ROOT_SCREEN = "index";

/**
 * A route group — `(tabs)` — is a directory that does not appear in the URL, so it is not
 * part of a route's name either.
 */
const GROUP_SEGMENT = /^\(.+\)$/;

/** A dynamic route segment: `[id]` is the name the route file has, `7` is what it receives. */
const DYNAMIC_SEGMENT = /^\[.+\]$/;

function named(segments: readonly string[]): string[] {
  return segments.filter((segment) => !GROUP_SEGMENT.test(segment));
}

/**
 * The screen name a route file answers: `(tabs)/readings.tsx` → `readings`,
 * `barter-trade/[id].tsx` → `barter-trade/[id]`.
 *
 * Shared with the test that walks `src/app`, so the file names and the route segments are
 * read by the same rule: a name the walk produces is a name the guard can resolve.
 */
export function screenNameFromFile(relativePath: string): string {
  return named(relativePath.replace(/\.tsx$/, "").split("/")).join("/");
}

/**
 * The screen name the current route segments answer: `[]` and `["(tabs)"]` are the home tab,
 * `["(tabs)", "readings"]` is `readings`.
 *
 * A dynamic value is kept as it arrives (`["barter-trade", "7"]` gives `barter-trade/7`);
 * resolving it to the `barter-trade/[id]` row is the matrix's job, because only the matrix
 * knows which rows are dynamic.
 */
export function screenNameFromSegments(segments: readonly string[]): string {
  const namedSegments = named(segments);
  return namedSegments.length === 0 ? ROOT_SCREEN : namedSegments.join("/");
}

/**
 * The route href for a screen, so the guard navigates through names instead of paths.
 *
 * A group segment is never part of a URL, so the name is the path — with the one exception
 * of the root, where `index` is served at `/`.
 */
export function screenHref(screen: string): string {
  return screen === ROOT_SCREEN ? "/" : `/${screen}`;
}

/**
 * Whether `row` is the route `candidate` names.
 *
 * One rule for both questions the guard asks — the matrix's rows and the list of routes a
 * link opens — because they are written the same way: a row says `barter-trade/[id]` or
 * `reading/[id]` where the address carries a value, so a comparison by exact name would be
 * true for the file and false for the route the person is on.
 */
function matchesRow(row: string, candidate: string): boolean {
  const rowParts = row.split("/");
  const parts = candidate.split("/");
  if (rowParts.length !== parts.length) {
    return false;
  }
  return rowParts.every(
    (part, index) => DYNAMIC_SEGMENT.test(part) || part === parts[index],
  );
}

/** Whether `candidate` is one of `rows`, with a placeholder standing for a value. */
function listedRoute(rows: readonly string[], candidate: string): boolean {
  return rows.some((row) => matchesRow(row, candidate));
}

/**
 * The row `segments` is the route of, or `null` when the matrix holds none.
 *
 * An exact name wins; otherwise a dynamic row of the same depth is matched, since the router
 * hands `["barter-trade", "7"]` where the row says `barter-trade/[id]`. A path the matrix does
 * not know is `null` on purpose: it fails closed and the caller redirects.
 */
function screenFor(matrix: RoleMatrix, candidate: string): string | null {
  if (Object.hasOwn(matrix, candidate)) {
    return candidate;
  }

  for (const row of Object.keys(matrix)) {
    if (matchesRow(row, candidate)) {
      return row;
    }
  }

  return null;
}

/**
 * A screen the session may be sent to: the first row of the matrix it may see, in the order
 * the matrix declares its rows.
 *
 * Declaration order is what makes this sensible — the tab group is declared first, so a
 * refusal lands on the home tab rather than on a modal. A dynamic row is skipped: a screen
 * that needs a parameter cannot be entered without one.
 */
function fallbackScreen(
  matrix: RoleMatrix,
  role: string | null | undefined,
): string | null {
  for (const row of Object.keys(matrix)) {
    // The *last* segment decides: `barter-trade/[id]` is dynamic even though the row is
    // not a bare `[id]`, and a screen that needs a parameter cannot be entered without one.
    if (DYNAMIC_SEGMENT.test(row.split("/").at(-1) ?? "")) {
      continue;
    }
    if (allows(matrix, role, row)) {
      return row;
    }
  }
  return null;
}

/**
 * Whether the session may stay on `segments`, and where to go when it may not.
 *
 * The redirect target is always asked of the same matrix, which is what keeps the guard from
 * looping: a target it would refuse is not a target it returns (`screen-access.test.ts` walks
 * every denial twice to prove it). The one thing it does not ask about is the routes outside
 * the session gate: those are reachable with a session by design, and exempting them is why
 * a signed-in person can still follow a reset or verification link.
 */
export function decideScreenAccess(
  matrix: RoleMatrix,
  segments: readonly string[],
  role: string | null | undefined,
): ScreenAccessDecision {
  const candidate = screenNameFromSegments(segments);

  // The routes a link opens are none of this guard's business: they are reachable *with*
  // a session on purpose, because the person following the link in their email is usually
  // already signed in, and a shared reading is public content that has to open for both.
  // They sit outside the protected groups, and the guard is mounted by session mode rather
  // than by route, so it does see them; asking the matrix would find no row and send them
  // home — a reset form that never appears, an address that never verifies, a shared
  // reading bounced for a signed-in friend. `sign-in` and `sign-up` are deliberately not in
  // this set: a session that reaches them is sent home, which is what a signed-in person
  // wants.
  //
  // Matched by shape, not by name: a reading's address carries its id
  // (`reading/b000…`) where the row says `reading/[id]`, and the exact-name comparison this
  // used to do answered "not a link route" for every reading anyone actually shared.
  if (listedRoute(LINK_ROUTES, candidate)) {
    return { kind: "stay", screen: candidate };
  }

  const screen = screenFor(matrix, candidate);
  if (screen !== null && allows(matrix, role, screen)) {
    return { kind: "stay", screen };
  }

  const target = fallbackScreen(matrix, role);
  return target === null
    ? { kind: "unreachable" }
    : { kind: "redirect", screen: target };
}
