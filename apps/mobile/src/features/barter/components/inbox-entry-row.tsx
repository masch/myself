import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Badge, Card, ThemedText } from "@/components";
import { colors, opacities, spacing } from "@/theme";
import { inboxEntryLabel, inboxEntrySubtitle } from "../inbox-utils";

interface InboxEntryRowProps {
  /** Proposals this producer still owes an answer on. */
  awaitingCount: number;
  onPress: () => void;
}

/**
 * The gondola's way into the trade inbox.
 *
 * A plain button reading "Bandeja de Trueques (1)" made the reader decode two
 * things at once — where it goes and what the number means. As a row it says
 * both: the name on the left, the count that wants attention on the right, and
 * the reason for that count underneath, only when there is one.
 */
export function InboxEntryRow({ awaitingCount, onPress }: InboxEntryRowProps) {
  const pending = inboxEntrySubtitle(awaitingCount);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={inboxEntryLabel(awaitingCount)}
      style={({ pressed }) => (pressed ? styles.pressed : undefined)}
    >
      <Card variant="subdued" style={styles.row}>
        <View style={styles.text}>
          <ThemedText variant="headline" style={styles.title}>
            Bandeja de Trueques
          </ThemedText>
          {pending ? (
            <ThemedText variant="caption1" style={styles.subtitle}>
              {pending}
            </ThemedText>
          ) : null}
        </View>
        {/* `md` rather than `sm` steps the badge text from caption2 to
            caption1, so the count reads as a number; the style override undoes
            the badge's flex-start, which left it riding at the top of a
            two-line row instead of on the row's centre line. */}
        {awaitingCount > 0 ? (
          <Badge
            label={String(awaitingCount)}
            variant="primary"
            size="md"
            style={styles.count}
          />
        ) : null}
        <ThemedText variant="title2" style={styles.chevron}>
          ›
        </ThemedText>
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  pressed: {
    opacity: opacities.pressedSoft,
  },
  text: {
    flex: 1,
  },
  title: {
    color: colors.label,
  },
  count: {
    alignSelf: "center",
  },
  chevron: {
    color: colors.secondaryLabel,
  },
  subtitle: {
    color: colors.secondaryLabel,
    marginTop: spacing.xxs,
  },
});
