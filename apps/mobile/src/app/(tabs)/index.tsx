import { useCallback, useEffect } from "react";
import { canSeeScreen, EXCHANGE_UNIT } from "@myself/shared";
import {
  isLocalDbDisabled,
  LOCAL_DB_FREE_ROUTE,
} from "@/infrastructure/persistence/local-db-mode";
import { router, useFocusEffect } from "@/features/navigation/home-navigation";
import { View, StyleSheet, Alert } from "react-native";
import { useTasks } from "@/hooks/use-tasks";
import { type TaskItem } from "@/infrastructure/persistence/database";
import {
  AppButton,
  AppIcon,
  TaskRow,
  ScreenContainer,
  Card,
  ThemedText,
  EmptyState,
} from "@/components";
import { colors, fontWeights, letterSpacings, spacing } from "@/theme";
import { appErrorHandler } from "@/infrastructure/errors/mobile-error-handler";

function HomeScreenBody() {
  const { user, tasks, isLoading, refreshTasks, toggleTask, deleteTask } =
    useTasks();

  useFocusEffect(
    useCallback(() => {
      refreshTasks().catch((error) => {
        appErrorHandler.handle(error, { source: "HomeScreen.useFocusEffect" });
      });
    }, [refreshTasks]),
  );

  const handleToggle = (task: TaskItem) => {
    toggleTask(task.id, !task.is_done).catch((error) => {
      appErrorHandler.handle(error, { source: "HomeScreen.handleToggle" });
    });
  };

  const handleDelete = (task: TaskItem) => {
    Alert.alert(
      "Delete Task",
      `Are you sure you want to delete "${task.title}"?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => deleteTask(task.id),
        },
      ],
    );
  };

  const pendingTasks = tasks.filter((t) => !t.is_done);
  const completedTasks = tasks.filter((t) => !!t.is_done);

  return (
    <ScreenContainer.Scroll>
      {/* Summary Card */}
      <Card variant="subdued" padding="lg" style={styles.heroCard}>
        <View style={styles.userHeaderRow}>
          <AppIcon
            name="sf:person.crop.circle.fill"
            size={44}
            color={colors.systemBlue}
          />
          <View style={{ flex: 1 }}>
            <ThemedText variant="title2">
              {user ? user.name : "Mindful User"}
            </ThemedText>
            <ThemedText variant="caption1" color={colors.secondaryLabel}>
              {user ? user.email : "Local-First Storage Active"}
            </ThemedText>
          </View>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statItem}>
            <ThemedText
              variant="title1"
              color={colors.systemBlue}
              style={styles.statNumber}
            >
              {pendingTasks.length}
            </ThemedText>
            <ThemedText variant="caption2" color={colors.secondaryLabel}>
              Pending
            </ThemedText>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <ThemedText
              variant="title1"
              color={colors.systemGreen}
              style={styles.statNumber}
            >
              {completedTasks.length}
            </ThemedText>
            <ThemedText variant="caption2" color={colors.secondaryLabel}>
              Completed
            </ThemedText>
          </View>
        </View>

        <AppButton
          title="New Task"
          icon="sf:plus.circle.fill"
          variant="primary"
          onPress={() => router.push("/modal")}
        />
      </Card>

      {/* Barter POC Feature Card.

          The gondola is a tab restricted to `admin` and `producer` (T3), so this card is a
          link a plain `user` may not follow: the guard would bounce them back to `/`. It
          therefore asks the matrix the same question the guard and the tab bar ask, and
          appears exactly when the destination is reachable. */}
      {canSeeScreen(user?.role, "barter") && (
        <Card
          variant="elevated"
          padding="md"
          style={{
            backgroundColor: colors.systemGreen12,
            borderColor: colors.systemGreen,
            borderWidth: 1,
            gap: spacing.xs,
          }}
        >
          <ThemedText variant="headline" color={colors.systemGreen}>
            🌾 Góndola de Trueque P2P (POC)
          </ThemedText>
          <ThemedText variant="caption1" color={colors.secondaryLabel}>
            Intercambio directo entre productores con paridad en moneda{" "}
            {EXCHANGE_UNIT}.
          </ThemedText>
          <AppButton
            title="Abrir Góndola de Trueque"
            variant="primary"
            onPress={() => router.push("/barter")}
          />
        </Card>
      )}

      {/* Tasks Section */}
      <View style={styles.tasksSection}>
        {pendingTasks.length > 0 && (
          <View style={styles.groupContainer}>
            <ThemedText
              variant="caption1"
              color={colors.secondaryLabel}
              style={styles.sectionTitle}
            >
              TO DO
            </ThemedText>
            <Card variant="subdued" padding="none">
              {pendingTasks.map((task, index) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  showDivider={index > 0}
                  onToggle={() => handleToggle(task)}
                  onDelete={() => handleDelete(task)}
                />
              ))}
            </Card>
          </View>
        )}

        {completedTasks.length > 0 && (
          <View style={styles.groupContainer}>
            <ThemedText
              variant="caption1"
              color={colors.secondaryLabel}
              style={styles.sectionTitle}
            >
              COMPLETED
            </ThemedText>
            <Card variant="subdued" padding="none">
              {completedTasks.map((task, index) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  showDivider={index > 0}
                  onToggle={() => handleToggle(task)}
                  onDelete={() => handleDelete(task)}
                />
              ))}
            </Card>
          </View>
        )}

        {tasks.length === 0 && !isLoading && (
          <EmptyState.Card
            icon="sf:tray"
            description="No tasks found. Tap 'New Task' to create one."
          />
        )}
      </View>
    </ScreenContainer.Scroll>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    gap: spacing.md,
  },
  userHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm + 4,
  },
  statsRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
  },
  statItem: {
    alignItems: "center",
  },
  statNumber: {
    fontWeight: fontWeights.bold,
  },
  statDivider: {
    width: 1,
    height: 32,
    backgroundColor: colors.separator,
  },

  tasksSection: {
    gap: spacing.lg - 4,
  },
  groupContainer: {
    gap: spacing.sm,
  },
  sectionTitle: {
    letterSpacing: letterSpacings.sectionTitle,
    paddingHorizontal: spacing.xs,
  },
});

/**
 * The tab's route: this screen reads tasks from the local database.
 *
 * A tab opened without the local database has nothing to show here, so it is sent to the
 * one destination that keeps its state off the database (`local-db-mode.ts`). Every other
 * route is reached beneath `DatabaseGate`, so there is no tree left that could render this
 * screen without a database (T5).
 */
function HomeWithoutLocalDb() {
  // `router.replace` through the app's own wrapper, not `<Redirect>`: the wrapper is what
  // the tests and the rest of the screens navigate with.
  useEffect(() => {
    router.replace(LOCAL_DB_FREE_ROUTE);
  }, []);

  return null;
}

export default function HomeRoute() {
  return isLocalDbDisabled() ? <HomeWithoutLocalDb /> : <HomeScreenBody />;
}
