import { isRole, parseRoles, type Role } from "./roles";

/**
 * One permission module: two matrices, one resolution rule, one place to change.
 *
 * `CAPABILITIES` answers what a role may **do**; `TAB_ACCESS` answers what a role may
 * **see**. Both are written as an explicit matrix where every row decides every catalogue
 * role, because a permission answered by omission is a permission nobody decided.
 *
 * Nothing outside this module may answer either question. The navigation layer names a
 * tab and renders it; it cannot declare who may see that tab, and it cannot name a tab
 * that has no row here (the row keys are the app's route names, and mapping them to a
 * typed name is what makes a missing row a compile error).
 *
 * This is policy, never enforcement on the client: the API answer decides. The app reads
 * the same matrices so it does not offer an action the server would refuse, or a screen
 * the person cannot use.
 */

/** A matrix that answers one question per role. Every row must decide every role. */
export type RoleMatrix = Readonly<Record<string, Record<Role, boolean>>>;

/**
 * The resolution rule both matrices use, so they cannot drift apart.
 *
 * Every role the stored value carries is judged on its own: an unknown role adds nothing
 * and does not erase a known one, so `"editor,admin"` holds what an admin holds. A
 * missing, empty or unknown value holds nothing. A key with no row fails closed, which
 * covers a value read from data rather than from the typed surface.
 */
export function allows(
  matrix: RoleMatrix,
  role: string | null | undefined,
  key: string,
): boolean {
  const row = matrix[key];
  if (!row) {
    return false;
  }
  return parseRoles(role).some((held) => isRole(held) && row[held] === true);
}

/**
 * What each role is allowed to do.
 *
 * Roles are how permission was assigned; capabilities are what the code asks for, so a
 * route says "this needs `curateContent`" and never names a role.
 *
 * The shape is an explicit matrix, and the `satisfies` is the load-bearing part: every
 * capability must list **every** catalogue role, spelled out, so adding a role to
 * `ROLES` (or renaming one) breaks compilation here until someone decides whether that
 * role holds the capability.
 */
export const CAPABILITIES = {
  /** Writing curated content: creating, editing and deleting readings and authors (S6). */
  curateContent: { user: false, admin: true },
} as const satisfies RoleMatrix;

export type Capability = keyof typeof CAPABILITIES;

/** Whether a stored `role` value holds `capability`. */
export function can(
  role: string | null | undefined,
  capability: Capability,
): boolean {
  return allows(CAPABILITIES, role, capability);
}

/**
 * Which roles may see each tab, keyed by the route file's name.
 *
 * The keys are the file names inside `apps/mobile/src/app/(tabs)`, because that is the
 * only name a route has: `TabSpec.name` is typed as {@link TabName}, so a tab whose route
 * has no row here does not compile, and a row with no route file fails the mobile test
 * that compares this matrix against the directory.
 *
 * A row is mandatory even when it allows everybody: `{ user: true, admin: true }` is a
 * decision, and the difference between "everyone may see this" and "nobody decided" is
 * exactly what this shape exists to keep visible.
 *
 * The cost is that this package now knows five route names of the app. That is the price
 * of the requirement that visibility cannot be declared anywhere else.
 */
export const TAB_ACCESS = {
  index: { user: true, admin: true },
  meditation: { user: true, admin: true },
  readings: { user: true, admin: true },
  reflections: { user: true, admin: true },
  settings: { user: true, admin: true },
} as const satisfies RoleMatrix;

export type TabName = keyof typeof TAB_ACCESS;

/** Whether a stored `role` value may see `tab`. */
export function canSeeTab(
  role: string | null | undefined,
  tab: TabName,
): boolean {
  return allows(TAB_ACCESS, role, tab);
}
