/**
 * The navigation surface the home screen uses.
 *
 * Re-exported from `expo-router` so the screen's test can supply it. The test preload mocks
 * `expo-router` with only what the older component tests need (`Color`, `useRouter`,
 * `useLocalSearchParams`), and Bun cannot add a named export to a mocked module namespace
 * another test file already created — so a screen-level test that imports the screen
 * directly cannot resolve `router` or `useFocusEffect`. This module is the seam: the screen
 * imports those two from here, and the test replaces this module.
 *
 * `features/readings/readings-navigation` is the same seam for the readings screen, kept
 * per screen so that replacing one screen's navigation in a test cannot change another's.
 */
export { router, useFocusEffect } from "expo-router";
