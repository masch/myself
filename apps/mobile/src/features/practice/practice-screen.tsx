import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { ScreenContainer, SegmentedControl } from "@/components";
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
 * of their own route files; those responsibilities moved up, their bodies did not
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
  /**
   * `pushed` is a screen under a native stack header (`/meditation`, `/reflections`):
   * the address already names one view, so there is no switcher to disagree with it, and
   * the header has consumed the status bar, so the container must not inset for it again.
   */
  variant?: "tab" | "pushed";
}

export function PracticeScreen({
  initialView = "meditation",
  variant = "tab",
}: PracticeScreenProps) {
  const [view, setView] = useState<PracticeView>(initialView);
  /**
   * Which views have been shown at least once.
   *
   * A visited view stays mounted when the person switches away: before the merge both
   * screens were tabs and the navigator kept them mounted, and `useMeditation` keeps a
   * running session in state — unmounting would reset the timer to zero while the session
   * service stayed armed behind a screen that says nothing is running. Lazy so the second
   * view's hooks (database, wake lock, URL state) still never run until it is asked for.
   */
  const [visited, setVisited] = useState<ReadonlySet<PracticeView>>(
    () => new Set<PracticeView>([initialView]),
  );
  const isTab = variant === "tab";

  const select = (next: PracticeView) => {
    setView(next);
    setVisited((previous) =>
      previous.has(next) ? previous : new Set([...previous, next]),
    );
  };

  return (
    // `pushed` sits under a native stack header, which has already consumed the status bar:
    // insetting for it again would spend a phone screen's worth of space on nothing.
    <ScreenContainer.Tab edges={isTab ? undefined : ["bottom"]}>
      {isTab ? (
        <SegmentedControl
          values={PRACTICE_VIEWS}
          selectedValue={view}
          onValueChange={select}
          style={styles.views}
        />
      ) : null}
      {visited.has("meditation") ? (
        <View style={view === "meditation" ? styles.shown : styles.hidden}>
          <MeditationView active={view === "meditation"} />
        </View>
      ) : null}
      {visited.has("reflections") ? (
        <View style={view === "reflections" ? styles.shown : styles.hidden}>
          <ReflectionsView />
        </View>
      ) : null}
    </ScreenContainer.Tab>
  );
}

const styles = StyleSheet.create({
  /** A hidden view keeps its state and its running session; it only leaves the layout. */
  shown: { flex: 1 },
  hidden: { display: "none" },
  // The same gutter and rhythm the reflections view already used for its own switcher, so
  // the two stacked controls on that view line up instead of nesting.
  views: {
    marginHorizontal: layout.screenHorizontalPadding,
    marginVertical: 10,
  },
});
