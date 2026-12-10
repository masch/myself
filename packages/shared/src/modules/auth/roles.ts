/**
 * The closed set of roles this app assigns (S5).
 *
 * Assignment happens in exactly two places, both server-side: the seed (`admin` and
 * `producer` identities with a deployment-provided password) and the sign-up default this
 * file names below, which Better Auth's admin plugin writes as `defaultRole`. The
 * plugin's `/admin/set-role` endpoint is disabled and the sign-up body refuses a `role`
 * field, so no HTTP request can choose a role. The catalogue is therefore the whole
 * vocabulary, and keeping it closed is what turns a typo into a compile error or a
 * failing test instead of a request that silently answers 403.
 *
 * `user.role` is a single nullable text column carrying a comma-separated convention
 * (`parseRoles` below), so `"user,producer"` is one value holding two roles. This app's
 * own single-role writers — the seed and the sign-up default — never carry a list;
 * the seed tests pin that, because `"admin, user"` parses into a role nobody holds and
 * fails closed without saying why.
 *
 * A database CHECK was considered and deliberately not added: anyone able to violate it
 * can also satisfy it, so it would guard typos, not an attacker, at the price of
 * rebuilding the identity table and its four foreign keys.
 */
export const ROLES = ["user", "admin", "producer"] as const;

export type Role = (typeof ROLES)[number];

/** The ordinary, unprivileged role. */
export const USER_ROLE: Role = "user";

/** The only role the app treats as admin (S5). */
export const ADMIN_ROLE: Role = "admin";

/**
 * The role that owns the trading surface (S3).
 *
 * Deliberately its own role rather than a second admin: a producer answers barter, and
 * `curateContent` stays admin-only (D4), so the three roles are not a hierarchy. Its
 * writers are the seed (a deployment-provided producer identity) and the sign-up default,
 * never an HTTP request body.
 */
export const PRODUCER_ROLE: Role = "producer";

/**
 * What Better Auth writes for an ordinary sign-up (S5).
 *
 * It is the producer role, not the ordinary one: an account that exists to trade is born
 * able to reach the barter surface. The value is passed to the admin plugin as
 * `defaultRole` in `apps/api/src/auth.ts`, which is what makes it the written default
 * instead of a constant nobody reads.
 *
 * Breadth worth naming: the plugin's `user.create.before` hook applies to **every**
 * user-creation path — the email sign-up form, a first Google sign-in (where the app
 * creates the row too) and the disabled `/admin/create-user` — not only to the form. That
 * is the intent, and the verifier pinned it by observing a first social sign-in store
 * `producer`.
 *
 * Deliberately a distinct name from {@link USER_ROLE}: an authorization list means "a
 * user", while this one means "what a sign-up writes". Sharing one name would make a
 * change to the sign-up default silently widen or narrow every gate that mentions the
 * ordinary role.
 *
 * What this default does **not** do is grant the rest of the app. `SCREEN_ACCESS` denies
 * `index`, `practice`, `readings`, `meditation`, `reflections`, `modal` and
 * `reading-modal` to the producer, so a new account lands on the gondola and has no home,
 * practice or readings tab. That is the consequence of choosing this default, recorded
 * here so it is a decision rather than a surprise; a person who needs both surfaces
 * carries `"user,producer"`, which `parseRoles` reads as two roles.
 */
export const DEFAULT_ROLE: Role = PRODUCER_ROLE;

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
