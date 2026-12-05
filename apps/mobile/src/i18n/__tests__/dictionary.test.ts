import { describe, expect, it } from "bun:test";
import {
  dictionaryFor,
  dictionaries,
  en,
  es,
  type Dictionary,
} from "../dictionary";
import { DEFAULT_LOCALE, LOCALES, type Locale } from "../locale";

/**
 * Both dictionaries are complete, and they are the same dictionary (S2, S6).
 *
 * The type already makes `en` a mirror of `es`, so a missing key is a compile error. This
 * file is the runtime half: it walks the real objects, so a key that is present but empty,
 * a language that quietly grew an extra key, or an interpolation function that ignores its
 * argument fails here instead of at the first Spanish-only screen.
 */

/** One flat `path -> value` map, so two nested dictionaries compare key by key. */
function flatten(node: object, prefix = ""): Map<string, unknown> {
  const leaves = new Map<string, unknown>();

  for (const [key, value] of Object.entries(node)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === "object") {
      for (const [nested, leaf] of flatten(value, path)) {
        leaves.set(nested, leaf);
      }
      continue;
    }
    leaves.set(path, value);
  }

  return leaves;
}

const esLeaves = flatten(es);
const enLeaves = flatten(en);

describe("Auth dictionary", () => {
  it("has exactly the same keys in every language", () => {
    const missingInEnglish = [...esLeaves.keys()].filter(
      (key) => !enLeaves.has(key),
    );
    const extraInEnglish = [...enLeaves.keys()].filter(
      (key) => !esLeaves.has(key),
    );

    expect(missingInEnglish).toEqual([]);
    expect(extraInEnglish).toEqual([]);
  });

  it("leaves no value empty, in either language", () => {
    for (const [language, leaves] of [
      ["es", esLeaves],
      ["en", enLeaves],
    ] as const) {
      const empty = [...leaves.entries()]
        .filter(([, value]) => typeof value === "string" && !value.trim())
        .map(([key]) => `${language}:${key}`);

      expect(empty).toEqual([]);
    }
  });

  it("keeps the same kind of value for a key in both languages", () => {
    for (const [key, value] of esLeaves) {
      if (!enLeaves.has(key)) continue;

      expect({ key, kind: typeof enLeaves.get(key) }).toEqual({
        key,
        kind: typeof value,
      });
    }
  });

  it("makes every interpolated sentence carry the number it is given", () => {
    const interpolated = [...esLeaves.entries()].filter(
      ([, value]) => typeof value === "function",
    );

    // The two password rules are the only sentences with a number in them; a sentence that
    // stops interpolating would render "At least  characters".
    expect(interpolated.length).toBeGreaterThan(0);
    for (const [key, value] of interpolated) {
      const sentence = (value as (input: number) => string)(42);

      expect(sentence).toContain("42");
    }
  });

  it("namespaces every key under the area that reads it", () => {
    const namespaces = new Set(
      [...esLeaves.keys()].map((key) => key.split(".").slice(0, 2).join(".")),
    );

    expect([...namespaces].sort()).toEqual([
      "auth.errors",
      "auth.forgotPassword",
      "auth.resetPassword",
      "auth.sessionGate",
      "auth.signIn",
      "auth.signUp",
      "auth.verifyEmail",
    ]);
  });

  it("answers with the dictionary of the requested language", () => {
    expect(dictionaryFor("en")).toBe(en);
    expect(dictionaryFor("es")).toBe(es);
    expect(Object.keys(dictionaries).sort()).toEqual([...LOCALES].sort());
    expect(DEFAULT_LOCALE).toBe("es");
  });

  it("defaults every missing key to Spanish, never to an English fallback", () => {
    // `Record<Locale, Dictionary>` is typed, so this is about the guard, not the type: a
    // locale read back from storage must not be able to answer with nothing.
    const unknownLocale = "fr" as Locale;

    expect(dictionaryFor(unknownLocale)).toBe(es);
  });

  it("keeps the English side word-for-word what the screens used to say", () => {
    // A sample of the literals these keys replace, taken from the screens themselves. The
    // point is not coverage — the key parity test is — but that the English side was moved
    // and not reworded: a translation is what changes `es`, never `en`.
    const english: Dictionary = en;

    expect(english.auth.signIn.title).toBe("Sign in");
    expect(english.auth.signIn.subtitle).toBe(
      "Use your email and password to continue.",
    );
    expect(english.auth.signUp.passwordPlaceholder(8)).toBe(
      "At least 8 characters",
    );
    expect(english.auth.forgotPassword.sent).toBe(
      "If an account exists for that address, we have emailed a link to choose a new password. The link expires in an hour.",
    );
    expect(english.auth.resetPassword.missingTokenTitle).toBe(
      "This reset link is incomplete",
    );
    expect(english.auth.verifyEmail.failedTitle).toBe("Verification failed");
    expect(english.auth.sessionGate.retry).toBe("Try again");
    expect(english.auth.errors.invalidCredentials).toBe(
      "Email or password is incorrect.",
    );
    // The Google refusals that give advice, each word for word the sentence the port
    // writes: the English side records what the platform refused to do, and the *kind*
    // (not the sentence) is what picks the line (S1, S7).
    expect(english.auth.errors.googleNotShown).toBe(
      "This browser could not show the Google sign-in window. Allow third-party sign-in, or use your email and password.",
    );
    expect(english.auth.errors.googleCouldNotLoad).toBe(
      "Google sign-in could not be loaded. Check your connection and try again.",
    );
    expect(english.auth.errors.googleCancelled).toBe(
      "The Google sign-in window was closed before it finished. Try again, or use your email and password.",
    );
    expect(english.auth.errors.passwordTooLong(128)).toBe(
      "Password must be at most 128 characters.",
    );
    // The three form rules the client edge words, verbatim as the shared schema and the
    // sign-in rule already said them (S8: translating rewrites `es`, never `en`).
    expect(english.auth.errors.nameRequired).toBe("User name is required");
    expect(english.auth.errors.passwordRequired).toBe("Password is required");
    expect(english.auth.errors.passwordOnlyWhitespace).toBe(
      "Password cannot be only whitespace.",
    );
    // The gate's own copy, and the notice the root layout renders beside it (T5).
    expect(english.auth.sessionGate.loadingTitle).toBe(
      "Restoring your session",
    );
    expect(english.auth.sessionGate.signOutIncomplete).toBe(
      "Your session may still be active: the server could not be reached to end it.",
    );
    expect(english.auth.sessionGate.retrying).toBe("Trying again…");
    expect(english.auth.forgotPassword.headerTitle).toBe("Reset password");
  });

  it("writes the Spanish side in the register the rest of the app uses", () => {
    const spanish: Dictionary = es;

    expect(spanish.auth.signIn.title).toBe("Iniciar sesión");
    expect(spanish.auth.signUp.passwordPlaceholder(8)).toBe(
      "Al menos 8 caracteres",
    );
    expect(spanish.auth.errors.unreachable).toBe(
      "No pudimos conectar con el servidor. Revisá tu conexión y probá de nuevo.",
    );
    // The emptied-value guard above covers every key; this one pins the voseo imperative,
    // which is the register the shipped Spanish copy uses ("Revisá", "Probá", "Elegí").
    expect(spanish.auth.resetPassword.title).toBe("Elegí una contraseña nueva");
    // The form rules that used to reach a Spanish reader in English (S1, T4/T5).
    expect(spanish.auth.errors.nameRequired).toBe("El nombre es obligatorio");
    expect(spanish.auth.errors.passwordRequired).toBe(
      "La contraseña es obligatoria",
    );
    expect(spanish.auth.errors.passwordOnlyWhitespace).toBe(
      "La contraseña no puede tener solo espacios.",
    );
    // The Google refusals: each kind has its own line, because the advice differs — a
    // window the person closed, a browser that could not show one, and a script that never
    // loaded are three different things to try next (S1, S7).
    expect(spanish.auth.errors.googleCancelled).toContain(
      "La ventana de Google se cerró",
    );
    expect(spanish.auth.errors.googleNotShown).toBe(
      "Este navegador no pudo mostrar la ventana de inicio de sesión de Google. Permití el inicio de sesión de terceros o usá tu email y contraseña.",
    );
    expect(spanish.auth.errors.googleCouldNotLoad).toBe(
      "No pudimos cargar el inicio de sesión de Google. Revisá tu conexión y probá de nuevo.",
    );
    expect(spanish.auth.errors.googleUnusable).toContain(
      "No pudimos completar el inicio de sesión con Google",
    );
    // The session gate, which is the copy those auth screens render around (T5).
    expect(spanish.auth.sessionGate.loadingTitle).toBe("Restaurando tu sesión");
    expect(spanish.auth.sessionGate.unavailableTitle).toBe(
      "No pudimos conectar con el servidor",
    );
    expect(spanish.auth.sessionGate.retry).toBe("Reintentar");
    expect(spanish.auth.sessionGate.signInAnyway).toBe(
      "Iniciar sesión igualmente",
    );
    expect(spanish.auth.sessionGate.signOutIncomplete).toBe(
      "Tu sesión puede seguir activa: no pudimos conectar con el servidor para cerrarla.",
    );
    expect(spanish.auth.sessionGate.retrying).toBe("Reintentando…");
    expect(spanish.auth.forgotPassword.headerTitle).toBe(
      "Restablecé tu contraseña",
    );
  });
});
