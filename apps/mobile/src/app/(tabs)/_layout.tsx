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
 */
export default function TabLayout() {
  return <AppTabs />;
}
