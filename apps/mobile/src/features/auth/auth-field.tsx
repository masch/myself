import { StyleSheet, View } from "react-native";
import {
  ThemedText,
  ThemedTextInput,
  type ThemedTextInputProps,
} from "@/components";
import { colors, spacing } from "@/theme";

/**
 * One labelled field of an auth form.
 *
 * The label is rendered above the input and passed as `accessibilityLabel`, which is
 * what the repository requires of every form input: a placeholder disappears as soon
 * as the user types, so it cannot be the accessible name.
 */
export interface AuthFieldProps extends ThemedTextInputProps {
  label: string;
  /**
   * The stable suffix of the error element's `testID` (S8).
   *
   * It keeps the suffix the field carried before the copy moved into the dictionary, so
   * translating the visible label never renames the selector a test or an E2E run finds.
   * It is an identifier, not a sentence: the label rendered above the input is `label`.
   */
  errorId: "Email address" | "Password" | "Full name" | "New password";
  error?: string;
}

export function AuthField({
  label,
  errorId,
  error,
  ...inputProps
}: AuthFieldProps) {
  return (
    <View style={styles.field}>
      <ThemedText
        variant="caption1"
        color={colors.secondaryLabel}
        style={styles.label}
      >
        {label}
      </ThemedText>
      <ThemedTextInput accessibilityLabel={label} {...inputProps} />
      {error ? (
        <ThemedText
          variant="caption1"
          color={colors.systemRed}
          testID={`auth-error-${errorId}`}
        >
          {error}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    gap: spacing.xs,
  },
  label: {
    paddingHorizontal: spacing.xs,
  },
});
