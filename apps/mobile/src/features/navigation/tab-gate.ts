import { SCREEN_ACCESS } from "@myself/shared";
import { decideScreenAccess } from "./screen-access";

/**
 * Whether the tab navigator may render at all for the route the session is on (S1, T3).
 *
 * `NativeTabs` refuses to display a *focused* tab whose trigger is `hidden`:
 * `NativeBottomTabsNavigator` filters the routes by that option and, when the focused one is
 * not among what is left, throws in development (`node_modules/expo-router/build/native-tabs/
 * NativeBottomTabsNavigator.js:105`) and silently focuses the first visible tab in production.
 * That throw happens during render, so nothing mounted afterwards — including the screen
 * guard's redirect, which is an effect — can correct it first.
 *
 * Barter is the first restricted row, which is what makes the state reachable: a `user` who
 * types `/barter` or follows a deep link focuses a tab their role may not see. The gate is
 * therefore the guard's own decision, asked one step earlier: while the answer is a refusal,
 * the navigator is not rendered, the guard replaces the route, and the next render asks again
 * and gets a `stay`. Same rule, one implementation (`decideScreenAccess`), two places it is
 * applied — never a second interpretation of the matrix.
 *
 * A refusal is the only state this blocks. `unreachable` — a role no row allows — is the tab
 * bar's own answer (`NoTabAccessNotice`), and a role the catalogue does not know must still
 * reach it, so that state renders.
 *
 * The barter simulation tab does not come through here: it mounts no session and no guard, so
 * it renders with the role it simulates (see `app-tabs.tsx`).
 */
export function canRenderTabBar(
  segments: readonly string[],
  role: string | null | undefined,
): boolean {
  return decideScreenAccess(SCREEN_ACCESS, segments, role).kind !== "redirect";
}
