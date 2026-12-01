import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { AppButton, ScreenContainer, ThemedText } from "@/components";
import { useSession } from "@/context/session-context";
import {
  GoogleSignInError,
  type GoogleControlContainer,
  type GoogleIdTokenProvider,
  type GoogleSignInControlHandlers,
} from "@/features/auth/google/google-id-token-provider.contract";
import { googleIdTokenProvider } from "@/features/auth/google/google-id-token-provider";
import {
  AuthenticationError,
  describeAuthFailure,
} from "@/infrastructure/auth/session-service";
import { colors, layout, spacing } from "@/theme";
import { AuthField } from "./auth-field";
import { AuthSwitchLink } from "./auth-switch-link";
import { validateSignInForm, type AuthFormErrors } from "./validation";

/**
 * Email + password sign-in, plus Google where Google can actually complete (S4, S13).
 *
 * The Google entry point exists on the screen — between the submit button and the links —
 * but only renders when the platform's `GoogleIdTokenProvider` reports `available`, which
 * is driven by that platform's own client ID and nothing else. On native today that answer
 * is always `false` (no client ID, no module that mints an ID token), so this screen
 * renders exactly what it rendered before: no dead button. On web, a build with
 * `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` set renders it, and the token it produces goes
 * through `signIn`, the same transition the email form uses — the exchange returns the
 * same `set-auth-token` header, so nothing about the session path is duplicated here.
 *
 * Which control that is depends on the platform, not on this screen. Where the port draws
 * its own control (the browser, where Google Identity Services renders "Continue with
 * Google"), the screen only reserves a container for it and draws nothing of its own: a
 * press of ours cannot be the entry point there, because One Tap only appears for a
 * browser that already has a Google session. Where the port has no control of its own, the
 * screen renders one and awaits `requestIdToken()`.
 */
export interface SignInScreenProps {
  /**
   * Test seam: where this platform's ID token comes from.
   *
   * Defaults to the bundler-resolved platform module, so the app's tree never passes it;
   * a test can hand in a fake and prove the wiring without touching Google's script.
   */
  googleProvider?: GoogleIdTokenProvider;
}

/**
 * The text a person sees for a failed press.
 *
 * Both errors carry a message written for a person: `AuthenticationError` for a refusal
 * from this app's server, `GoogleSignInError` for a Google window that never produced a
 * token. Anything else is a bug and gets the generic line rather than a library message.
 */
function describeSignInFailure(error: unknown): string {
  if (error instanceof AuthenticationError) return error.message;
  if (error instanceof GoogleSignInError) return error.message;
  return describeAuthFailure(null);
}

export function SignInScreen({
  googleProvider = googleIdTokenProvider,
}: SignInScreenProps = {}) {
  const { signIn } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<AuthFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);
  const [googleContainer, setGoogleContainer] =
    useState<GoogleControlContainer | null>(null);

  /** Whether this platform draws the entry point itself (the browser's). */
  const drawsGoogleControl = typeof googleProvider.mountControl === "function";

  const handleSubmit = async () => {
    if (isSubmitting) return;

    const result = validateSignInForm({ email, password });
    if (!result.ok) {
      setErrors(result.errors);
      setFormError(null);
      return;
    }

    setErrors({});
    setFormError(null);
    setIsSubmitting(true);
    try {
      await signIn(result.values);
    } catch (error) {
      setFormError(describeSignInFailure(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * Settles one Google sign-in (S4, S8).
   *
   * Both entry points end here: the token from the control the platform drew, or the token
   * `requestIdToken()` asks for. A press that produces no token signs nobody in — the
   * provider's refusal is shown in the same error element the email form uses, and the
   * identity in the session is untouched.
   */
  const settleGoogleSignIn = async (token: () => string | Promise<string>) => {
    if (isSubmitting || isGoogleSubmitting) return;

    setErrors({});
    setFormError(null);
    setIsGoogleSubmitting(true);
    try {
      await signIn({ idToken: await token() });
    } catch (error) {
      setFormError(describeSignInFailure(error));
    } finally {
      setIsGoogleSubmitting(false);
    }
  };

  const handleGooglePress = () =>
    settleGoogleSignIn(() => googleProvider.requestIdToken());

  /**
   * The handlers the platform's own control calls back into.
   *
   * Held in a ref and refreshed after every render, so the mount effect below never depends
   * on them: a keystroke or a submit re-renders this screen, and Google's button must not be
   * drawn a second time because of it. The refresh is declared before the mount effect, so
   * the very first mount already has the newest handlers.
   */
  const googleControlHandlers = useRef<GoogleSignInControlHandlers>({
    onCredential: () => {},
    onRefusal: () => {},
  });
  useEffect(() => {
    googleControlHandlers.current = {
      onCredential: (idToken) => void settleGoogleSignIn(() => idToken),
      onRefusal: (error) => {
        setFormError(describeSignInFailure(error));
      },
    };
  });

  /** The container's element, when it has one: the first pass can arrive before it does. */
  const reserveGoogleContainer = useCallback(
    (container: GoogleControlContainer | null) => {
      setGoogleContainer(container);
    },
    [],
  );

  /**
   * Draws the platform's own control into the container this screen reserved (S4).
   *
   * `available` gates it exactly as it gates the screen's own control, and the disposer the
   * port returns is the effect's cleanup — so what Google drew leaves with this screen and
   * is replaced, never stacked, if the container is ever offered again.
   */
  const mountGoogleControl = googleProvider.mountControl;
  useEffect(() => {
    if (!googleProvider.available || !mountGoogleControl) return;

    return mountGoogleControl(googleContainer, {
      onCredential: (idToken) =>
        googleControlHandlers.current.onCredential(idToken),
      onRefusal: (error) => googleControlHandlers.current.onRefusal(error),
    });
  }, [googleProvider.available, mountGoogleControl, googleContainer]);

  return (
    <ScreenContainer.Scroll>
      <View style={styles.header}>
        <ThemedText variant="largeTitle">Sign in</ThemedText>
        <ThemedText variant="body" color={colors.secondaryLabel}>
          Use your email and password to continue.
        </ThemedText>
      </View>

      <AuthField
        label="Email address"
        value={email}
        onChangeText={setEmail}
        error={errors.email}
        placeholder="you@example.com"
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
      />

      <AuthField
        label="Password"
        value={password}
        onChangeText={setPassword}
        error={errors.password}
        placeholder="Your password"
        secureTextEntry
        autoCapitalize="none"
        autoComplete="current-password"
        textContentType="password"
        onSubmitShortcut={handleSubmit}
      />

      {formError ? (
        <ThemedText
          variant="callout"
          color={colors.systemRed}
          testID="auth-error"
        >
          {formError}
        </ThemedText>
      ) : null}

      <AppButton
        title={isSubmitting ? "Signing in…" : "Sign in"}
        variant="primary"
        disabled={isSubmitting}
        onPress={handleSubmit}
      />

      {/*
        The Google entry point (S4). `available` is the whole gate: an unconfigured build,
        and every platform that cannot complete a Google sign-in, renders nothing here at
        all. Where the platform draws the control itself the screen only reserves the
        container for it — a press of ours would be a control that cannot complete, since
        One Tap never appears for a browser with no Google session.
      */}
      {googleProvider.available && drawsGoogleControl ? (
        <View
          ref={reserveGoogleContainer}
          style={styles.googleControl}
          testID="google-sign-in-control"
        />
      ) : null}

      {googleProvider.available && !drawsGoogleControl ? (
        <AppButton
          title={isGoogleSubmitting ? "Connecting…" : "Continue with Google"}
          variant="secondary"
          disabled={isSubmitting || isGoogleSubmitting}
          onPress={handleGooglePress}
        />
      ) : null}

      {/*
        The reset request is one press from the only screen a signed-out user can reach
        (S2, S13). Its form never says whether the address exists, and a server with no
        email sender says so instead of pretending it sent a link.
      */}
      <AuthSwitchLink
        href="/forgot-password"
        prompt="Forgot your password?"
        label="Reset it"
      />

      <AuthSwitchLink
        href="/sign-up"
        prompt="No account yet?"
        label="Create one"
      />
    </ScreenContainer.Scroll>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  /**
   * Where Google's button is drawn. It has to hold the height Google's button will take, so
   * the form does not jump when the script arrives; nothing is rendered into it while the
   * build has no client ID, because the container itself is behind `available`.
   */
  googleControl: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: layout.minInteractiveTarget,
  },
});
