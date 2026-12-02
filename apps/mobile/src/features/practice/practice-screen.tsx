import { useState } from "react";
import { StyleSheet } from "react-native";
import { ScreenContainer, SegmentedControl } from "@/components";
import { RequiresLocalDatabase } from "@/features/navigation/requires-local-database";
import { layout } from "@/theme";
import { MeditationView } from "./meditation-view";
import { ReflectionsView } from "./reflections-view";

/**
 * One tab, two views (T4).
 *
 * Android's native tab bar holds at most five tabs ("a limitation of having a maximum of 5
 * tabs in the tab bar", expo-router native tabs docs), and the gondola took the fifth. So
 * `Meditación` and `Reflexiones` share this tab instead of losing a destination: a
 * segmented control picks between them, and only the chosen one is mounted — both views take
 * a database, a wake lock and a URL-state hook, so mounting the one nobody selected would
 * run all three.
 *
 * The selection is **local state**, never the address. `/practice` is one URL and stays one
 * URL as the person switches; the two views keep their own addresses (`/meditation`,
 * `/reflections`) as separate pushed screens, which is what the `initialView` prop is for.
 * Writing the view into the address here would put two screens' parameters on one route,
 * which is exactly the bug that once left a `lectura` on a reflections address.
 *
 * The composition is a host and two views, not two screens in one file: the host owns the
 * safe area, the segmented control and the database guard, and each view is a component
 * that fills what is left. Before this they were routes (`(tabs)/meditation.tsx`,
 * `(tabs)/reflections.tsx`), each painting its own container and header and wrapping itself
 * in `RequiresLocalDatabase`; those three responsibilities moved up, their bodies did not
 * move at all.
 */
export type PracticeView = "meditation" | "reflections";

/** The two views, in the order the control renders them, with the labels people read. */
const PRACTICE_VIEWS: readonly { value: PracticeView; label: string }[] = [
  { value: "meditation", label: "Meditación" },
  { value: "reflections", label: "Reflexiones" },
];

export interface PracticeScreenProps {
  /**
   * The view the screen opens on. Defaults to meditation, which is what the tab renders;
   * the two thin root routes pass the one their URL names.
   */
  initialView?: PracticeView;
}

export function PracticeScreen({
  initialView = "meditation",
}: PracticeScreenProps) {
  const [view, setView] = useState<PracticeView>(initialView);

  return (
    // Above both views, because both read the local database and a barter simulation tab
    // renders this tree without the SQLite providers. What this guard costs is that the
    // tab is blank in a simulation tab, which is the same answer every other database-backed
    // screen gives there (`SimulationTabNotice`).
    <RequiresLocalDatabase>
      <ScreenContainer.Tab>
        <SegmentedControl
          values={PRACTICE_VIEWS}
          selectedValue={view}
          onValueChange={setView}
          style={styles.views}
        />
        {view === "meditation" ? <MeditationView /> : <ReflectionsView />}
      </ScreenContainer.Tab>
    </RequiresLocalDatabase>
  );
}

const styles = StyleSheet.create({
  // The same gutter and rhythm the reflections view already used for its own switcher, so
  // the two stacked controls on that view line up instead of nesting.
  views: {
    marginHorizontal: layout.screenHorizontalPadding,
    marginVertical: 10,
  },
});
