import { AppTabs } from "@/features/navigation/app-tabs";

/**
 * The tab group's navigator.
 *
 * It used to branch on `isBarterSimulationTab()` and render `SimulationTabNotice` in place
 * of the navigator, because a simulation tab has no local database and every one of the
 * five tabs needed one. That replacement is why barter had to live outside this group: a
 * navigator nobody renders has no tab to reach the gondola through.
 *
 * Since T3 the explanation belongs to the screens that need the database
 * (`RequiresLocalDatabase`), so this layout has nothing to decide and renders the tab bar
 * for every client, simulation tab included.
 */
export default function TabLayout() {
  return <AppTabs />;
}
