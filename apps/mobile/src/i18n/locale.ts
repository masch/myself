/**
 * The two languages the app renders (S4).
 *
 * Deliberately a closed union, not a locale tag: the selector offers exactly English and
 * Español, so a third language is a change to this type and to both dictionaries rather
 * than a string that arrives from somewhere at runtime.
 */
export type Locale = "es" | "en";

/**
 * The language the app renders when nothing was chosen yet (S3).
 *
 * A constant on purpose, not the device locale: the product decision is "Castellano por
 * defecto", and reading the system's language would make the first screen depend on a
 * device setting the user may not know exists. There is no `expo-localization` here for
 * the same reason (L3).
 */
export const DEFAULT_LOCALE: Locale = "es";

/** The languages the selector offers, in the order it offers them (S4). */
export const LOCALES: readonly Locale[] = ["en", "es"];

/**
 * Whether a value read from storage is a language this app knows.
 *
 * Storage answers with whatever it kept — an older build may have written something else —
 * so everything that reads a stored language passes through this before it is rendered.
 */
export function isLocale(value: unknown): value is Locale {
  return value === "es" || value === "en";
}
