import { Platform } from "react-native";

/**
 * A web tab that runs without the local database.
 *
 * On web, OPFS allows a single access handle per file per origin, so only one tab can own
 * the local database and any other tab is answered with the explanation screen. This mode
 * trades data for being usable: the tab does not open the database at all, and the
 * destinations whose screens read it are not offered.
 *
 * It is opt-in per tab and remembered for the life of that tab, so the tab you chose to
 * open this way keeps behaving that way across reloads, and a normal tab is never affected.
 * `?sinBaseLocal=1` is the entry point; the explanation screen offers it as an action.
 */
const DISABLED_KEY = "myself.no-local-db";
const DISABLED_PARAM = "sinBaseLocal";

/** Destinations whose screens read the local database and therefore cannot exist here. */
export const TABS_NEEDING_LOCAL_DB: ReadonlySet<string> = new Set([
  "index",
  "practice",
  "readings",
]);

/** Where a tab without the local database lands: Barter keeps its own state off device storage. */
export const LOCAL_DB_FREE_ROUTE = "/barter" as const;

/**
 * Whether this document runs without the local database. Native is always `false`: the
 * conflict this answers is a web-only file lock.
 */
export function isLocalDbDisabled(): boolean {
  if (Platform.OS !== "web") {
    return false;
  }

  try {
    if (window.sessionStorage.getItem(DISABLED_KEY) === "1") {
      return true;
    }
  } catch {
    // Storage blocked: the address itself still decides, below.
  }

  // The address is the authority, not the storage. If a blocked or partitioned storage made
  // this read "not free", the gate would open the database again, fail, mark and replace —
  // a reload loop with no way out. So the parameter wins even when it cannot be persisted.
  let requested = false;
  try {
    requested =
      new URLSearchParams(window.location.search).get(DISABLED_PARAM) === "1";
  } catch {
    requested = false;
  }

  if (!requested) {
    return false;
  }

  try {
    window.sessionStorage.setItem(DISABLED_KEY, "1");
  } catch {
    // The document stays free either way; only the next reload loses the memory.
  }

  return true;
}

/**
 * Records that this tab gave the database up, so its reload keeps the decision instead of
 * attempting the same open again. Called from the failure itself: a tab that cannot own the
 * database goes to the destination that does not need it.
 */
export function markLocalDbDisabled(): void {
  try {
    window.sessionStorage.setItem(DISABLED_KEY, "1");
  } catch {
    // Without storage the reload tries again and lands here once more; the app still works.
  }
}

/** The address that turns the current tab into one without the local database. */
export function localDbFreeAddress(): `${typeof LOCAL_DB_FREE_ROUTE}?${string}` {
  return `${LOCAL_DB_FREE_ROUTE}?${DISABLED_PARAM}=1`;
}
