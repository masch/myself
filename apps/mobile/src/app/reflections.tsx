import { Stack } from "expo-router";
import { PracticeScreen } from "@/features/practice/practice-screen";

/**
 * `/reflections`, kept as a URL (T4).
 *
 * The reflections screen is a view of the practice tab now, but this address is what
 * `/reflections?seccion=cohorts&cohorte=<id>` — "mirá este programa" — points at, so it
 * stays: the same shared screen with the reflections view preselected. It is not a tab.
 *
 * The header options the view used to declare live here, because they describe this route.
 * A view mounted inside the tab that set them would retitle the tab instead, and leave the
 * tab named after a view the person had already switched away from.
 *
 * The reflections view keeps its URL-state behaviour on this address: the section and the
 * previewed program are written here and applied from here, exactly as before.
 */
export default function ReflectionsRoute() {
  return (
    <>
      <Stack.Screen
        options={{
          title: "Reflexiones",
          headerLargeTitle: true,
          headerShadowVisible: false,
        }}
      />
      <PracticeScreen initialView="reflections" variant="pushed" />
    </>
  );
}
