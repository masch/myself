import {
  AppBottomSheetModal,
  AppButton,
  ChipButton,
  ScreenContainer,
  NativeFieldGroup,
  NativeListItem,
  NativeSwitch,
  NativePicker,
  ThemedText,
} from "@/components";

import { useLocale } from "@/context/locale-context";
import { useSession } from "@/context/session-context";
import { runSignOutSequence } from "@/features/auth/sign-out";
import { LOCALES, type Locale } from "@/i18n/locale";
import { resetDatabase } from "@/infrastructure/persistence/database";
import { isLocalDbDisabled } from "@/infrastructure/persistence/local-db-mode";
import {
  colors,
  fontSizes,
  fontWeights,
  letterSpacings,
  lineHeights,
  typography,
} from "@/theme";
import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useSQLiteContext, type SQLiteDatabase } from "expo-sqlite";
import { useEffect, useState } from "react";
import { Alert, Platform, StyleSheet, View } from "react-native";

// Only import @expo/ui on platforms that fully support it without Compose SlotView crashes
import {
  BottomSheet,
  Column,
  Button as ExpoButton,
  Picker as ExpoPicker,
  Slider as ExpoSlider,
  Switch as ExpoSwitch,
  Text as ExpoText,
  FieldGroup,
  Host,
  ListItem,
} from "@expo/ui";

const THEMES = [
  { id: "system", label: "System Auto" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

/**
 * How each language names itself, in that language (S4).
 *
 * A language is never translated: "English" and "Español" read the same whichever one is in
 * use, so a person who cannot read the current language can still find their own. This is the
 * only place the names live; the list itself is the store's (below).
 */
const LANGUAGE_NAMES: Record<Locale, string> = {
  en: "English",
  es: "Español",
};

/**
 * The languages the selector offers, derived from the store's own list (S4).
 *
 * Derived rather than written out, because two hand-kept lists is how the picker ended up
 * offering a language the store could not hold: this one cannot disagree with the type or with
 * what the provider renders.
 */
const LANGUAGES: { id: Locale; label: string }[] = LOCALES.map((id) => ({
  id,
  label: LANGUAGE_NAMES[id],
}));

/**
 * What the screen says about the sign-out control itself.
 *
 * The screen asks for the sign-out and reports the local failure; what happened on the server
 * side is the provider's fact (`signOutProblem`) and it is the root layout that says so (S5).
 * It used to be local state here, which is exactly what S5 forbids: on native the identity goes
 * with the token, the gate closes this screen, and the notice went with it. The retry the
 * notice offers is this same sign-out, so pressing this control again is the same retry.
 *
 * Because they are the same transition there is only one of it at a time (R1-003): the
 * provider's `isSigningOut` is true while either control has a sign-out open, and this screen
 * refuses a press while it is. A second press would ask the service a second time and drop the
 * query cache a second time, and its outcome would race the one the first press is waiting for.
 */
/**
 * The one thing on this screen that needs the local database.
 *
 * A tab running without it (`local-db-mode.ts`) still shows Perfil — a producer's bar has
 * only three destinations and this is one — so the database is resolved by this child and
 * not by the screen: outside the provider `useSQLiteContext` throws.
 */
function DatabaseHandleBridge({
  onReady,
}: {
  onReady: (db: SQLiteDatabase) => void;
}) {
  const db = useSQLiteContext();

  useEffect(() => {
    onReady(db);
  }, [db, onReady]);

  return null;
}

function SettingsScreen() {
  // Null in a tab without the local database, which is why the reset action disappears
  // there: there is nothing local to erase.
  const [db, setDb] = useState<SQLiteDatabase | null>(null);
  const queryClient = useQueryClient();
  const router = useRouter();
  const { user, signOut, isSigningOut: isSignOutInFlight } = useSession();

  // The language is not this screen's to own (S2, S4): the provider holds it, the selector
  // sets it, and setting it stores the choice so the next launch reads it back.
  const { locale, setLocale } = useLocale();

  // State for controls
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [biometricsEnabled, setBiometricsEnabled] = useState(false);
  const [analyticsEnabled, setAnalyticsEnabled] = useState(true);
  const [volume, setVolume] = useState(0.75);
  const [selectedTheme, setSelectedTheme] = useState<string>("system");
  const [isAboutSheetOpen, setIsAboutSheetOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  /**
   * Sign out (S13, S3): clears the stored token, drops the session state, and the root
   * gate then sends this client back to the sign-in screen on its own. The device
   * database is untouched — local rows stay on the device, and the seeded profiles
   * stay in the `user` table even though no UI path reaches them any more.
   *
   * The query cache is cleared by `runSignOutSequence`, as the last step of the same run
   * (T6c `m2`): it used to be cleared after `await signOut()`, so a sign-out that
   * rejected skipped it and left the previous identity's server state in memory.
   *
   * Since T2 the outcome also says what the server did. When the revoke never reached it the
   * session is still live — on the web the cookie is the session and nothing local can clear
   * it — and the person has to be told. Since T3 (`S5`) that notice is the layout's rather than
   * this screen's: the provider keeps the outcome, so the notice survives this screen being
   * unmounted by the gate, and the retry it offers is this same sign-out.
   *
   * A press while the notice's retry already has a sign-out open is refused instead of started
   * (R1-003): the banner reads the same `isSignOutInFlight`, so the two controls cannot both
   * ask the service and both drop the cache for one transition.
   *
   * The refusal only covers the provider's transition, though: its flag is down while the
   * sequence is still dropping the cache, and that window is inside the sequence. A press that
   * lands there joins the run the notice already has open (`runSignOutSequence`) instead of
   * opening a second one, and it reports nothing: the press that opened the run is reporting the
   * same outcome.
   */
  const handleSignOut = async () => {
    if (isSigningOut || isSignOutInFlight) return;
    setIsSigningOut(true);

    try {
      const run = runSignOutSequence({ signOut, cache: queryClient });
      const outcome = await run.outcome;

      // A joined press is answered with the outcome another press is already reporting, so it
      // must not report it a second time (R1-003).
      if (run.joined) return;

      if (outcome.local === "failed") {
        console.error("Failed to sign out:", outcome.localError);
        Alert.alert("Error", "Could not sign out. Please try again.");
      }

      if (outcome.revoke === "unreachable") {
        // The session may still be active, so nothing here reads as a completed sign-out. The
        // root layout reports it, from the provider's own state (S5).
        console.error(
          "Sign-out did not reach the server, so the session may still be active:",
          outcome.revokeError,
        );
      }

      if (outcome.cache === "partial") {
        // The cache was emptied; what failed is the reset that cancels in-flight refetches
        // first, so a refetch started just before the sign-out may still resolve into it.
        console.error(
          "Sign-out emptied the query cache without cancelling its refetches:",
          outcome.cacheError,
        );
      }
    } finally {
      setIsSigningOut(false);
    }
  };

  /**
   * The label of the Account control. An incomplete sign-out is retried by pressing the same
   * control: the notice above the tree says what is still live and offers its own retry, and
   * both ask this same transition (S5). A sign-out the notice started is open here too, so the
   * control says so and is disabled rather than starting a second one (R1-003).
   */
  const signOutActionLabel =
    isSigningOut || isSignOutInFlight ? "Signing out…" : "Sign out";

  const handleResetDatabase = () => {
    if (!db) {
      return;
    }

    const executeReset = async () => {
      try {
        setIsResetting(true);
        await resetDatabase(db);
        await queryClient.resetQueries();
        queryClient.clear();

        if (Platform.OS === "web") {
          window.alert("Local database reset successfully.");
        } else {
          Alert.alert("Success", "Local database reset successfully.");
        }
      } catch (error) {
        console.error("Failed to reset database:", error);
        if (Platform.OS === "web") {
          window.alert("Failed to reset database. Please check console logs.");
        } else {
          Alert.alert("Error", "Failed to reset database.");
        }
      } finally {
        setIsResetting(false);
      }
    };

    if (Platform.OS === "web") {
      if (
        window.confirm(
          "Are you sure you want to reset the local database? All local reflections, logs, and custom profiles will be erased and default seeds restored.",
        )
      ) {
        void executeReset();
      }
    } else {
      Alert.alert(
        "Reset Local Database",
        "Are you sure you want to reset the database? All local reflections, logs, and custom profiles will be erased and default seeds restored.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Reset Database",
            style: "destructive",
            onPress: () => void executeReset(),
          },
        ],
      );
    }
  };

  // -------------------------------------------------------------------------
  // iOS & Web: Native SwiftUI / @expo/ui Experience
  // -------------------------------------------------------------------------
  if (Platform.OS !== "android") {
    return (
      <ScreenContainer.Tab>
        {/* The bridge is mounted in *both* branches: it was inside the Android return, so
            `db` stayed null on web and iOS and the reset control disappeared from every
            normal tab there (independent verification, blocker). */}
        {isLocalDbDisabled() ? null : <DatabaseHandleBridge onReady={setDb} />}
        <Host style={{ flex: 1 }}>
          <FieldGroup>
            {/* Account Section: the session, not a device-local profile switcher */}
            <FieldGroup.Section title="Account">
              <ListItem
                leading={
                  <Image
                    source="sf:person.crop.circle.fill"
                    style={[styles.icon, { tintColor: colors.systemBlue }]}
                  />
                }
                supportingText={user?.email ?? "No email"}
              >
                {user?.name ?? "No user"}
              </ListItem>

              <ListItem
                leading={
                  <Image
                    source="sf:rectangle.portrait.and.arrow.right.fill"
                    style={[styles.icon, { tintColor: colors.systemRed }]}
                  />
                }
                supportingText="Clears the session stored on this device"
                onPress={handleSignOut}
              >
                {signOutActionLabel}
              </ListItem>
            </FieldGroup.Section>

            {/* Preferences Section */}
            <FieldGroup.Section title="Preferences">
              <ListItem
                leading={
                  <Image
                    source="sf:bell.fill"
                    style={[styles.icon, { tintColor: colors.systemRed }]}
                  />
                }
                trailing={
                  <ExpoSwitch
                    value={notificationsEnabled}
                    onValueChange={setNotificationsEnabled}
                  />
                }
              >
                Push Notifications
              </ListItem>

              <ListItem
                leading={
                  <Image
                    source="sf:faceid"
                    style={[styles.icon, { tintColor: colors.systemGreen }]}
                  />
                }
                trailing={
                  <ExpoSwitch
                    value={biometricsEnabled}
                    onValueChange={setBiometricsEnabled}
                  />
                }
              >
                Face ID / Biometrics
              </ListItem>

              <ListItem
                leading={
                  <Image
                    source="sf:globe"
                    style={[styles.icon, { tintColor: colors.systemBlue }]}
                  />
                }
                trailing={
                  // The choice is stored with `expo-sqlite/kv-store`, whose own database
                  // cannot be opened in a tab that gave the local database up, so the
                  // control is not offered there instead of promising a preference that
                  // would not survive the next launch.
                  isLocalDbDisabled() ? (
                    <ThemedText variant="body" color={colors.secondaryLabel}>
                      {LANGUAGES.find((language) => language.id === locale)
                        ?.label ?? locale}
                    </ThemedText>
                  ) : (
                    <ExpoPicker
                      selectedValue={locale}
                      onValueChange={(val) => void setLocale(val as Locale)}
                      appearance="menu"
                    >
                      {LANGUAGES.map((language) => (
                        <ExpoPicker.Item
                          key={language.id}
                          label={language.label}
                          value={language.id}
                        />
                      ))}
                    </ExpoPicker>
                  )
                }
                supportingText={
                  isLocalDbDisabled()
                    ? "This tab runs without local storage, so the language cannot be changed here."
                    : undefined
                }
              >
                Language
              </ListItem>
            </FieldGroup.Section>

            {/* Appearance Section */}
            <FieldGroup.Section title="Appearance">
              <ListItem
                leading={
                  <Image
                    source="sf:paintbrush.fill"
                    style={[styles.icon, { tintColor: colors.systemPurple }]}
                  />
                }
                trailing={
                  <ExpoPicker
                    selectedValue={selectedTheme}
                    onValueChange={(val) => setSelectedTheme(val as string)}
                    appearance="menu"
                  >
                    <ExpoPicker.Item label="System Auto" value="system" />
                    <ExpoPicker.Item label="Light" value="light" />
                    <ExpoPicker.Item label="Dark" value="dark" />
                  </ExpoPicker>
                }
              >
                Theme
              </ListItem>

              <ListItem
                leading={
                  <Image
                    source="sf:speaker.wave.2.fill"
                    style={[styles.icon, { tintColor: colors.systemOrange }]}
                  />
                }
                supportingText={`Sound volume: ${Math.round(volume * 100)}%`}
              >
                <ExpoSlider
                  value={volume}
                  onValueChange={setVolume}
                  min={0}
                  max={1}
                />
              </ListItem>
            </FieldGroup.Section>

            {/* Privacy & Diagnostics */}
            <FieldGroup.Section title="Privacy & Diagnostics">
              <ListItem
                leading={
                  <Image
                    source="sf:hand.raised.fill"
                    style={[styles.icon, { tintColor: colors.systemOrange }]}
                  />
                }
                trailing={
                  <ExpoSwitch
                    value={analyticsEnabled}
                    onValueChange={setAnalyticsEnabled}
                  />
                }
              >
                Share Analytics
              </ListItem>

              <ListItem
                leading={
                  <Image
                    source="sf:info.circle.fill"
                    style={[styles.icon, { tintColor: colors.systemGray }]}
                  />
                }
                onPress={() => setIsAboutSheetOpen(true)}
              >
                About Myself App
              </ListItem>
            </FieldGroup.Section>

            {/* Developer & Design System */}
            <FieldGroup.Section title="Developer & Design System">
              <ListItem
                leading={
                  <Image
                    source="sf:paintpalette.fill"
                    style={[styles.icon, { tintColor: colors.systemBlue }]}
                  />
                }
                supportingText="Living catalog of tokens, primitives, and controls"
                onPress={() => router.push("/dev-showcase")}
              >
                Design System Showcase
              </ListItem>
            </FieldGroup.Section>

            {/* Database & Storage */}
            {db ? (
              <FieldGroup.Section title="Database & Storage">
                <ListItem
                  leading={
                    <Image
                      source="sf:trash.fill"
                      style={[styles.icon, { tintColor: colors.systemRed }]}
                    />
                  }
                  supportingText="Erases all local data and restores default seed data"
                  onPress={handleResetDatabase}
                >
                  Reset Local Database
                </ListItem>
              </FieldGroup.Section>
            ) : null}
          </FieldGroup>

          {/* Native BottomSheet for About Modal */}
          <BottomSheet
            isPresented={isAboutSheetOpen}
            onDismiss={() => setIsAboutSheetOpen(false)}
            snapPoints={["half"]}
          >
            <Column>
              <ExpoText>Myself App - Version 1.0.0</ExpoText>
              <ExpoText>
                Local-first SQLite database with pre-meditation reading
                passages, multi-moment timer, and native @expo/ui controls.
              </ExpoText>
              <ExpoButton onPress={() => setIsAboutSheetOpen(false)}>
                Done
              </ExpoButton>
            </Column>
          </BottomSheet>
        </Host>
      </ScreenContainer.Tab>
    );
  }

  // -------------------------------------------------------------------------
  // Android: High-Performance, Crash-Free Native System UI
  // -------------------------------------------------------------------------
  return (
    <ScreenContainer.Scroll>
      {isLocalDbDisabled() ? null : <DatabaseHandleBridge onReady={setDb} />}
      {/* 1. Account Section */}
      <View style={styles.section}>
        <ThemedText
          variant="caption1"
          color={colors.secondaryLabel}
          style={styles.sectionTitle}
        >
          ACCOUNT
        </ThemedText>
        <View
          style={[
            styles.card,
            { backgroundColor: colors.secondarySystemBackground },
          ]}
        >
          <View style={styles.row}>
            <Image
              source="sf:person.crop.circle.fill"
              style={[styles.rowIcon, { tintColor: colors.systemBlue }]}
            />
            <View style={styles.rowContent}>
              <ThemedText variant="body" style={styles.rowTitle}>
                {user?.name ?? "No user"}
              </ThemedText>
              <ThemedText
                variant="caption1"
                color={colors.secondaryLabel}
                style={styles.rowSubtitle}
              >
                {user?.email ?? "No email"}
              </ThemedText>
            </View>
          </View>

          <View style={styles.divider} />
          <View style={styles.actionRow}>
            {/* Sign-out replaces the device-local profile switcher (S13). The seeded
                profiles and their rows stay in the local database; no UI path reaches
                them any more, which is recorded in L27.

                A sign-out the server did not end is reported above the tree, by the root
                layout, and its retry is this same press (S5): this screen is unmounted on
                native when the identity goes, so it cannot be the one that says it. */}
            <ChipButton
              title={signOutActionLabel}
              icon="sf:rectangle.portrait.and.arrow.right.fill"
              variant="destructive"
              disabled={isSigningOut || isSignOutInFlight}
              onPress={handleSignOut}
            />
          </View>
        </View>
      </View>

      {/* 2. Preferences Section */}
      <NativeFieldGroup.Section title="Preferences" style={styles.section}>
        <NativeListItem
          leading={
            <Image
              source="sf:bell.fill"
              style={[styles.rowIcon, { tintColor: colors.systemRed }]}
            />
          }
          supportingText="Daily reminder for meditation practice"
          trailing={
            <NativeSwitch
              value={notificationsEnabled}
              onValueChange={setNotificationsEnabled}
              accessibilityLabel="Push Notifications"
            />
          }
        >
          Push Notifications
        </NativeListItem>

        <NativeListItem
          leading={
            <Image
              source="sf:faceid"
              style={[styles.rowIcon, { tintColor: colors.systemGreen }]}
            />
          }
          supportingText="Protect personal journals and reflections"
          trailing={
            <NativeSwitch
              value={biometricsEnabled}
              onValueChange={setBiometricsEnabled}
              accessibilityLabel="Biometrics / Face ID"
            />
          }
        >
          Biometrics / Face ID
        </NativeListItem>

        <NativeListItem
          leading={
            <Image
              source="sf:globe"
              style={[styles.rowIcon, { tintColor: colors.systemBlue }]}
            />
          }
          trailing={
            <NativePicker
              value={locale}
              onValueChange={(val) => void setLocale(val)}
              options={LANGUAGES.map((l) => ({ label: l.label, value: l.id }))}
            />
          }
        >
          Language
        </NativeListItem>
      </NativeFieldGroup.Section>

      {/* 3. Appearance Section */}
      <NativeFieldGroup.Section title="Appearance" style={styles.section}>
        <NativeListItem
          leading={
            <Image
              source="sf:paintbrush.fill"
              style={[styles.rowIcon, { tintColor: colors.systemPurple }]}
            />
          }
          trailing={
            <NativePicker
              value={selectedTheme}
              onValueChange={setSelectedTheme}
              options={THEMES.map((t) => ({ label: t.label, value: t.id }))}
            />
          }
        >
          Theme
        </NativeListItem>
      </NativeFieldGroup.Section>

      {/* 4. Privacy & Info */}
      <NativeFieldGroup.Section title="Privacy & Info" style={styles.section}>
        <NativeListItem
          leading={
            <Image
              source="sf:hand.raised.fill"
              style={[styles.rowIcon, { tintColor: colors.systemOrange }]}
            />
          }
          supportingText="Help improve meditation features"
          trailing={
            <NativeSwitch
              value={analyticsEnabled}
              onValueChange={setAnalyticsEnabled}
              accessibilityLabel="Share Analytics"
            />
          }
        >
          Share Analytics
        </NativeListItem>

        <NativeListItem
          leading={
            <Image
              source="sf:info.circle.fill"
              style={[styles.rowIcon, { tintColor: colors.systemGray }]}
            />
          }
          supportingText="Version 1.0.0 (Expo SDK 57)"
          trailing={
            <ChipButton
              title="Details"
              variant="secondary"
              onPress={() => setIsAboutSheetOpen(true)}
            />
          }
        >
          About Myself App
        </NativeListItem>
      </NativeFieldGroup.Section>

      {/* Developer & Design System */}
      <NativeFieldGroup.Section
        title="Developer & Design System"
        style={styles.section}
      >
        <NativeListItem
          leading={
            <Image
              source="sf:paintpalette.fill"
              style={[styles.rowIcon, { tintColor: colors.systemBlue }]}
            />
          }
          supportingText="Living catalog of tokens, primitives, and controls"
          trailing={
            <ChipButton
              title="Open"
              variant="secondary"
              onPress={() => router.push("/dev-showcase")}
            />
          }
          onPress={() => router.push("/dev-showcase")}
        >
          Design System Showcase
        </NativeListItem>
      </NativeFieldGroup.Section>

      {/* 5. Database & Storage */}
      {db ? (
        <NativeFieldGroup.Section
          title="Database & Storage"
          style={styles.section}
        >
          <NativeListItem
            leading={
              <Image
                source="sf:trash.fill"
                style={[styles.rowIcon, { tintColor: colors.systemRed }]}
              />
            }
            supportingText="Erases all local data and restores default seeds"
            trailing={
              <ChipButton
                title={isResetting ? "Resetting..." : "Reset"}
                variant="destructive"
                disabled={isResetting}
                onPress={handleResetDatabase}
              />
            }
          >
            Reset Local Database
          </NativeListItem>
        </NativeFieldGroup.Section>
      ) : null}

      {/* Modal for About (Android / Web) */}
      <AppBottomSheetModal.Scroll
        visible={isAboutSheetOpen}
        onClose={() => setIsAboutSheetOpen(false)}
        maxWidth={460}
      >
        <View style={styles.aboutModalCard}>
          <Image
            source="sf:app.badge.checkmark.fill"
            style={[styles.aboutIcon, { tintColor: colors.systemBlue }]}
          />
          <ThemedText variant="headline" style={styles.aboutTitle}>
            Myself App
          </ThemedText>
          <ThemedText
            variant="caption1"
            color={colors.secondaryLabel}
            style={styles.aboutVersion}
          >
            Version 1.0.0 (Expo SDK 57)
          </ThemedText>
          <ThemedText
            variant="body"
            color={colors.secondaryLabel}
            style={styles.aboutDescription}
          >
            Local-first SQLite database with pre-meditation reading passages,
            multi-moment practice timer, and clean atomic design.
          </ThemedText>

          <View style={{ width: "100%", marginTop: 16 }}>
            <AppButton
              title="Close"
              variant="secondary"
              onPress={() => setIsAboutSheetOpen(false)}
            />
          </View>
        </View>
      </AppBottomSheetModal.Scroll>
    </ScreenContainer.Scroll>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  icon: {
    width: 24,
    height: 24,
  },
  section: {
    gap: 8,
  },
  sectionTitle: {
    fontSize: typography.caption1.fontSize,
    fontWeight: fontWeights.semibold,
    letterSpacing: letterSpacings.sectionTitle,
    paddingHorizontal: 4,
  },
  card: {
    borderRadius: 16,
    paddingVertical: 4,
    paddingHorizontal: 16,
    borderCurve: "continuous",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    gap: 12,
  },
  rowIcon: {
    width: 24,
    height: 24,
  },
  rowContent: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: fontSizes.lg,
    fontWeight: fontWeights.medium,
  },
  rowSubtitle: {
    fontSize: fontSizes.sm,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.systemGray20,
    marginLeft: 36,
  },
  actionRow: {
    paddingVertical: 10,
    paddingLeft: 36,
  },
  aboutModalCard: {
    alignItems: "center",
    paddingVertical: 28,
  },
  aboutIcon: {
    width: 48,
    height: 48,
  },
  aboutTitle: {
    fontSize: typography.title2.fontSize,
    fontWeight: fontWeights.bold,
    marginTop: 8,
  },
  aboutVersion: {
    fontSize: fontSizes.sm,
    marginTop: 2,
  },
  aboutDescription: {
    fontSize: fontSizes.md,
    textAlign: "center",
    lineHeight: lineHeights.lg,
    marginTop: 8,
  },
});

/**
 * The tab's route: this screen offers the local database's reset, when there is one.
 *
 * It renders in both worlds now: with the provider it resolves the handle through
 * `DatabaseHandleBridge` and offers the reset, and in a tab that gave the database up
 * (`local-db-mode.ts`) the bridge is not mounted, so the control is absent instead of
 * throwing (S7).
 */
export default function SettingsRoute() {
  return <SettingsScreen />;
}
