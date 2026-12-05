import "@/infrastructure/crypto/polyfill";
import { Stack, type ErrorBoundaryProps } from "expo-router";

import { AppButton, EmptyState, Spinner, ToastProvider } from "@/components";
import {
  LocalIdentityNotice,
  LocalSessionUser,
  isMirrorPending,
  type LocalMirrorPhase,
} from "@/context/local-session-user";
import { SessionProvider, useSession } from "@/context/session-context";
import {
  appShellScreens,
  deriveSessionGate,
  type AppShellMode,
} from "@/context/session-gate";
import { SignOutIncompleteNotice } from "@/context/sign-out-notice";
import { ScreenAccessGuard } from "@/features/navigation/screen-guard";
import { initDatabase } from "@/infrastructure/persistence/database";
import { isDatabaseInUseError } from "@/infrastructure/persistence/database-open-error";
import { queryClient } from "@/infrastructure/query/query-client";
import { colors, spacing } from "@/theme";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
} from "expo-router/react-navigation";
import { SQLiteProvider, useSQLiteContext } from "expo-sqlite";
import { useCallback, useState } from "react";
import { Platform, StyleSheet, useColorScheme, View } from "react-native";

/**
 * Global Error Boundary for Expo Router.
 * Catches unhandled runtime or database errors and displays a native recovery UI.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <EmptyState
      icon="sf:exclamationmark.triangle.fill"
      iconColor={colors.systemOrange}
      iconSize={48}
      title="Something went wrong"
      description={error.message}
      action={<AppButton title="Try Again" variant="primary" onPress={retry} />}
      style={{
        flex: 1,
        backgroundColor: colors.systemBackground,
        padding: spacing.xl,
        justifyContent: "center",
      }}
    />
  );
}

/**
 * Name of the SQLite database that persists across app launches.
 */
const PERSISTED_DATABASE_NAME = "myself.db";

/**
 * Shown instead of the app when the browser already has the local database open
 * in another tab of this origin.
 *
 * Retrying reloads the tab on purpose: a failed open leaves expo-sqlite's web
 * worker without a usable VFS, and that worker belongs to the library, so a
 * fresh document is the only way to try again once the access handles are free.
 */
function DatabaseInUseScreen() {
  return (
    <EmptyState
      testID="database-in-use-screen"
      icon="sf:info.circle.fill"
      iconColor={colors.systemBlue}
      iconSize={48}
      title="La app ya está abierta en otra pestaña"
      description="La base de datos local se puede usar desde una sola pestaña a la vez. Cerrá la otra pestaña y volvé a intentar."
      action={
        <AppButton
          title="Reintentar"
          variant="primary"
          onPress={() => window.location.reload()}
        />
      }
      style={{
        flex: 1,
        backgroundColor: colors.systemBackground,
        padding: spacing.xl,
        justifyContent: "center",
      }}
    />
  );
}

/**
 * Opens the persisted database and renders the app once it is ready.
 *
 * A web second tab cannot own the database, and that failure used to reach the
 * router error boundary as a crash. It becomes this explanation instead, with a
 * retry; every other open failure keeps going to the error boundary.
 */
function DatabaseGate() {
  const [isInUse, setIsInUse] = useState(false);

  const handleOpenError = useCallback((error: Error) => {
    // The conflict is a web-only failure: it is the text expo-sqlite's web
    // worker prints when OPFS refuses a second access handle. Answering it on
    // native would offer a browser reload the platform does not have.
    if (Platform.OS !== "web" || !isDatabaseInUseError(error)) {
      throw error;
    }

    // `SQLiteProvider` reports the failure from inside its own render, so the
    // update is deferred to the next render instead of changing state while
    // another component renders. That render then drops the provider.
    queueMicrotask(() => setIsInUse(true));
  }, []);

  if (isInUse) {
    return <DatabaseInUseScreen />;
  }

  return (
    <SQLiteProvider
      databaseName={PERSISTED_DATABASE_NAME}
      onInit={initDatabase}
      onError={handleOpenError}
      useSuspense={false}
    >
      <AppNavigation />
    </SQLiteProvider>
  );
}

/**
 * Shown while the stored session is being restored, instead of a sign-in flash.
 *
 * It also covers the one tick between a resolved session and its local mirror settling
 * (T6c `m5`): the tree waits for the mirror, so a write issued immediately after sign-in
 * cannot reach the database before the identity has a local row.
 */
function SessionLoadingScreen() {
  return (
    <EmptyState
      testID="session-loading-screen"
      icon="sf:person.crop.circle.badge.questionmark"
      iconColor={colors.secondaryLabel}
      iconSize={48}
      title="Restoring your session"
      description="One moment…"
      action={<Spinner size="md" label="Loading" />}
      style={styles.gateScreen}
    />
  );
}

/**
 * Shown when the stored session could not be checked (T6c `M1`, `M2`).
 *
 * Offline is not signed out: the token is still stored, so this screen offers a retry and,
 * secondarily, a way into the auth tree for a user who would rather sign in. It is
 * deliberately not a sign-in form — asking a user with a valid session for a password does
 * not work against a server that is not answering.
 */
function SessionUnavailableScreen() {
  const { restoreProblem, retryRestore, signInAnyway } = useSession();

  return (
    <EmptyState
      testID="session-unavailable-screen"
      icon="sf:wifi.exclamationmark"
      iconColor={colors.systemOrange}
      iconSize={48}
      title="Can't reach the server"
      description={
        restoreProblem?.message ??
        "Your session could not be restored. Try again, or sign in again."
      }
      action={
        <View style={styles.gateActions}>
          <AppButton
            title="Try again"
            variant="primary"
            onPress={retryRestore}
          />
          <AppButton
            title="Sign in anyway"
            variant="secondary"
            onPress={signInAnyway}
          />
        </View>
      }
      style={styles.gateScreen}
    />
  );
}

/**
 * Renders the app's route stack with color-scheme theming and shared toast
 * notifications. It deliberately excludes the providers that own the SQLite
 * database: `DatabaseGate` owns that, below this component.
 */
function AppShell({ mode }: { mode: AppShellMode }) {
  const colorScheme = useColorScheme();

  // The guards are what enforce the gate: a screen tree whose guard is false is not
  // registered in the navigator, so an unauthenticated client has no app route to reach
  // and a signed-in one has no auth route to land on. Which branch each mode opens is a
  // named decision (T6c `m3`), never a negation of the signed-out state.
  const { app: showAppScreens, auth: showAuthScreens } = appShellScreens(mode);

  return (
    <ThemeProvider value={colorScheme === "dark" ? DarkTheme : DefaultTheme}>
      <ToastProvider>
        {/*
          The one screen guard (S1, D3): a session on a route its role may not see is moved
          to a screen it may. It is mounted beside the navigator rather than in place of it,
          returns nothing, and only the authenticated tree gets it — the auth screens are the
          branch that creates a session, so there is none to decide with.
        */}
        {mode === "authenticated" ? <ScreenAccessGuard /> : null}
        <Stack
          screenOptions={{
            contentStyle: { backgroundColor: colors.transparent },
          }}
        >
          <Stack.Protected guard={showAuthScreens}>
            <Stack.Screen name="sign-in" options={{ headerShown: false }} />
            <Stack.Screen name="sign-up" options={{ headerShown: false }} />
            <Stack.Screen
              name="forgot-password"
              options={{ headerTitle: "Reset password" }}
            />
          </Stack.Protected>
          <Stack.Protected guard={showAppScreens}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen
              name="modal"
              options={{
                presentation: "modal",
                headerTitle: "New Task",
              }}
            />
            <Stack.Screen
              name="reading-modal"
              options={{
                presentation: "modal",
                headerTitle: "Meditation Reading",
              }}
            />
            <Stack.Screen
              name="dev-showcase"
              options={{
                headerTitle: "Design System",
              }}
            />
            <Stack.Screen
              name="barter-inbox"
              options={{
                headerTitle: "Bandeja de Trueques",
              }}
            />
            <Stack.Screen
              name="barter-trade/[id]"
              options={{
                headerTitle: "Entrega de Trueque",
              }}
            />
            {/*
              The two practice addresses (T4). They are pushed screens, not tabs, but they
              are still screens of the authenticated tree and a visitor with no session may
              not reach them: a file at the root of `app/` that no guard names is registered
              outside every `Stack.Protected`, which is how they were reachable signed out.
              No options here — each route sets its own title, and a screen declaring it twice
              is one place too many to keep true.
            */}
            <Stack.Screen name="meditation" />
            <Stack.Screen name="reflections" />
          </Stack.Protected>
          {/*
            The two deep-link landings belong to neither branch (S2, S13): a user
            following a reset or verification link is usually one who cannot sign in, and a
            signed-in client can receive one too, so neither guard may own them. Being
            registered outside the guards also opens no app route — each screen only
            reports an outcome and offers the way back.

            Their position in this list is load-bearing, not cosmetic. expo-router builds
            the navigator's route names from the declared children in order, and when a
            guarded branch disappears (a sign-in removing the auth branch) React Navigation
            focuses `routeNames[0]`. Declared before the app branch, this pair became first
            and every sign-in landed on the reset screen; declared last, `(tabs)` keeps that
            slot and the pair stays reachable in both states. Pinned by
            `e2e/reading-flow.spec.ts`, which signs in and then uses the app.
          */}
          <Stack.Screen
            name="reset-password"
            options={{ headerShown: false }}
          />
          <Stack.Screen name="verify-email" options={{ headerShown: false }} />
          {/*
            A shared reading (T7), and the third of these landings. A meditation reading is
            curated public content the API already serves without a session, so a link to one
            must open for a visitor and for a signed-in reader alike — neither guarded branch
            can own it. It joins the list last for the reason above: `(tabs)` stays the first
            declared route, which is where a sign-in lands. The screen paints its own header
            because it is also the first screen a person may ever see, with nothing to go back
            to.
          */}
          <Stack.Screen name="reading/[id]" options={{ headerShown: false }} />
        </Stack>
      </ToastProvider>
    </ThemeProvider>
  );
}

/**
 * The root session gate (S13, T6c `M1`/`M2`).
 *
 * Four states, one navigator tree: while the stored session is being restored the app
 * shows a loading surface (never the sign-in form, which would flash at a signed-in user);
 * a resolved session opens the app screens; no session opens only the sign-up and sign-in
 * screens; and a restore that could not answer opens a retry surface that keeps the token.
 * It sits below `SQLiteProvider` on purpose — the database gate still runs first, so a
 * device without a usable database reports that before any session work happens. Every
 * app route is reached beneath both, because there is no shell left that renders one
 * without a session (T5).
 */
function SessionGate() {
  const { user, isLoading, restoreProblem } = useSession();
  const state = deriveSessionGate({ user, isLoading, restoreProblem });

  if (state === "loading") {
    return <SessionLoadingScreen />;
  }

  if (state === "unavailable") {
    return <SessionUnavailableScreen />;
  }

  return <AppShell mode={state} />;
}

/**
 * The tree a signed-in client sees, withheld until the mirror of its identity settles
 * (T6c `m5`).
 *
 * The mirror used to be fire-and-forget: the tree opened in the same commit the write
 * started, so a task or reflection created immediately after sign-in could reach the
 * database before the identity had a local row and fail its foreign key. Waiting for the
 * phase instead keeps the race out of the product, and it waits for the *write*, not for
 * its success: a mirror that failed still opens the tree (`m1`) and shows the notice, so a
 * local ownership problem never locks a signed-in user out of the content that does work.
 */
function SessionTree() {
  const db = useSQLiteContext();
  const { user } = useSession();
  const [mirror, setMirror] = useState<LocalMirrorPhase>({ phase: "none" });
  // A stable handler, not the setter itself: the mirror runs in an effect keyed on this prop,
  // and an identity that changed on every render would restart the write.
  const handleMirror = useCallback(
    (phase: LocalMirrorPhase) => setMirror(phase),
    [],
  );
  const isWaitingForMirror = isMirrorPending(mirror, user);
  const notice =
    !isWaitingForMirror && mirror.phase === "settled" ? mirror.message : null;

  return (
    <View style={styles.appRoot}>
      <LocalSessionUser db={db} onMirror={handleMirror} />
      {isWaitingForMirror ? <SessionLoadingScreen /> : <SessionGate />}
      {notice ? <LocalIdentityNotice message={notice} /> : null}
      {/* The sign-out notice is a sibling of the gate on purpose (S5): the branch it was
          started from may be the one that just closed. */}
      <SignOutIncompleteNotice />
    </View>
  );
}

/**
 * Wraps the app in the session the whole authenticated tree reads (`S13`).
 */
function AppNavigation() {
  return (
    <SessionProvider>
      <SessionTree />
    </SessionProvider>
  );
}

export default function RootLayout() {
  // One tree, always: the database gate, then the session gate, then the navigator.
  //
  // A barter simulation tab used to render the app shell here instead, with no
  // `SessionProvider` and no SQLite providers, because its state syncs through a
  // `BroadcastChannel` and a channel only reaches tabs of one origin — and two tabs of one
  // origin cannot both own the persisted OPFS database (`web-second-tab.spec.ts`). That mode
  // opened every app route to anyone holding a `?producerId=` link, so it was removed (T5):
  // a producer parameter still selects which producer the gondola operates as, but only
  // inside a validated session. The second-tab explanation is untouched — it is the
  // database gate below, a different mechanism.
  return (
    <QueryClientProvider client={queryClient}>
      <DatabaseGate />
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({
  appRoot: {
    flex: 1,
  },
  gateScreen: {
    flex: 1,
    backgroundColor: colors.systemBackground,
    padding: spacing.xl,
    justifyContent: "center",
  },
  gateActions: {
    gap: spacing.sm,
  },
});
