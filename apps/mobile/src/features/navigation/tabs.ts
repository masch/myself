import { canSeeScreen, type ScreenName } from "@myself/shared";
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
 * tab: this catalogue is the subset the tab bar renders, and it stays five entries — the
 * platform's limit, not a style choice. `/meditation` and `/reflections` are still rows of
 * the matrix and still routes; they are simply not tabs, because T4 merged them into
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
    name: "barter",
    label: "Góndola",
    icon: { sf: "cart.fill", md: "shopping_cart" },
  },
  {
    // One tab, two views (T4): meditation and reflections share this tab, because Android's
    // native tab bar holds five and the gondola took the fifth. The icon pair stays the one
    // meditation had — a practice tab is recognisable by the practice it opens on.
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
    name: "settings",
    label: "Settings",
    icon: { sf: "gearshape.fill", md: "settings" },
  },
] as const satisfies readonly TabSpec[];

/**
 * The tabs a session holding `role` may see, in catalogue order.
 *
 * An empty answer is a state the caller has to handle: Expo Router cannot register a
 * navigator with zero tabs, so rendering the tab bar anyway dereferences a route that
 * does not exist.
 */
export function visibleTabs(role: string | null | undefined): TabSpec[] {
  return TABS.filter((tab) => canSeeScreen(role, tab.name));
}
