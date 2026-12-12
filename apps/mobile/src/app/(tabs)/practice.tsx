import { isLocalDbDisabled } from "@/infrastructure/persistence/local-db-mode";
import { LocalDbFreeRedirect } from "@/infrastructure/persistence/local-db-free-redirect";
import { PracticeScreen } from "@/features/practice/practice-screen";

/**
 * The practice tab: meditation and reflections behind one tab (T4).
 *
 * A native tab bar holds five tabs on Android, so the two practice screens share this one
 * and a segmented control picks between them (`PracticeScreen`). The tab stays one URL:
 * switching the segment never rewrites the address, and the two views keep their own
 * addresses as separate pushed screens.
 *
 * No database guard here: every route is reached beneath
 * `DatabaseGate`, and `PracticeScreen` still wraps both views in it only because that call
 * site has not been unwrapped yet.
 */
export default function PracticeRoute() {
  // A direct address reaches this route body without passing the tab bar, and its views read
  // the local database. In a tab that gave it up, nothing here can render (review finding,
  // `_layout.tsx:106`).
  return isLocalDbDisabled() ? <LocalDbFreeRedirect /> : <PracticeScreen />;
}
