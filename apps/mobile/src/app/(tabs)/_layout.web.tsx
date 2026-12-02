import "./tabs-web.css";
import { AppTabs } from "@/features/navigation/app-tabs";

/**
 * The tab group's navigator on web, with the style sheet the browser needs.
 *
 * Like its native sibling it used to replace itself with `SimulationTabNotice` in a
 * simulation tab, which is why barter could not be a tab. The explanation belongs to the
 * screens that need SQLite since T3 (`RequiresLocalDatabase`), so the navigator renders for
 * every client and the gondola is reachable inside a simulation tab.
 */
export default function TabLayout() {
  return <AppTabs />;
}
