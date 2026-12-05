import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/locale";
import { localeStorage, type LocaleStorage } from "@/i18n/locale-store";

/**
 * The one owner of "which language is the app being read in" (S2, S3, S5).
 *
 * It holds three facts and nothing else: the language (`locale`), whether storage has
 * answered yet (`isHydrated`), and the transition that changes the language (`setLocale`,
 * which writes the choice so the next launch reads it). Screens never own a language: the
 * selector sets it here, every surface reads it here, and the dictionary for the current
 * language is `dictionaryFor(locale)`.
 *
 * `isHydrated` is separate from `locale` because the default is not the answer yet: the
 * app renders from the default (Spanish, S3) until storage answers, and the root layout
 * shows a full-screen placeholder for that one moment instead of rendering a sentence in a
 * language the stored preference may contradict (S5). Without it the auth screens — which
 * render before a session is restored — would flash Spanish at a person who chose English
 * on every launch.
 *
 * It is mounted above the session provider on purpose: the auth screens are rendered on the
 * signed-out branch of the session gate, so a language chosen here is already the language
 * those screens read.
 */
export interface LocaleContextValue {
  /** The language every surface renders right now. */
  locale: Locale;
  /**
   * Changes the language and stores it (S5).
   *
   * The new language applies immediately — awaiting this promise is about the write, not
   * about the screen — and a storage that refuses the write is a preference this device
   * cannot keep, not a reason to refuse the choice: the app keeps rendering the language
   * the person picked, for as long as the process lives.
   */
  setLocale: (locale: Locale) => Promise<void>;
  /**
   * True once the stored preference has been read (or reading it failed).
   *
   * Only then is `locale` the answer a surface may render.
   */
  isHydrated: boolean;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

export interface LocaleProviderProps {
  // Optional, like every React component's children: a caller may build the element with
  // `createElement(provider, props, child)` instead of passing them among the props.
  children?: ReactNode;
  /** Test seam: where the stored preference lives, defaulting to the app's key-value store. */
  storage?: LocaleStorage;
}

export function LocaleProvider({
  children,
  storage = localeStorage,
}: LocaleProviderProps) {
  const [locale, setLocaleState] = useState<Locale>(DEFAULT_LOCALE);
  const [isHydrated, setIsHydrated] = useState(false);
  // A read that settles after unmount must not write state; the flag covers both writes
  // the hydration below makes.
  const isActive = useRef(true);

  useEffect(() => {
    isActive.current = true;

    void storage.read().then(
      (stored) => {
        if (!isActive.current) return;
        // No stored preference means the constant is already what is rendered (S3); a
        // stored one replaces it before anything was rendered in it.
        if (stored) setLocaleState(stored);
        setIsHydrated(true);
      },
      (error: unknown) => {
        // Storage refusing to answer is not a language decision: the app opens in its
        // default instead of staying gated on a read that will never settle.
        console.warn("[locale] Failed to read the stored language:", error);
        if (!isActive.current) return;
        setIsHydrated(true);
      },
    );

    return () => {
      isActive.current = false;
    };
  }, [storage]);

  const setLocale = useCallback(
    async (next: Locale) => {
      // The choice is applied first and unconditionally: the selector's answer must be the
      // language on screen whether or not the device can keep it for the next launch.
      setLocaleState(next);

      try {
        await storage.write(next);
      } catch (error) {
        // Not rethrown: every surface that offers the selector would have to catch it, and
        // the one thing it could do with the failure is what already happened here.
        console.warn("[locale] Failed to store the chosen language:", error);
      }
    },
    [storage],
  );

  const value = useMemo<LocaleContextValue>(
    () => ({ locale, setLocale, isHydrated }),
    [locale, setLocale, isHydrated],
  );

  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

export function useLocale(): LocaleContextValue {
  const context = useContext(LocaleContext);
  if (!context) {
    throw new Error("useLocale must be used within a LocaleProvider");
  }
  return context;
}
