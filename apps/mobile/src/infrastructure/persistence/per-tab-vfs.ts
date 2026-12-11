import { Platform } from "react-native";

/**
 * POC-only per-tab local database on the web.
 *
 * OPFS grants a single sync access handle per file per origin, and `expo-sqlite`'s
 * `AccessHandlePoolVFS` uses its VFS name as its OPFS directory. That directory is the
 * unit of exclusivity: two tabs of one origin cannot share a pool, so the second tab used
 * to be answered with `DatabaseInUseScreen` instead of booting.
 *
 * While the app is a POC and nothing syncs state across tabs, one dependency patch
 * (`patches/expo-sqlite@57.0.2.patch`) lets a document name its own directory. Two tabs
 * then both boot, each with its own local database: **they do not see each other's data**.
 * That divergence is the accepted cost of this mode, and the reason it is behind
 * `EXPO_PUBLIC_WEB_POC_PER_TAB_DB` and off by default.
 *
 * The product behaviour, when tabs must share state, is the ownership handoff specified
 * in `odd/tasks/web-tab-handoff.md`; this mode is temporary and reversible by dropping the
 * env var (and then the patch).
 */
const TAB_ID_KEY = "myself.poc.tab-vfs-id";
const RENEWED_KEY = "myself.poc.tab-vfs-renewed";

/**
 * Whether this build turns on the per-tab database. Web only: on native the same flag
 * would change nothing, and the patch is a web VFS concern.
 */
export function isPerTabVfsEnabled(): boolean {
  if (Platform.OS !== "web") {
    return false;
  }

  // `EXPO_PUBLIC_` values are inlined when Metro builds the bundle, so the flag has to be
  // set on the server process: a server started before it was set keeps serving the
  // flag-off bundle. `make dev-web-poc` sets it and clears the cache for that reason, and
  // `"true"` is accepted alongside `"1"` so an obvious spelling of "on" does not quietly
  // keep the shared directory.
  const flag = process.env.EXPO_PUBLIC_WEB_POC_PER_TAB_DB;
  return flag === "1" || flag === "true";
}

/**
 * The OPFS directory suffix this document owns, or `undefined` for the shared directory.
 *
 * `sessionStorage` is the right store: it survives a reload of the same tab and starts
 * empty in a new one. A *duplicated* tab inherits a copy, so two documents can still ask
 * for the same directory — that collision is `renewPerTabVfs`'s job, not this function's.
 */
export function perTabVfsSuffix(): string | undefined {
  if (!isPerTabVfsEnabled()) {
    return undefined;
  }

  try {
    const stored = window.sessionStorage.getItem(TAB_ID_KEY);
    if (stored) {
      return stored;
    }

    const id = Math.random().toString(36).slice(2, 10);
    window.sessionStorage.setItem(TAB_ID_KEY, id);
    return id;
  } catch {
    // Storage blocked (private mode, disabled cookies): the shared directory keeps the
    // old behaviour, screen included, instead of failing the open for a new reason.
    return undefined;
  }
}

/**
 * Renew the suffix after a collision, at most once per tab.
 *
 * Returns `true` when a renewal was recorded and the document should reload to retry;
 * `false` when the mode is off, storage is unusable, or this tab already renewed — in
 * which case the caller keeps `DatabaseInUseScreen` as the answer. Bounded on purpose:
 * an id collision that survives a fresh id is not something a retry loop can fix.
 */
export function renewPerTabVfs(): boolean {
  if (!isPerTabVfsEnabled()) {
    return false;
  }

  try {
    if (window.sessionStorage.getItem(RENEWED_KEY)) {
      return false;
    }

    window.sessionStorage.setItem(RENEWED_KEY, "1");
    window.sessionStorage.setItem(
      TAB_ID_KEY,
      Math.random().toString(36).slice(2, 10),
    );
    return true;
  } catch {
    return false;
  }
}
