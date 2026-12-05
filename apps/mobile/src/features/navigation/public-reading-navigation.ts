/**
 * The navigation surface the public reading route uses (T7).
 *
 * Re-exported from `expo-router` so the screen's test can supply it, the same seam
 * `features/navigation/home-navigation` and `features/readings/readings-navigation` provide
 * per screen: importing a route file's real `expo-router` in a test run is what those seams
 * exist to avoid, and one seam per screen is what keeps replacing one screen's navigation
 * from changing another's.
 *
 * `useLocalSearchParams` is here because a dynamic route reads its value, not its name: the
 * file says `reading/[id]`, the address carries `reading/b000…`.
 */
export { router, useLocalSearchParams } from "expo-router";
