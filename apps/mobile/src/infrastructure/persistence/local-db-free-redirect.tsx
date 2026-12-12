import { useEffect } from "react";
import { useRouter } from "expo-router";
import { localDbFreeAddress } from "./local-db-mode";

/**
 * Sends a route that cannot work without the local database to the one that can.
 *
 * The tab bar hides those destinations, but the tab-bar filter does not protect a typed
 * address: `/practice`, `/readings` and `/` are route bodies that read the database, and in a
 * tab that gave it up they would reach the error boundary (review finding, `_layout.tsx:106`).
 *
 * The address carries `?sinBaseLocal=1` on purpose. With `sessionStorage` blocked the free
 * mark cannot be written, and the parameter is then the only thing that keeps the tab out of
 * the database across a reload.
 */
export function LocalDbFreeRedirect() {
  // `useRouter`, not the `router` singleton: the screen tests mock `expo-router` with only
  // what the older components need, and a shared singleton import would break them.
  const router = useRouter();

  useEffect(() => {
    router.replace(localDbFreeAddress());
  }, [router]);

  return null;
}
