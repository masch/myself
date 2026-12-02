import { ADMIN_ROLE, parseRoles, USER_ROLE, type Role } from "@myself/shared";
import type {
  MaterialIcon,
  SFSymbolIcon,
} from "expo-router/unstable-native-tabs";

/**
 * The tab bar's access catalogue.
 *
 * Every tab declares who may see it, per tab, and nothing is inherited: an omitted list
 * would make a new tab public by accident, which is the one failure this file exists to
 * prevent. Adding a role to `ROLES` therefore grants it no tab — the catalogue tests fail
 * until someone decides which tabs that role may see.
 *
 * `hidden` on a `NativeTabs.Trigger` decides what the tab bar shows and what can be
 * reached at all, so this catalogue is navigation, not authorization: the API stays the
 * authority for every read and write behind these screens.
 */

/** The icon props a tab hands to `NativeTabs.Trigger.Icon`, narrowed to the two platforms we ship. */
export type TabIcon = Pick<SFSymbolIcon, "sf"> & Pick<MaterialIcon, "md">;

export interface TabSpec {
  /** The route file inside `src/app/(tabs)`, without its extension. */
  name: string;
  label: string;
  icon: TabIcon;
  /** The roles that may see this tab. Never empty and never omitted. */
  visibleTo: readonly Role[];
}

export const TABS = [
  {
    name: "index",
    label: "Home",
    icon: { sf: "house.fill", md: "home" },
    visibleTo: [USER_ROLE, ADMIN_ROLE],
  },
  {
    name: "meditation",
    label: "Meditación",
    icon: { sf: "sparkles", md: "self_improvement" },
    visibleTo: [USER_ROLE, ADMIN_ROLE],
  },
  {
    name: "readings",
    label: "Lecturas",
    icon: { sf: "book.closed.fill", md: "menu_book" },
    visibleTo: [USER_ROLE, ADMIN_ROLE],
  },
  {
    name: "reflections",
    label: "Reflexiones",
    icon: { sf: "text.bubble.fill", md: "psychology" },
    visibleTo: [USER_ROLE, ADMIN_ROLE],
  },
  {
    name: "settings",
    label: "Settings",
    icon: { sf: "gearshape.fill", md: "settings" },
    visibleTo: [USER_ROLE, ADMIN_ROLE],
  },
] as const satisfies readonly TabSpec[];

/**
 * The tabs a session holding `role` may see, in catalogue order.
 *
 * An empty answer is a state the caller has to handle: Expo Router cannot register a
 * navigator with zero tabs, so rendering the tab bar anyway dereferences a route that
 * does not exist. That is why this is a list and not just a predicate.
 */
export function visibleTabs(role: string | null | undefined): TabSpec[] {
  return TABS.filter((tab) => canSeeTab(role, tab.visibleTo));
}

/**
 * Whether a session holding `role` may see a tab allowing `visibleTo`.
 *
 * Membership, not equality: the intersection has to be non-empty, so a value carrying
 * several roles is visible to a tab that allows any one of them. A missing, empty or
 * unknown role holds nothing and sees no gated tab.
 */
export function canSeeTab(
  role: string | null | undefined,
  visibleTo: readonly Role[],
): boolean {
  const held = parseRoles(role);
  return visibleTo.some((allowed) => held.includes(allowed));
}
