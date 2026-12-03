import { Stack } from "expo-router";
import { PracticeScreen } from "@/features/practice/practice-screen";

/**
 * `/meditation`, kept as a URL (T4).
 *
 * The meditation screen is a view of the practice tab now, but seven browser specs and
 * every shared link point at this address, so it stays: the same shared screen, with its
 * own view already chosen and the segment still switchable from there. It is not a tab —
 * opening it renders no tab bar, exactly like the other pushed screens.
 *
 * The title is what makes this address readable on its own: the view no longer declares it
 * (a view mounted inside the tab would retitle the tab), and a pushed screen without a title
 * would show the route name — and rename the browser document to it.
 *
 * The view keeps its own URL state from here, because that is the address it syncs to: on
 * this route the reading in progress writes `?lectura=`, and inside the tab it writes
 * nothing.
 */
export default function MeditationRoute() {
  return (
    <>
      <Stack.Screen options={{ title: "Meditación" }} />
      <PracticeScreen initialView="meditation" variant="pushed" />
    </>
  );
}
