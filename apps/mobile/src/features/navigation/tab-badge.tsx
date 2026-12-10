import { NativeTabs } from "expo-router/unstable-native-tabs";

/**
 * The badge element a trigger draws, or nothing at all at zero.
 *
 * A function rather than a component on purpose: `NativeTabs` only recognises a badge it
 * finds as a **direct** child of the trigger (`filterAllowedChildrenElements` matches the
 * element type, not an ancestor), so a `<TabBadge />` wrapper would be filtered out and the
 * count would never reach the platform. Zero returns `null` instead of an empty badge,
 * because an empty badge is a dot the platform still draws.
 */
export function tabBadgeElement(count: number) {
  return count > 0 ? (
    <NativeTabs.Trigger.Badge>{String(count)}</NativeTabs.Trigger.Badge>
  ) : null;
}
