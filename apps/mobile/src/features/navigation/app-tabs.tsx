import { canSeeScreen, PRODUCER_ROLE } from "@myself/shared";
import { useSegments } from "expo-router";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useSession } from "@/context/session-context";
import { isBarterSimulationTab } from "@/features/barter/simulation-tab";
import { typography } from "@/theme";
import { NoTabAccessNotice } from "./no-tab-access-notice";
import { canRenderTabBar } from "./tab-gate";
import { TABS, visibleTabs } from "./tabs";

/**
 * The tab bar, built from the access catalogue instead of being written out per platform.
 *
 * Both layouts (`_layout.tsx` and `_layout.web.tsx`) render this, so a tab is declared in
 * one place. Which roles may see it is not decided here: it is the tab's row in
 * `SCREEN_ACCESS`, so the renderer only asks and applies the answer. Visibility is expressed
 * as `hidden` rather than by dropping the trigger: the trigger set must stay static, a hidden
 * tab cannot be selected from the bar, and a URL that names one is refused by the screen
 * guard rather than by the tab bar.
 *
 * The role is known on the first render — the root gate mounts this tree only for a
 * resolved session — so the navigator is not built for one role and then rebuilt for
 * another. A later revalidation can still change the role, and that only flips `hidden`:
 * the library keys its tab view on the visible route keys, so the navigator is remounted
 * (and its state reset) only when the role change alters which tabs are visible, which is
 * the right trade — a session whose permissions changed is a different session. Barter is
 * the first row that makes this observable: a session that gains or loses `producer` gains
 * or loses a tab, and the navigator resets with it.
 */
export function AppTabs() {
  // A barter simulation tab renders the app shell without the SQLite providers and without
  // a session, so there is no role to ask the matrix with. It still renders a tab bar, and
  // since T3 it has to: barter is a tab, so the gondola is only reachable through the tab
  // bar of that very tab. The role it answers with is the one it is simulating.
  //
  // The layouts used to replace the whole navigator here instead, which is exactly why
  // barter could not live in the group: a navigator that is not rendered cannot show a tab.
  // The screens that need a database explain that themselves now
  // (`RequiresLocalDatabase`), so the tab bar is free to render everywhere.
  if (isBarterSimulationTab()) {
    return <TabBar role={PRODUCER_ROLE} />;
  }

  return <SessionTabs />;
}

/**
 * The tab bar of the signed-in session.
 *
 * A separate component, not an early return in {@link AppTabs}: `useSession` throws outside
 * its provider, and the simulation tab renders this tree without one. Choosing the
 * component before rendering it is what keeps the hook out of that branch.
 *
 * The navigator is withheld while the guard is refusing the current route, because a focused
 * tab whose trigger is `hidden` is a state `NativeTabs` cannot render: it throws in
 * development and quietly focuses the first visible tab in production, and it does so during
 * render, before the guard's redirect (an effect) can land. Barter is the first restricted
 * row, which is what makes that reachable — a `user` on `/barter` by deep link or typed URL.
 * `canRenderTabBar` asks the guard's own decision, so this is one rule applied twice rather
 * than a second interpretation of the matrix; the redirect itself still belongs to the guard.
 *
 * Withholding the navigator for a tick is not a state the person can act on: the guard
 * replaces the refused route in the same tick, and the next render asks again and gets a
 * `stay`. A role no screen allows is not withheld — that is `unreachable`, and the notice
 * below is its answer.
 */
function SessionTabs() {
  const { user } = useSession();
  const segments = useSegments();
  const role = user?.role ?? null;

  if (!canRenderTabBar(segments, role)) {
    return null;
  }

  return <TabBar role={role} />;
}

/**
 * The navigator itself: one trigger per catalogue entry, and nothing to decide.
 *
 * Expo Router cannot register a navigator with no tabs, so a role no tab allows gets an
 * explanation instead of a crash.
 */
function TabBar({ role }: { role: string | null }) {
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
