import { useSyncExternalStore } from "react";
import type { ScreenName } from "@myself/shared";

/**
 * The numbers the tab bar draws on its triggers.
 *
 * A tab bar that can count has to be told what to count, and the thing counted belongs to a
 * feature the navigation layer must not know: a Trueques badge is a question about trades,
 * and importing the trade store here would make the bar depend on the barter feature. So the
 * dependency runs the other way. This module knows a `ScreenName` and a `number`, nothing
 * else — no store, no route, no feature — and whoever owns the count publishes it
 * (`setTabBadge`). A grep for the barter feature's path in this file and in `app-tabs.tsx`
 * must stay empty; that empty answer is the design, not an accident.
 *
 * The store is the shape the rest of the codebase's external stores use: module-level state, a
 * listener set, and `useSyncExternalStore` for the render side, so a publish from an effect
 * re-renders the trigger without tearing.
 *
 * A badge is a view fact, never the tab set: a trigger is declared in `tabs.ts` and is never
 * added or removed by a count. A zero badge renders nothing at all (see `TabBadge`), because
 * an empty badge is a dot the platform still draws.
 */
const counts = new Map<ScreenName, number>();
const listeners = new Set<() => void>();

/**
 * Bumped on every change, so a snapshot that must stay referentially stable can be a number:
 * `useSyncExternalStore` re-reads it to know a re-render is due, and re-reads the map itself
 * afterwards. Returning the map, or a fresh array per call, would loop forever.
 */
let version = 0;

function emit(): void {
  version += 1;
  for (const listener of listeners) listener();
}

function getVersion(): number {
  return version;
}

/** The count a tab currently carries; a tab nobody published to is `0`. */
export function getTabBadge(name: ScreenName): number {
  return counts.get(name) ?? 0;
}

/** Subscribes to any badge change. `useTabBadge` is the render-side caller. */
export function subscribeToTabBadges(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Publishes the count of one tab.
 *
 * A count that is not a positive whole number is no badge: the platform's badge is a label,
 * so `-1`, `2.7` or `NaN` are not states it can draw. Publishing the same count twice
 * notifies nobody.
 */
export function setTabBadge(name: ScreenName, count: number): void {
  const next = Number.isInteger(count) && count > 0 ? count : 0;

  if (getTabBadge(name) === next) {
    return;
  }

  if (next === 0) {
    counts.delete(name);
  } else {
    counts.set(name, next);
  }

  emit();
}

/** The count a trigger draws, reactive to `setTabBadge`. */
export function useTabBadge(name: ScreenName): number {
  return useSyncExternalStore(
    subscribeToTabBadges,
    () => getTabBadge(name),
    () => getTabBadge(name),
  );
}

/**
 * The counts of every trigger, from one subscription.
 *
 * The bar renders the whole catalogue, so reading the counts one trigger at a time puts a hook
 * call inside a `map`: correct only while that list is a module constant, and it has to be
 * silenced to say so. One subscription for the whole bar is the same data with nothing to
 * silence — the order comes from the caller's list, which is the catalogue's own order.
 */
export function useTabBadges(names: readonly ScreenName[]): number[] {
  useSyncExternalStore(subscribeToTabBadges, getVersion, getVersion);

  return names.map(getTabBadge);
}

/**
 * Test-only: forgets every badge.
 *
 * The store is module-level, so a test that publishes a count would leak it into the next one
 * in the same process. Nothing in the app calls this: a running app's badges are owned by
 * their bridge, and clearing them behind its back would leave the bar disagreeing with the
 * feature it counts.
 */
export function resetTabBadges(): void {
  if (counts.size === 0) {
    return;
  }

  counts.clear();
  emit();
}
