import { isLocalDbDisabled } from "@/infrastructure/persistence/local-db-mode";
import { LocalDbFreeRedirect } from "@/infrastructure/persistence/local-db-free-redirect";
import { useCallback } from "react";
import { can } from "@myself/shared";
import { View, StyleSheet } from "react-native";
import { useReadings } from "@/hooks/use-readings";
import { type MeditationReadingWithAuthor } from "@/infrastructure/persistence/database";
import {
  AppButton,
  AppIcon,
  EmptyState,
  IconButton,
  ScreenContainer,
  Card,
  ThemedText,
} from "@/components";
import { ReadingCard } from "@/features/readings/components/reading-card";
import {
  Stack,
  router,
  useFocusEffect,
} from "@/features/readings/readings-navigation";
import { useSession } from "@/context/session-context";
import { confirmDelete } from "@/features/readings/confirm-delete";
import { colors, fontWeights, letterSpacings, spacing } from "@/theme";
import { appErrorHandler } from "@/infrastructure/errors/mobile-error-handler";

function ReadingsScreen() {
  // Curated-content writes need the `curateContent` capability (S6, S20); a session
  // without it gets the catalog read-only instead of buttons the API would answer 403.
  const { user } = useSession();
  const canCurate = can(user?.role, "curateContent");

  const {
    readings,
    isLoading,
    refreshReadings,
    recordRead,
    removeLastRead,
    deleteReading,
  } = useReadings();

  useFocusEffect(
    useCallback(() => {
      refreshReadings().catch((error) => {
        appErrorHandler.handle(error, {
          source: "ReadingsScreen.useFocusEffect",
        });
      });
    }, [refreshReadings]),
  );

  const handleEdit = (reading: MeditationReadingWithAuthor) => {
    router.push({
      pathname: "/reading-modal",
      params: {
        id: reading.id,
        authorId: reading.author_id,
        title: reading.title,
        content: reading.content,
      },
    });
  };

  const handleDelete = (reading: MeditationReadingWithAuthor) => {
    confirmDelete(
      `Are you sure you want to delete this passage by ${reading.author_name}?`,
      () => {
        void deleteReading(reading.id).catch((error) => {
          appErrorHandler.handle(error, {
            source: "ReadingsScreen.handleDelete",
          });
        });
      },
    );
  };

  const unreadReadings = readings.filter((r) => r.times_read === 0);
  const readReadings = readings.filter((r) => r.times_read > 0);
  const totalSessionsCount = readings.reduce((acc, r) => acc + r.times_read, 0);

  return (
    <ScreenContainer.Scroll>
      <Stack.Screen
        options={{
          title: "Meditation Readings",
          headerLargeTitle: true,
          headerShadowVisible: false,
          headerRight: canCurate
            ? () => (
                <IconButton
                  icon="sf:plus"
                  color={colors.systemBlue}
                  size="large"
                  accessibilityLabel="Add new reading"
                  onPress={() => router.push("/reading-modal")}
                />
              )
            : undefined,
        }}
      />

      {/* Hero Stats Card */}
      <Card variant="subdued" padding="lg" style={styles.heroCard}>
        <View style={styles.heroHeaderRow}>
          <AppIcon name="sf:sparkles" size={36} color={colors.systemPurple} />
          <View style={{ flex: 1 }}>
            <ThemedText variant="title2">Pre-Meditation Passages</ThemedText>
            <ThemedText variant="caption1" color={colors.secondaryLabel}>
              {readings.length} philosophical texts • {totalSessionsCount} reads
              recorded
            </ThemedText>
          </View>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statItem}>
            <ThemedText
              variant="title2"
              color={colors.systemBlue}
              style={styles.statNumber}
            >
              {unreadReadings.length}
            </ThemedText>
            <ThemedText variant="caption2" color={colors.secondaryLabel}>
              Unread
            </ThemedText>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <ThemedText
              variant="title2"
              color={colors.systemGreen}
              style={styles.statNumber}
            >
              {readReadings.length}
            </ThemedText>
            <ThemedText variant="caption2" color={colors.secondaryLabel}>
              Read (1+ times)
            </ThemedText>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <ThemedText
              variant="title2"
              color={colors.systemPurple}
              style={styles.statNumber}
            >
              {totalSessionsCount}
            </ThemedText>
            <ThemedText variant="caption2" color={colors.secondaryLabel}>
              Total Logs
            </ThemedText>
          </View>
        </View>

        {canCurate ? (
          <AppButton
            title="Add New Reading"
            icon="sf:plus.circle.fill"
            variant="purple"
            onPress={() => router.push("/reading-modal")}
          />
        ) : null}
      </Card>

      {/* Unread Readings Section */}
      {unreadReadings.length > 0 && (
        <View style={styles.sectionContainer}>
          <ThemedText
            variant="caption1"
            color={colors.secondaryLabel}
            style={styles.sectionTitle}
          >
            NEW REFLECTIONS ({unreadReadings.length})
          </ThemedText>
          {unreadReadings.map((reading) => (
            <ReadingCard
              key={reading.id}
              reading={reading}
              onEdit={handleEdit}
              onDelete={handleDelete}
              onRecordRead={recordRead}
              canEdit={canCurate}
            />
          ))}
        </View>
      )}

      {/* Read Readings Section */}
      {readReadings.length > 0 && (
        <View style={styles.sectionContainer}>
          <ThemedText
            variant="caption1"
            color={colors.secondaryLabel}
            style={styles.sectionTitle}
          >
            READ & REFLECTED ({readReadings.length})
          </ThemedText>
          {readReadings.map((reading) => (
            <ReadingCard
              key={reading.id}
              reading={reading}
              onEdit={handleEdit}
              onDelete={handleDelete}
              onRecordRead={recordRead}
              onUndoRead={removeLastRead}
              canEdit={canCurate}
            />
          ))}
        </View>
      )}

      {/* Empty State */}
      {readings.length === 0 && !isLoading && (
        <EmptyState.Card
          icon="sf:book.closed.fill"
          iconColor={colors.systemPurple}
          iconSize={48}
          title="No Readings Added Yet"
          description="Add inspiring passages and philosophical quotes to read right before meditating."
          style={{ marginTop: spacing.lg - 4 }}
          action={
            canCurate ? (
              <AppButton
                title="Create First Reading"
                variant="purple"
                onPress={() => router.push("/reading-modal")}
              />
            ) : undefined
          }
        />
      )}
    </ScreenContainer.Scroll>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    gap: spacing.md - 2,
  },
  heroHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm + 4,
    paddingBottom: spacing.xs,
  },
  statsRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
    paddingTop: spacing.xs,
  },
  statItem: {
    alignItems: "center",
  },
  statNumber: {
    fontWeight: fontWeights.bold,
  },
  statDivider: {
    width: 1,
    height: 30,
    backgroundColor: colors.separator,
  },

  sectionContainer: {
    gap: spacing.sm + 4,
  },
  sectionTitle: {
    letterSpacing: letterSpacings.sectionTitle,
    paddingHorizontal: spacing.xs,
  },
});

/**
 * The tab's route: this screen reads readings from the local database.
 *
 * The screen is rendered directly: every route is reached beneath `DatabaseGate`, so there
 * is no tree left that could render it without a database (T5).
 */

export default function ReadingsRoute() {
  // Same as practice: the tab bar hides this destination, but a direct address still reaches
  // the body, which reads the local database (review finding, `_layout.tsx:106`).
  return isLocalDbDisabled() ? <LocalDbFreeRedirect /> : <ReadingsScreen />;
}
