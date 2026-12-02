import type { ReactNode } from "react";
import { SimulationTabNotice } from "@/features/barter/components/simulation-tab-notice";
import { isBarterSimulationTab } from "@/features/barter/simulation-tab";

/**
 * A screen that needs the local database, rendered only in a tab that has one (S4, T3).
 *
 * A barter simulation tab renders the app shell without the SQLite providers on purpose —
 * OPFS gives the database file to one tab of the origin at a time, and the POC needs two
 * tabs of one origin — so every screen that calls `useSQLiteContext()` would throw on its
 * first render in that tab. The guard therefore has to sit **above** those hooks, and this
 * component is how it gets there: the route file renders
 *
 *     export default function HomeRoute() {
 *       return (
 *         <RequiresLocalDatabase>
 *           <HomeScreen />
 *         </RequiresLocalDatabase>
 *       );
 *     }
 *
 * so the screen is a child, not a sibling. Returning `children` returns an element, and
 * React renders it only then; returning the notice instead means the screen's function is
 * never called, so not one of its hooks runs. That is the whole safety argument.
 *
 * The other mechanism — an early return at the top of the screen itself — was rejected. It
 * is safe only while the check stays above the first hook and every later edit keeps it
 * there, and the rule of hooks forbids the conditional return outright for anyone reading
 * it: a screen whose hook list depends on a storage flag is one hook away from a crash.
 * A wrapper *inside* the screen is worse than both: its props are built after the screen's
 * body has already asked the provider for a database that is not mounted, so the throw
 * happens before the wrapper can decide anything. Only a parent decides whether its child
 * renders at all, which is why the guard is the route's default export and the screen is
 * the child.
 *
 * The two screens that had this problem earlier (`modal`, `reading-modal`) still carry the
 * early return inline, because their screens are the same shape: a route file whose default
 * export is the guard and whose content is a component it chooses to render.
 */
export function RequiresLocalDatabase({ children }: { children: ReactNode }) {
  if (isBarterSimulationTab()) {
    return <SimulationTabNotice />;
  }

  return <>{children}</>;
}
