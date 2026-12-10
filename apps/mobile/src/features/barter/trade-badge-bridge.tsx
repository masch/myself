import { useEffect } from "react";
import { canSeeScreen, type ScreenName } from "@myself/shared";
import { useSession } from "@/context/session-context";
import { setTabBadge } from "@/features/navigation/tab-badges";
import { countPendingTrades } from "./barter-selectors";
import { useBarter } from "./use-barter";

/** The tab this badge counts for; the trigger itself is declared in the navigation layer. */
const TRADE_INBOX_TAB: ScreenName = "barter-inbox";

/**
 * Puts the unresolved trades of the active producer on the Trueques tab.
 *
 * The dependency runs barter → navigation: this feature publishes a count through the tab
 * bar's registry (`setTabBadge`), and the bar never imports this file. That is what keeps a
 * tab badge from turning the navigation layer into a consumer of the trade store — the bar
 * counts what it is handed, whoever hands it.
 *
 * The role gate comes first, before any trade hook runs. A session that may not see
 * `barter-inbox` (an ordinary `user`) must not make the tab bar read or subscribe to the
 * trade store: the store half of the bridge is a child that the gate simply does not render,
 * so `useBarter` — the one subscription the count needs — never runs. (The store module is
 * still in the bundle the layout imports; what the gate keeps out is every read of its
 * state.) It asks the same matrix the tab bar asks (`canSeeScreen`), so the badge and the
 * trigger can never disagree about who sees the tab.
 *
 * Mounted in the two composition roots (`(tabs)/_layout.tsx` and `_layout.web.tsx`), the only
 * files that may know both halves.
 */
export function TradeBadgeBridge() {
  const { user } = useSession();

  if (!canSeeScreen(user?.role ?? null, TRADE_INBOX_TAB)) {
    return null;
  }

  return <TradeBadgePublisher />;
}

/**
 * The counted half of the bridge: reading and sweeping the store is mounted only for a
 * session the gate above admitted.
 */
function TradeBadgePublisher() {
  const { matches, activeProducerId, checkExpiredMatches } = useBarter();

  // The same lazy sweep the gondola and the inbox mount with: a proposal whose TTL passed is
  // not pending any more, and the badge would otherwise count it until someone opened the
  // inbox and looked.
  useEffect(() => {
    checkExpiredMatches();
  }, [checkExpiredMatches]);

  // Leaving is not "zero pending": it is nobody counting, so the badge must not outlive the
  // session that published it (a role change unmounts this half by itself).
  useEffect(
    () => () => {
      setTabBadge(TRADE_INBOX_TAB, 0);
    },
    [],
  );

  const count = countPendingTrades({ matches, activeProducerId });

  // Published from an effect, never during render: the tab bar is a second subscriber, and
  // notifying it mid-render is a state update in another component's render.
  useEffect(() => {
    setTabBadge(TRADE_INBOX_TAB, count);
  }, [count]);

  return null;
}
