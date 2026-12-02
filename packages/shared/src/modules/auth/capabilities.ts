import { isRole, parseRoles, type Role } from "./roles";

/**
 * What each role is allowed to do.
 *
 * Roles are how permission was assigned; capabilities are what the code asks for. A route
 * says "this needs `curateContent`", and this table is the only place that knows which
 * roles hold it, so the API and the app cannot end up with two opinions about who may
 * write curated content.
 *
 * The shape is an explicit matrix, and the `satisfies` is the load-bearing part: every
 * capability must list **every** catalogue role, spelled out, so adding a role to
 * `ROLES` (or renaming one) breaks compilation here until someone decides whether that
 * role holds the capability. A list of roles
 * per capability would answer the same question today and would let a new role fall
 * silently outside every capability tomorrow.
 *
 * This is policy, never enforcement on the client: the API answer decides. The app reads
 * the same table so it does not offer an action the server would refuse.
 */
export const CAPABILITIES = {
  /** Writing curated content: creating, editing and deleting readings and authors (S6). */
  curateContent: { user: false, admin: true },
} as const satisfies Record<string, Record<Role, boolean>>;

export type Capability = keyof typeof CAPABILITIES;

/**
 * Whether a stored `role` value holds `capability`.
 *
 * Every role the value carries is judged on its own: an unknown role adds nothing and does
 * not erase a known one, so `"editor,admin"` holds what an admin holds. A missing, empty or
 * unknown value holds nothing, which is what keeps a NULL role fail-closed.
 */
export function can(
  role: string | null | undefined,
  capability: Capability,
): boolean {
  const table: Record<string, boolean> = CAPABILITIES[capability];
  return parseRoles(role).some((held) => isRole(held) && table[held] === true);
}
