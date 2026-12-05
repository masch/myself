/**
 * The closed set of roles this app assigns (S5).
 *
 * Assignment happens in the seed and nowhere else: the admin plugin's `/admin/set-role`
 * endpoint is disabled, so no HTTP request can grant a role. The catalogue is therefore
 * the whole vocabulary, and keeping it closed is what turns a typo into a compile error
 * or a failing test instead of a request that silently answers 403.
 *
 * `user.role` is a single nullable text column. Multiple roles would be a
 * comma-separated list, which this app does not use; the seed tests pin that no stored
 * value carries a list, because `"admin, user"` parses into a role nobody holds and
 * fails closed without saying why.
 *
 * A database CHECK was considered and deliberately not added: in a seed-only model
 * anyone able to violate it can also satisfy it, so it would guard typos, not an
 * attacker, at the price of rebuilding the identity table and its four foreign keys.
 */
export const ROLES = ["user", "admin", "producer"] as const;

export type Role = (typeof ROLES)[number];

/** The ordinary, unprivileged role. */
export const USER_ROLE: Role = "user";

/**
 * What Better Auth writes for an ordinary sign-up.
 *
 * Deliberately a second name for {@link USER_ROLE} rather than the same constant: an
 * authorization list means "a user", while this one means "what a sign-up writes".
 * Sharing one name would make a change to the sign-up default silently widen or narrow
 * every gate that mentions the ordinary role.
 */
export const DEFAULT_ROLE: Role = USER_ROLE;

/** The only role the app treats as admin (S5). */
export const ADMIN_ROLE: Role = "admin";

/**
 * The role that owns the trading surface (S3).
 *
 * Deliberately its own role rather than a second admin: a producer answers barter, and
 * `curateContent` stays admin-only (D4), so the three roles are not a hierarchy. Its only
 * writer is the seed, like every other role.
 */
export const PRODUCER_ROLE: Role = "producer";

export function isRole(value: unknown): value is Role {
  if (typeof value !== "string") {
    return false;
  }
  // No cast: comparing each member against a narrowed string keeps the predicate
  // sound by construction. Widening the tuple to a string array to reach `includes`
  // would work too, but it hides the fact that the predicate is only sound while
  // every member is a string.
  return ROLES.some((role) => role === value);
}

/**
 * Splits the comma-separated `role` convention Better Auth stores (S5).
 *
 * `user.role` is nullable and, when it carries several roles, they are comma separated.
 * Every entry is trimmed, so `"admin, user"` (with the space the library itself produces
 * from an array) is the same as `"admin,user"`. An empty, blank or missing value has no
 * roles at all, which is what makes NULL non-admin.
 *
 * The comparison is case-sensitive on purpose: `"Admin"` is not a role this app knows,
 * and guessing otherwise would widen the gate.
 */
export function parseRoles(role: string | null | undefined): string[] {
  if (typeof role !== "string") {
    return [];
  }
  return role
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

/**
 * Whether a stored `role` value holds `required` (S5).
 *
 * Membership, not equality: a session with `"user,admin"` is an admin, and a NULL, empty
 * or whitespace-only role holds nothing.
 */
export function hasRole(
  role: string | null | undefined,
  required: string,
): boolean {
  return parseRoles(role).includes(required);
}
