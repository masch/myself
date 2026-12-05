import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChipButton, ThemedText } from "@/components";
import { useLocale } from "@/context/locale-context";
import { useSession } from "@/context/session-context";
import { runSignOutSequence } from "@/features/auth/sign-out";
import { dictionaryFor } from "@/i18n/dictionary";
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
 * same `runSignOutSequence` sequence the settings screen performs, cache drop included. That
 * is also why it is refused while a sign-out is already open (R1-003): the screen's own control
 * reads the same provider fact, and a press on either surface while the other is waiting for its
 * revoke deadline joins it instead of asking the service and dropping the cache again. A press
 * that lands after that deadline but inside the other surface's cache drop is the same answer
 * from the sequence itself, and the joined press reports nothing: the press that opened the run
 * is already reporting it.
 *
 * The banner sits at the top, under the safe-area inset, because the gate also renders
 * full-screen surfaces (restoring, unreachable server) that the notice has to be able to cover.
 *
 * Its words come from the dictionary of the language the app is being read in, not from the
 * message the provider carries: the provider does not know the selection, so it records the
 * fact in English and this surface is what states it to a person (S1).
 */
export function SignOutIncompleteNotice() {
  const { signOutProblem, signOut, isSigningOut } = useSession();
  const cache = useQueryClient();
  const insets = useSafeAreaInsets();
  const { locale } = useLocale();
  const copy = dictionaryFor(locale).auth.sessionGate;
  const [isRetrying, setIsRetrying] = useState(false);

  if (!signOutProblem) return null;

  // Its own retry, or the sign-out the settings screen already has open: both are one
  // transition, so a second press is refused and the control says so (R1-003).
  const isBusy = isRetrying || isSigningOut;

  const retry = async () => {
    if (isBusy) return;
    setIsRetrying(true);

    try {
      const run = runSignOutSequence({ signOut, cache });
      const outcome = await run.outcome;

      // The press that opened the run reports it; a joined press is answered with that same
      // outcome and must not report it again (R1-003).
      if (run.joined) return;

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
        {copy.signOutIncomplete}
      </ThemedText>
      <ChipButton
        title={isBusy ? copy.retrying : copy.retry}
        icon="sf:arrow.clockwise"
        variant="destructive"
        disabled={isBusy}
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
