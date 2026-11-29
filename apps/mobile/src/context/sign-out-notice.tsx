import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChipButton, ThemedText } from "@/components";
import { useSession } from "@/context/session-context";
import { signOutAndClearCache } from "@/features/auth/sign-out";
import { colors, radius, spacing } from "@/theme";

/**
 * The one surface that says a sign-out did not finish (S5).
 *
 * A revoke that never reached the server leaves the session live, and on native the identity
 * that reported it goes with the token: the gate closes the app branch, so the screen the
 * sign-out was started from is unmounted before it could say anything. The fact is therefore the
 * provider's (`signOutProblem`), and this banner is rendered by the root layout as a sibling of
 * the gate — wherever the gate points, the notice is above it and the retry is reachable.
 *
 * It belongs here rather than in `_layout.tsx` for the same reason `LocalIdentityNotice` does: a
 * route file's exports belong to the router, and this is an ordinary module so what the person
 * sees can be exercised on its own.
 *
 * The retry is the same sign-out, not a second one: the same provider transition wrapped in the
 * same `signOutAndClearCache` sequence the settings screen performs, cache drop included.
 *
 * The banner sits at the top, under the safe-area inset, because the gate also renders
 * full-screen surfaces (restoring, unreachable server) that the notice has to be able to cover.
 */
export function SignOutIncompleteNotice() {
  const { signOutProblem, signOut } = useSession();
  const cache = useQueryClient();
  const insets = useSafeAreaInsets();
  const [isRetrying, setIsRetrying] = useState(false);

  if (!signOutProblem) return null;

  const retry = async () => {
    if (isRetrying) return;
    setIsRetrying(true);

    try {
      const outcome = await signOutAndClearCache({ signOut, cache });
      if (outcome.local === "failed") {
        console.error("Failed to sign out:", outcome.localError);
      }
      if (outcome.revoke === "unreachable") {
        console.error(
          "Sign-out did not reach the server, so the session may still be active:",
          outcome.revokeError,
        );
      }
    } finally {
      setIsRetrying(false);
    }
  };

  return (
    <View
      testID="sign-out-incomplete-notice"
      style={[styles.notice, { top: insets.top + spacing.sm }]}
    >
      <ThemedText
        testID="sign-out-incomplete"
        variant="caption1"
        color={colors.systemOrange}
        style={styles.message}
      >
        {signOutProblem.message}
      </ThemedText>
      <ChipButton
        title={isRetrying ? "Trying again…" : "Try again"}
        icon="sf:arrow.clockwise"
        variant="destructive"
        disabled={isRetrying}
        onPress={() => void retry()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  notice: {
    position: "absolute",
    left: spacing.md,
    right: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.warningSubdued,
  },
  message: {
    flex: 1,
  },
});
