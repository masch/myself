import { canSeeScreen, type ScreenName } from "@myself/shared";
import { TABS_NEEDING_LOCAL_DB } from "@/infrastructure/persistence/local-db-mode";
import type {
  MaterialIcon,
  SFSymbolIcon,
} from "expo-router/unstable-native-tabs";

/**
 * The tab bar's presentation: which tabs exist, what they are called, what they look like.
 *
 * Visibility is deliberately **not** decided here. Who may see a tab is a row in
 * `SCREEN_ACCESS` (`@myself/shared`), and `name` is typed as a key of that matrix, so a tab
 * whose route has no row does not compile and this file has no way to answer the question
 * for itself. Restricting a tab is a change to its row in the matrix, never to this file.
 *
 * Since the matrix covers every authenticated screen, a `ScreenName` is not necessarily a
 * tab: this catalogue is the subset the tab bar renders. For a long time that subset was
 * five entries because Expo documents an Android maximum of five tabs in the bar, and the
 * two practice screens were merged into one to respect it. The trade inbox is the sixth
 * entry, and it is the one that charges that limit: a `producer` sees three tabs (Feria,
 * Trueques, Perfil) and the ordinary role four, but `admin` sees all six. That is a known
 * accepted risk of this catalogue, not something the platform changed; merging two entries
 * the way `practice` did is what would remove it. `/meditation` and `/reflections` are still
 * rows of the matrix and still routes; they are simply not tabs, because T4 merged them into
 * `practice` rather than dropping a destination.
 *
 * The one thing this file still owns is the catalogue the matrix cannot know: the order of
 * the tabs and the icons the two platforms use.
 */

/** The icon props a tab hands to `NativeTabs.Trigger.Icon`, narrowed to the two platforms we ship. */
export type TabIcon = Pick<SFSymbolIcon, "sf"> & Pick<MaterialIcon, "md">;

export interface TabSpec {
  /** The route file inside `src/app/(tabs)`, and therefore a key of `SCREEN_ACCESS`. */
  name: ScreenName;
  label: string;
  icon: TabIcon;
}

export const TABS = [
  {
    name: "index",
    label: "Home",
    icon: { sf: "house.fill", md: "home" },
  },
  {
    // The trading surface (S2). Its row is the first restricted one in the matrix, so this
    // entry is visible to a producer and an admin and hidden from an ordinary session.
    // The label names the fair, not the shelf: what the producer browses inside is still the
    // gondola of products.
    name: "barter",
    label: "Feria",
    icon: { sf: "cart.fill", md: "shopping_cart" },
  },
  {
    // The trade inbox, as a tab. It used to be a row inside the gondola's own header, which
    // made a queue look like a button: the producer had to open the fair to find out whether
    // it owed an answer. Its row in the matrix did not change with the move — only its place.
    name: "barter-inbox",
    label: "Trueques",
    icon: { sf: "arrow.left.arrow.right", md: "swap_horiz" },
  },
  {
    // One tab, two views (T4): meditation and reflections share this tab, which is what kept
    // the bar at five while the gondola held the fifth slot. The merge still stands and is
    // worth keeping: the trade inbox took the sixth slot, not a second practice view. The
    // icon pair stays the one meditation had — a practice tab is recognisable by the
    // practice it opens on.
    name: "practice",
    label: "Práctica",
    icon: { sf: "sparkles", md: "self_improvement" },
  },
  {
    name: "readings",
    label: "Lecturas",
    icon: { sf: "book.closed.fill", md: "menu_book" },
  },
  {
    // Named for what the producer finds there — its own account and the way out of the
    // session — rather than for the settings it also holds.
    name: "settings",
    label: "Perfil",
    icon: { sf: "person.crop.circle.fill", md: "person" },
  },
] as const satisfies readonly TabSpec[];

/**
 * The tabs a session holding `role` may see, in catalogue order.
 *
 * An empty answer is a state the caller has to handle: Expo Router cannot register a
 * navigator with zero tabs, so rendering the tab bar anyway dereferences a route that
 * does not exist.
 */
export function visibleTabs(
  role: string | null | undefined,
  options: { withoutLocalDb?: boolean } = {},
): TabSpec[] {
  return TABS.filter(
    (tab) =>
      canSeeScreen(role, tab.name) &&
      !(options.withoutLocalDb && TABS_NEEDING_LOCAL_DB.has(tab.name)),
  );
}
