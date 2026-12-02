import { canSeeScreen } from "@myself/shared";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useSession } from "@/context/session-context";
import { typography } from "@/theme";
import { NoTabAccessNotice } from "./no-tab-access-notice";
import { TABS, visibleTabs } from "./tabs";

/**
 * The tab bar, built from the access catalogue instead of being written out per platform.
 *
 * Both layouts (`_layout.tsx` and `_layout.web.tsx`) render this, so a tab is declared in
 * one place. Which roles may see it is not decided here: it is the tab's row in
 * `SCREEN_ACCESS`, so the renderer only asks and applies the answer. Visibility is expressed
 * as `hidden` rather than by dropping the trigger: the trigger set must stay static, and a
 * hidden tab is one nobody can reach, including through a link.
 *
 * The role is known on the first render — the root gate mounts this tree only for a
 * resolved session — so the navigator is not built for one role and then rebuilt for
 * another. A later revalidation can still change the role, and that only flips `hidden`:
 * the library keys its tab view on the visible route keys, so the navigator is remounted
 * (and its state reset) only when the role change alters which tabs are visible, which is
 * the right trade — a session whose permissions changed is a different session. Until a
 * tab is restricted to a subset of roles, both roles see the same five tabs and no remount
 * happens.
 */
export function AppTabs() {
  const { user } = useSession();
  const role = user?.role ?? null;

  // Expo Router cannot register a navigator with no tabs, so a session whose role no tab
  // allows gets an explanation instead of a crash.
  if (visibleTabs(role).length === 0) {
    return <NoTabAccessNotice />;
  }

  return (
    <NativeTabs labelStyle={{ fontSize: typography.caption1.fontSize }}>
      {TABS.map((tab) => (
        <NativeTabs.Trigger
          key={tab.name}
          name={tab.name}
          hidden={!canSeeScreen(role, tab.name)}
        >
          <NativeTabs.Trigger.Icon {...tab.icon} />
          <NativeTabs.Trigger.Label>{tab.label}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
