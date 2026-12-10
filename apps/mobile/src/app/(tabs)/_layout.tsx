import { TradeBadgeBridge } from "@/features/barter/trade-badge-bridge";
import { AppTabs } from "@/features/navigation/app-tabs";

/**
 * The tab group's navigator.
 *
 * It used to branch on `isBarterSimulationTab()` and render `SimulationTabNotice` in place
 * of the navigator, because a simulation tab has no local database and every one of the
 * five tabs needed one. That replacement is why barter had to live outside this group: a
 * navigator nobody renders has no tab to reach the gondola through.
 *
 * Neither the replacement nor the mode behind it exists any more (T5): every route is
 * reached beneath `DatabaseGate` and behind a session, so this layout has nothing to decide
 * and renders the tab bar.
 *
 * The trade badge is mounted here because a composition root is the only place that may know
 * both halves: the tab bar owns the badge, the barter feature owns the count.
 */
export default function TabLayout() {
  return (
    <>
      <TradeBadgeBridge />
      <AppTabs />
    </>
  );
}
