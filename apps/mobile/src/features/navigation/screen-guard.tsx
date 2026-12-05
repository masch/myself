import { SCREEN_ACCESS } from "@myself/shared";
import { useRouter, useSegments, type Href } from "expo-router";
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { useSession } from "@/context/session-context";
import { NoTabAccessNotice } from "./no-tab-access-notice";
import { decideScreenAccess, screenHref } from "./screen-access";

/**
 * Applies the screen guard to the authenticated tree (S1, D3).
 *
 * The decision is {@link decideScreenAccess}; this component only hands it what the router
 * and the session know and applies the answer. It renders nothing: it is mounted beside the
 * navigator, not in place of it, so a refusal navigates instead of unmounting the route tree
 * (which would lose the navigator's state and drop the very screen the redirect needs).
 *
 * A refused route is replaced, not pushed: the refused screen is not somewhere to come back
 * to. `unreachable` — a session whose role no row allows — cannot be redirected anywhere
 * without looping, so it is covered instead: the notice takes the screen, because a pushed
 * route (the inbox, a trade) would otherwise stay on display with its controls. The tab bar
 * shows the same notice in its own branch; this one reaches the screens the tab bar cannot.
 */
export function ScreenAccessGuard() {
  const segments = useSegments();
  const router = useRouter();
  const { user } = useSession();

  const decision = decideScreenAccess(
    SCREEN_ACCESS,
    segments,
    user?.role ?? null,
  );
  const redirectTo = decision.kind === "redirect" ? decision.screen : null;

  useEffect(() => {
    if (redirectTo === null) {
      return;
    }
    // `screenHref` builds the path from a matrix row, so its string is one of the routes the
    // typed-route union was generated from; the cast is the type system not being able to
    // see through the matrix, not an unchecked path.
    router.replace(screenHref(redirectTo) as Href);
  }, [redirectTo, router]);

  if (decision.kind === "unreachable") {
    return (
      <View style={styles.denied} testID="screen-access-denied">
        <NoTabAccessNotice />
      </View>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  denied: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
});
