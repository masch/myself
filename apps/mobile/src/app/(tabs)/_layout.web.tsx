import "./tabs-web.css";
import { AppTabs } from "@/features/navigation/app-tabs";

/**
 * The tab group's navigator on web, with the style sheet the browser needs.
 *
 * Like its native sibling it used to replace itself with `SimulationTabNotice` in a
 * simulation tab, which is why barter could not be a tab. Both the notice and the ungated
 * mode are gone (T5), so the navigator renders for every client and the gondola is reached
 * inside the tab bar; a second browser tab is answered by the database gate.
 */
export default function TabLayout() {
  return <AppTabs />;
}
