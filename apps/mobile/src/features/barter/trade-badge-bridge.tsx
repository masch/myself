import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { canSeeScreen, type ScreenName } from "@myself/shared";
import { useSession } from "@/context/session-context";
import { setTabBadge } from "@/features/navigation/tab-badges";
import { countPendingTrades, nextPendingExpiryAt } from "./barter-selectors";
import { useBarter } from "./use-barter";

/** The tab this badge counts for; the trigger itself is declared in the navigation layer. */
const TRADE_INBOX_TAB: ScreenName = "barter-inbox";

/**
 * The longest delay `setTimeout` honours. A browser treats a larger one as `1`, so a
 * proposal a month away would otherwise sweep immediately and never come back.
 */
const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;

/**
 * How the publisher hears that the app came back to the foreground (CodeRabbit, PR review).
 *
 * Returns its own unsubscribe, the shape `SessionProvider` already takes for the same event
 * (`session-context.tsx`): React Native's `AppState` for the app, a direct call in a test.
 * A timer does not run while the app is suspended, so coming back is the other moment a
 * count can be stale — the phone may have outlived several proposals while it was away.
 */
export type ForegroundSubscription = (onForeground: () => void) => () => void;

const subscribeToAppForeground: ForegroundSubscription = (onForeground) => {
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "active") onForeground();
  });

  return () => subscription?.remove?.();
};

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
export function TradeBadgeBridge({
  subscribeToForeground = subscribeToAppForeground,
}: {
  /** Test seam: the foreground source, defaulting to React Native's `AppState`. */
  subscribeToForeground?: ForegroundSubscription;
} = {}) {
  const { user } = useSession();

  if (!canSeeScreen(user?.role ?? null, TRADE_INBOX_TAB)) {
    return null;
  }

  return <TradeBadgePublisher subscribeToForeground={subscribeToForeground} />;
}

/**
 * The counted half of the bridge: reading and sweeping the store is mounted only for a
 * session the gate above admitted.
 */
function TradeBadgePublisher({
  subscribeToForeground,
}: {
  subscribeToForeground: ForegroundSubscription;
}) {
  const { matches, activeProducerId, checkExpiredMatches } = useBarter();

  // The next moment the count can go down by itself: the expiry of a proposal it is
  // counting. `undefined` while nothing is counting down.
  const nextExpiryAt = nextPendingExpiryAt({ matches, activeProducerId });

  // How many sweeps the schedule below has fired. A timer that expired nothing has to be
  // able to arm itself again, and its own firing does not move `nextExpiryAt`, so the count
  // is the dependency that re-arms it.
  const [sweeps, setSweeps] = useState(0);

  // The same lazy sweep the gondola and the inbox mount with: a proposal whose TTL passed is
  // not pending any more, and the badge would otherwise count it until someone opened the
  // inbox and looked. It runs on mount and again after every scheduled sweep.
  useEffect(() => {
    checkExpiredMatches();
  }, [checkExpiredMatches, sweeps]);

  // The sweep used to run on mount only, so a proposal that lapsed while this publisher
  // stayed mounted (`(tabs)/_layout` never unmounts) kept being counted until a reload. One
  // timer, armed for the next expiry the badge can feel: when it fires, the sweep flips that
  // proposal out of `PENDING` and the store's own notification re-renders this component,
  // which computes a new `nextExpiryAt` and arms the next timer. The delay is clamped because
  // a stored state can carry an expiry further out than `setTimeout` can express.
  useEffect(() => {
    if (nextExpiryAt === undefined) {
      return;
    }

    const delay = Math.min(
      Math.max(nextExpiryAt - Date.now(), 0) + 1,
      MAX_TIMER_DELAY_MS,
    );
    const timer = setTimeout(() => setSweeps((fired) => fired + 1), delay);

    return () => clearTimeout(timer);
  }, [nextExpiryAt, sweeps]);

  // Timers do not run while the app is suspended, so a phone that comes back after a proposal
  // lapsed still holds a stale count until the next mount — the same lifecycle `AppState`
  // already answers for the session (`session-context.tsx`) and the meditation clock.
  useEffect(
    () =>
      subscribeToForeground(() => {
        checkExpiredMatches();
      }),
    [checkExpiredMatches, subscribeToForeground],
  );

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
