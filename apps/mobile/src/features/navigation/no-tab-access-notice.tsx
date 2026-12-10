import { EmptyState } from "@/components";
import { colors, spacing } from "@/theme";

/**
 * Shown instead of the tab bar when the signed-in session's role matches no tab.
 *
 * Expo Router cannot register a navigator with zero tabs: every trigger being `hidden`
 * leaves the navigator without routes and crashes on the first render. A role the
 * catalogue does not know is therefore handled as its own state, by naming the reason
 * instead of throwing.
 *
 * No product path reaches this: a sign-up writes `producer`, and the seed writes `user`,
 * `admin` or `producer`, all of which match at least the settings tab. A row edited by
 * hand, or a role added to the catalogue before a tab allows it, is what it catches.
 */
export function NoTabAccessNotice() {
  return (
    <EmptyState
      testID="no-tab-access-notice"
      icon="sf:lock.fill"
      iconColor={colors.systemOrange}
      iconSize={48}
      title="Tu cuenta no tiene acceso a ninguna sección"
      description="El rol de esta cuenta no habilita ninguna pestaña. Pedile a quien administra la app que revise los permisos de tu cuenta y volvé a entrar."
      style={{
        flex: 1,
        backgroundColor: colors.systemBackground,
        padding: spacing.xl,
        justifyContent: "center",
      }}
    />
  );
}
