import { PracticeScreen } from "@/features/practice/practice-screen";

/**
 * The practice tab: meditation and reflections behind one tab (T4).
 *
 * A native tab bar holds five tabs on Android, so the two practice screens share this one
 * and a segmented control picks between them (`PracticeScreen`). The tab stays one URL:
 * switching the segment never rewrites the address, and the two views keep their own
 * addresses as separate pushed screens.
 *
 * No `RequiresLocalDatabase` here: `PracticeScreen` renders it above both views, because
 * either one may be the one reading the database.
 */
export default function PracticeRoute() {
  return <PracticeScreen />;
}
