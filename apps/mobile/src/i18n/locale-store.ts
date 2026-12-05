import Storage from "expo-sqlite/kv-store";
import { isLocale, type Locale } from "./locale";

/**
 * Where the chosen language is kept between launches (S5).
 *
 * The storage is Expo's key-value store, built on the `expo-sqlite` this app already has
 * (L3): it needs no new dependency, it works on every platform the app targets, and it is
 * not the session token store — a language is a preference, not a secret, so it does not
 * belong in the keychain (AGENTS.md).
 *
 * One key, one language code. It is read at launch before anything renders, which is what
 * makes a saved choice also apply to the auth screens (S5): they render before a session
 * is restored, and they render in the language this file answered with.
 */
export const LOCALE_STORAGE_KEY = "locale";

/** What the provider asks of storage, so a test can hand in its own answer. */
export interface LocaleStorage {
  /** The stored language, or `null` when there is no stored preference to honour. */
  read(): Promise<Locale | null>;
  write(locale: Locale): Promise<void>;
}

export const localeStorage: LocaleStorage = {
  async read() {
    // Whatever the store answers is decoded before it is rendered: an older build, or a
    // hand-edited database, can hold a language this build has no dictionary for, and that
    // is "no preference" (S3), not a render of the unknown value.
    const stored = await Storage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : null;
  },

  async write(locale) {
    await Storage.setItem(LOCALE_STORAGE_KEY, locale);
  },
};
