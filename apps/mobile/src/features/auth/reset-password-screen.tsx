import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  AppButton,
  EmptyState,
  ScreenContainer,
  ThemedText,
} from "@/components";
import { useLocale } from "@/context/locale-context";
import { useSession } from "@/context/session-context";
import { dictionaryFor } from "@/i18n/dictionary";
import { passwordResetService } from "@/infrastructure/auth/password-reset-service-instance";
import { describeAuthFailure } from "@/infrastructure/auth/session-service";
import type {
  PasswordResetOutcome,
  PasswordResetService,
} from "@/infrastructure/auth/password-reset-service";
import { colors, spacing } from "@/theme";
import { AuthField } from "./auth-field";
import {
  backToAppTarget,
  resetTokenFromParams,
  type LinkParams,
} from "./link-outcomes";
import {
  PASSWORD_MIN_LENGTH,
  validateNewPasswordForm,
  type AuthFormErrors,
} from "./validation";

export interface ResetPasswordScreenProps {
  /** Test seam: the service that completes the reset. */
  service?: PasswordResetService;
  /** Test seam: the deep link's own parameters; expo-router supplies them in the app. */
  params?: LinkParams;
  /**
   * Test seam: where the way out goes; expo-router's router in the app.
   *
   * The target is decided by `backToAppTarget`, so what a test needs to see is the route the
   * screen asks for — and that is the whole of S6's second half: the action has to name a
   * route the gate mounts in the state the reset leaves behind.
   */
  navigate?: (href: string) => void;
  /**
   * Test seam: the session transition a completed reset performs (S6, `R3-3`).
   *
   * The comment this screen carries says the transition must never turn a completed reset into a
   * failed one, and the provider's own `endSession` has no path that throws; passing it here is
   * what makes the throwing shape reachable without mocking the context for the whole run.
   */
  endSession?: () => void;
}

/**
 * Completes a reset from the deep link that carries the token (S2, S13, S6).
 *
 * The token comes from `myself://reset-password?token=…`, which is where Better Auth's
 * `GET /reset-password/:token` sends the browser after `redirectTo`. Three failures have to
 * be reachable and readable rather than a blank screen: a link with no token at all, a token
 * the server no longer accepts (expired, or already used — the library consumes it), and a
 * new password the rules refuse. Whatever happens, the way out is a control.
 *
 * A completed reset also ends the session this client is presenting (S6): the server revoked
 * every session of the account, and the way out points at `/sign-in`, which the gate mounts
 * only while nobody is signed in.
 */
export function ResetPasswordScreen({
  service = passwordResetService,
  params,
  navigate,
  endSession: endSessionFromProps,
}: ResetPasswordScreenProps) {
  const { locale } = useLocale();
  const dictionary = dictionaryFor(locale);
  const copy = dictionary.auth.resetPassword;
  const routeParams = useLocalSearchParams();
  const router = useRouter();
  const { user, endSession: endSessionFromProvider } = useSession();
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<AuthFormErrors>({});
  const [outcome, setOutcome] = useState<PasswordResetOutcome | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const token = resetTokenFromParams(params ?? routeParams);
  const backTarget = backToAppTarget(user);

  /** The one way out of this screen: the target the session's own answer names. */
  const goTo = (href: "/" | "/sign-in") => {
    if (navigate) {
      navigate(href);
      return;
    }
    router.replace(href);
  };

  const handleSubmit = async () => {
    if (isSubmitting || !token) return;

    const result = validateNewPasswordForm({ password }, dictionary);
    if (!result.ok) {
      setErrors(result.errors);
      setOutcome(null);
      return;
    }

    setErrors({});
    setOutcome(null);
    setIsSubmitting(true);

    // Only the request is guarded: the session transition below must not be reported as a
    // failed reset if it ever threw.
    let completed: PasswordResetOutcome;
    try {
      completed = await service.complete(
        token,
        result.values.password,
        dictionary,
      );
    } catch {
      // Same as the request above: a rejection here would leave the link dead with no
      // message, and a reset that did not happen must never look like one that did.
      completed = {
        status: "failed",
        message: describeAuthFailure(null, dictionary),
      };
    } finally {
      setIsSubmitting(false);
    }

    if (completed.status === "reset") {
      // The server revoked every session of the account when the reset completed (S6), so
      // this client is holding an identity it can no longer prove. Presenting it would also
      // leave `/sign-in` unmounted — it is registered only in the guarded auth branch — and
      // the way out of this screen points there. Ending the session here is what makes the
      // outcome consistent: the person who resets while signed in ends signed out, and the
      // action below lands on a route that exists.
      //
      // A transition that threw is still not a failed reset (R3-3): the password did change on
      // the server, so this screen says so and the way out stays reachable. It names the route
      // the identity that survived the failure leaves open, which is why the target is read
      // from `user` below rather than assumed to be the sign-in form.
      try {
        (endSessionFromProps ?? endSessionFromProvider)();
      } catch (error) {
        console.error(
          "[reset] Failed to end the session after the reset:",
          error,
        );
      }
    }

    setOutcome(completed);
  };

  if (!token) {
    return (
      <EmptyState
        testID="reset-link-problem"
        icon="sf:exclamationmark.triangle.fill"
        iconColor={colors.systemOrange}
        iconSize={48}
        title={copy.missingTokenTitle}
        description={copy.missingTokenDescription}
        action={
          <AppButton
            title={copy.continue}
            variant="primary"
            onPress={() => goTo(backTarget)}
          />
        }
        style={styles.fullScreen}
      />
    );
  }

  if (outcome?.status === "reset") {
    return (
      <EmptyState
        testID="reset-complete"
        icon="sf:checkmark.circle.fill"
        iconColor={colors.systemGreen}
        iconSize={48}
        title={copy.completeTitle}
        description={copy.completeDescription}
        action={
          <AppButton
            title={copy.continue}
            variant="primary"
            onPress={() => goTo(backTarget)}
          />
        }
        style={styles.fullScreen}
      />
    );
  }

  return (
    <ScreenContainer.Scroll>
      <View style={styles.header}>
        <ThemedText variant="largeTitle">{copy.title}</ThemedText>
        <ThemedText variant="body" color={colors.secondaryLabel}>
          {copy.subtitle}
        </ThemedText>
      </View>

      <AuthField
        errorId="New password"
        label={copy.newPasswordLabel}
        value={password}
        onChangeText={setPassword}
        error={errors.password}
        placeholder={copy.passwordPlaceholder(PASSWORD_MIN_LENGTH)}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="new-password"
        textContentType="newPassword"
        onSubmitShortcut={handleSubmit}
      />

      {outcome?.status === "failed" ? (
        <ThemedText
          variant="callout"
          color={colors.systemRed}
          testID="auth-error"
        >
          {outcome.message}
        </ThemedText>
      ) : null}

      <AppButton
        title={isSubmitting ? copy.submitting : copy.submit}
        variant="primary"
        disabled={isSubmitting}
        onPress={handleSubmit}
      />

      <AppButton
        title={copy.continue}
        variant="secondary"
        onPress={() => goTo(backTarget)}
      />
    </ScreenContainer.Scroll>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  fullScreen: {
    flex: 1,
    backgroundColor: colors.systemBackground,
    padding: spacing.xl,
    justifyContent: "center",
  },
});
