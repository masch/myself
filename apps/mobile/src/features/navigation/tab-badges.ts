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
const listeners = new Set<() => void>();

/**
 * Every count, as one snapshot that is replaced — never mutated — on each change.
 *
 * The identity is the signal: it is what a `useSyncExternalStore` subscriber compares, and
 * what the render side must **derive from** rather than read the registry behind. Reading
 * module state through a call was the defect this replaces: React Compiler memoises a
 * render-time call on its arguments, so `names.map(getTabBadge)` froze on the catalogue
 * array (see `useTabBadges`) and the bar kept drawing the counts it had read first. An
 * argument the compiler can see cannot go stale that way.
 */
let counts: Readonly<Partial<Record<ScreenName, number>>> = Object.freeze({});

function emit(): void {
  for (const listener of listeners) listener();
}

/** The count a tab currently carries; a tab nobody published to is `0`. */
export function getTabBadge(name: ScreenName): number {
  return counts[name] ?? 0;
}

/**
 * Every count at once, as one snapshot.
 *
 * The same object is returned until a publish replaces it, which is what
 * `useSyncExternalStore` requires of a snapshot: a fresh object per call would re-render
 * forever.
 */
export function getTabBadges(): Readonly<Partial<Record<ScreenName, number>>> {
  return counts;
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

  const updated: Partial<Record<ScreenName, number>> = { ...counts };

  if (next === 0) {
    delete updated[name];
  } else {
    updated[name] = next;
  }

  counts = Object.freeze(updated);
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
 *
 * The snapshot is mapped here, from the value the subscription returned. It used to be read
 * out of the registry *after* subscribing to a change counter, and that is the shape a
 * memoising compiler silently breaks: React Compiler hoisted this `map` into a cache keyed on
 * `names`, which is this catalogue's own array and therefore never changes, so the array the
 * bar drew from was the one from its first render — a count published afterwards re-rendered
 * the bar and it read the stale numbers back (all zeros, forever: no Trueques badge on web or
 * native). Putting `published` in the expression puts it in the compiler's cache key, so a
 * publish invalidates the read the way it always meant to.
 */
export function useTabBadges(names: readonly ScreenName[]): number[] {
  const published = useSyncExternalStore(
    subscribeToTabBadges,
    getTabBadges,
    getTabBadges,
  );

  return names.map((name) => published[name] ?? 0);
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
  if (Object.keys(counts).length === 0) {
    return;
  }

  counts = Object.freeze({});
  emit();
}
