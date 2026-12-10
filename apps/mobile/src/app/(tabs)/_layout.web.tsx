import "./tabs-web.css";
import { TradeBadgeBridge } from "@/features/barter/trade-badge-bridge";
import { AppTabs } from "@/features/navigation/app-tabs";

/**
 * The tab group's navigator on web, with the style sheet the browser needs.
 *
 * Like its native sibling it used to replace itself with `SimulationTabNotice` in a
 * simulation tab, which is why barter could not be a tab. Both the notice and the ungated
 * mode are gone (T5), so the navigator renders for every client and the gondola is reached
 * inside the tab bar; a second browser tab is answered by the database gate.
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
