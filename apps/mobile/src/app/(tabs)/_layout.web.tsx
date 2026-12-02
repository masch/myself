import "./tabs-web.css";
import { SimulationTabNotice } from "@/features/barter/components/simulation-tab-notice";
import { isBarterSimulationTab } from "@/features/barter/simulation-tab";
import { AppTabs } from "@/features/navigation/app-tabs";

export default function TabLayout() {
  // A simulation tab has no local database by design, so every screen that needs
  // one explains the situation instead of throwing out of the SQLite context.
  if (isBarterSimulationTab()) {
    return <SimulationTabNotice />;
  }

  return <AppTabs />;
}
