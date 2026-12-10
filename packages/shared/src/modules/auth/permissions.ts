import { isRole, parseRoles, type Role } from "./roles";

/**
 * One permission module: two matrices, one resolution rule, one place to change.
 *
 * `CAPABILITIES` answers what a role may **do**; `SCREEN_ACCESS` answers what a role may
 * **see**, for every screen of the authenticated tree and not only for the tabs. Both are
 * written as an explicit matrix where every row decides every catalogue role, because a
 * permission answered by omission is a permission nobody decided.
 *
 * Nothing outside this module may answer either question. The navigation layer names a
 * screen and renders it; it cannot declare who may see that screen, and it cannot name a
 * screen that has no row here (the row keys are the app's route names, and mapping them to
 * a typed name is what makes a missing row a compile error).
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
  curateContent: { user: false, admin: true, producer: false },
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
 * Which roles may see each screen, keyed by the route file's path inside
 * `apps/mobile/src/app` — without the `.tsx` extension and without a group segment, using
 * `/` for nesting.
 *
 * The row set is the whole authenticated tree, not the tabs: a screen outside the tab
 * group is reached as easily as a tab (from the home screen, a deep link or a push), and a
 * matrix that only answers for the tab bar leaves every other screen to whoever renders it.
 * The rows are declared in the order the tab bar renders the tabs, which is also the order
 * the guard picks a redirect target from: the first row a role may see.
 * Group segments do not appear in a URL (`(tabs)`) and therefore not in a name either, so
 * the tab rows are plain file names and `TabSpec.name` is typed as {@link ScreenName}: a tab
 * whose route has no row here does not compile, and a row with no route file fails the mobile
 * test that walks `src/app` and compares the two directions.
 *
 * A row is mandatory even when it allows everybody: `{ user: true, admin: true,
 * producer: true }` is a decision, and the difference between "everyone may see this" and
 * "nobody decided" is exactly what this shape exists to keep visible. A third role costs
 * one decision per row rather than one default, which is the price of never guessing.
 *
 * The cost is that this package knows the route names of the app. That is the price of the
 * requirement that visibility cannot be declared anywhere else.
 */
export const SCREEN_ACCESS = {
  // The tab group, in the order the tab bar renders it.
  // The producer trades: its rows are the gondola and settings, and a refusal on any other tab
  // falls back to the gondola (declaration order) rather than to `/`.
  index: { user: true, admin: true, producer: false },
  // The trading surface, and the first restricted row of this matrix: the producer owns it
  // and the admin may look, while the ordinary role is not a party to either side. `producer`
  // is not a second admin — `curateContent` stays admin-only and every other tab denies the
  // producer, so the two roles are not a hierarchy.
  barter: { user: false, admin: true, producer: true },
  // The trade inbox, a tab of its own since the producer's bar was asked to name its queue
  // instead of hiding it behind a row inside the gondola. The order above puts it right
  // after the fair because that is where the bar renders it: the producer reads Feria,
  // Trueques, Perfil, and a refusal on any of them still falls back to the fair. Its
  // permission did not change with the move — the two roles that trade still see it, and
  // the ordinary role still does not.
  "barter-inbox": { user: false, admin: true, producer: true },
  // One tab, two views (T4). A native tab bar holds five tabs on Android, so the two
  // practice screens share one tab and a segmented control picks between them. Every role
  // but the producer practices: its rows are the gondola's and settings, and this tab is not
  // one of them.
  practice: { user: true, admin: true, producer: false },
  readings: { user: true, admin: true, producer: false },
  // Settings is the producer's one tab beside the gondola, and not for its preferences: it is
  // the only surface that ends a session, and a producer with no way out would be a role the
  // app traps. The showcase follows it, for the same reason the gondola's screens do.
  settings: { user: true, admin: true, producer: true },
  // Screens pushed on top of the tab bar.
  // The gondola denies the ordinary role, so the screens the gondola opens deny it too: a
  // row per screen that contradicted the row above it would be a permission decided twice.
  "barter-trade/[id]": { user: false, admin: true, producer: true },
  "dev-showcase": { user: true, admin: true, producer: true },
  // The two views of the practice tab, kept as their own rows because their URLs still
  // exist: `/meditation` and `/reflections` are deep links, and each one opens the shared
  // practice screen with its view preselected. They are pushed screens now, not tabs.
  meditation: { user: true, admin: true, producer: false },
  reflections: { user: true, admin: true, producer: false },
  modal: { user: true, admin: true, producer: false },
  "reading-modal": { user: true, admin: true, producer: false },
} as const satisfies RoleMatrix;

export type ScreenName = keyof typeof SCREEN_ACCESS;

/** Whether a stored `role` value may see `screen`. */
export function canSeeScreen(
  role: string | null | undefined,
  screen: ScreenName,
): boolean {
  return allows(SCREEN_ACCESS, role, screen);
}

/**
 * The routes registered **outside** the session gate, by the route file's name.
 *
 * They are not screens this matrix decides, because the session that would ask has no
 * session yet: `sign-in` and `sign-up` are how one is obtained, `forgot-password`,
 * `reset-password` and `verify-email` are landings for a link mailed to someone who cannot
 * sign in, and `reading/[id]` is public content a link opens — registering those inside the
 * gate locks out the person following them.
 *
 * The list is explicit rather than an omission, so the structural test can assert that the
 * route tree is exactly {@link SCREEN_ACCESS} plus this list: a new screen cannot fall into
 * the anonymous gap unnoticed, and a route can never be both (the mobile test pins that).
 */
/**
 * The routes a link opens, with or without a session (D2, T7).
 *
 * A person who follows a reset or verification link is usually already signed in on that
 * device; a person who follows a shared reading link may be either, and a reading is curated
 * public content, so its address has to work for both. The guard is mounted by session mode
 * rather than by route, which is why it has to know them: asking the matrix would find no
 * row and bounce a reset form that never appears, an address that never verifies, or a
 * reading a signed-in friend just shared.
 *
 * One entry carries a value in its address at run time (`reading/b000…`) where the route
 * file says `reading/[id]`, so the guard matches these rows by shape — the same placeholder
 * matching the matrix's dynamic rows get — and never by exact name.
 */
export const LINK_ROUTES = [
  "reading/[id]",
  "reset-password",
  "verify-email",
] as const;

/** The routes that belong to a visitor with no session; a signed-in one is sent home. */
export const SESSION_FREE_ROUTES = [
  "forgot-password",
  "sign-in",
  "sign-up",
] as const;

export const ANONYMOUS_ROUTES = [
  ...SESSION_FREE_ROUTES,
  ...LINK_ROUTES,
] as const;
