import { DEFAULT_LOCALE, type Locale } from "./locale";

/**
 * Every word the auth surfaces say, in the two languages the app ships (S2, S6).
 *
 * One object per language, keyed by screen and area: the screens read `auth.signIn.*` and
 * never own a literal, which is what lets the same sentence be worded once. `en` is the
 * source of truth for the English side — its values are the literals the screens used
 * before this dictionary existed, verbatim — and `es` is the language the app defaults to
 * (S3), written in the voseo register the rest of the app already uses ("Revisá tu
 * conexión", "Probá de nuevo").
 *
 * Values that carry a number are functions instead of templates: the caller passes the
 * constant it already has (`PASSWORD_MIN_LENGTH`), so a rule that changes does not leave a
 * sentence behind saying the old number.
 *
 * `Dictionary` is derived from `es`, so `en` is a compile-time mirror of it and a missing
 * key is a type error; the parity test is the runtime half of the same rule (S6).
 */
export const es = {
  auth: {
    signIn: {
      title: "Iniciar sesión",
      subtitle: "Usá tu email y contraseña para continuar.",
      emailLabel: "Email",
      emailPlaceholder: "vos@ejemplo.com",
      passwordLabel: "Contraseña",
      passwordPlaceholder: "Tu contraseña",
      submit: "Iniciar sesión",
      submitting: "Ingresando…",
      googleSubmit: "Continuar con Google",
      googleSubmitting: "Conectando…",
      forgotPrompt: "¿Olvidaste tu contraseña?",
      forgotAction: "Restablecerla",
      noAccountPrompt: "¿Todavía no tenés cuenta?",
      createAccountAction: "Crear una",
    },
    signUp: {
      title: "Crear cuenta",
      subtitle:
        "Los datos de tu práctica quedan en este dispositivo; la cuenta te identifica ante el servicio de contenidos.",
      nameLabel: "Nombre completo",
      namePlaceholder: "Ada Lovelace",
      emailLabel: "Email",
      emailPlaceholder: "vos@ejemplo.com",
      passwordLabel: "Contraseña",
      passwordPlaceholder: (minLength: number) =>
        `Al menos ${minLength} caracteres`,
      submit: "Crear cuenta",
      submitting: "Creando cuenta…",
      haveAccountPrompt: "¿Ya tenés una cuenta?",
      signInAction: "Iniciar sesión",
    },
    forgotPassword: {
      title: "Restablecé tu contraseña",
      subtitle:
        "Podemos enviarte un enlace por email para elegir una contraseña nueva.",
      emailLabel: "Email",
      emailPlaceholder: "vos@ejemplo.com",
      headerTitle: "Restablecé tu contraseña",
      sent: "Si existe una cuenta para ese email, te enviamos un enlace para elegir una contraseña nueva. El enlace vence en una hora.",
      submit: "Enviar enlace",
      submitting: "Enviando…",
      rememberedPrompt: "¿Ya recordaste tu contraseña?",
      signInAction: "Iniciar sesión",
    },
    resetPassword: {
      missingTokenTitle: "Este enlace de restablecimiento está incompleto",
      missingTokenDescription:
        "Le falta el token que prueba la solicitud, así que no hay nada que restablecer. Pedí un enlace nuevo desde la pantalla de inicio de sesión.",
      completeTitle: "Contraseña cambiada",
      completeDescription:
        "Se cerraron todas las sesiones de tu cuenta. Iniciá sesión con la contraseña nueva para continuar.",
      title: "Elegí una contraseña nueva",
      subtitle:
        "Si iniciás sesión en otro lado, vas a necesitar la contraseña nueva.",
      newPasswordLabel: "Contraseña nueva",
      passwordPlaceholder: (minLength: number) =>
        `Al menos ${minLength} caracteres`,
      submit: "Guardar contraseña nueva",
      submitting: "Guardando…",
      continue: "Continuar",
    },
    verifyEmail: {
      verifiedTitle: "Email verificado",
      verifiedDescription:
        "Tu email está verificado. Podés seguir usando la app.",
      failedTitle: "No pudimos verificar el email",
      continue: "Continuar",
      expiredLink:
        "Ese enlace de verificación venció. Iniciá sesión y pedí un email de verificación nuevo.",
      invalidLink:
        "Ese enlace de verificación ya no es válido: puede haber vencido o haberse usado antes.",
      unverified:
        "No pudimos verificar tu email. Probá de nuevo con el enlace o iniciá sesión y pedí un email de verificación nuevo.",
    },
    sessionGate: {
      loadingTitle: "Restaurando tu sesión",
      loadingDescription: "Un momento…",
      loadingSpinner: "Cargando",
      unavailableTitle: "No pudimos conectar con el servidor",
      unavailableDescription:
        "No pudimos restaurar tu sesión. Probá de nuevo o iniciá sesión igualmente.",
      retry: "Reintentar",
      signInAnyway: "Iniciar sesión igualmente",
      signOutIncomplete:
        "Tu sesión puede seguir activa: no pudimos conectar con el servidor para cerrarla.",
      retrying: "Reintentando…",
    },
    errors: {
      generic: "No pudimos autenticarte. Probá de nuevo.",
      unreachable:
        "No pudimos conectar con el servidor. Revisá tu conexión y probá de nuevo.",
      restoreTimedOut:
        "El servidor no respondió a tiempo. Revisá tu conexión y probá de nuevo.",
      invalidCredentials: "El email o la contraseña son incorrectos.",
      accountExists: "Ya existe una cuenta con este email.",
      oauthLink:
        "Esta cuenta de Google no se puede vincular a una cuenta existente acá. Iniciá sesión con tu email y contraseña.",
      passwordTooShort: (minLength: number) =>
        `La contraseña debe tener al menos ${minLength} caracteres.`,
      passwordTooLong: (maxLength: number) =>
        `La contraseña debe tener como máximo ${maxLength} caracteres.`,
      invalidEmail: "Ingresá un email válido.",
      nameRequired: "El nombre es obligatorio",
      passwordRequired: "La contraseña es obligatoria",
      passwordOnlyWhitespace: "La contraseña no puede tener solo espacios.",
      // One neutral line per field (S2): a rule of this field that the dictionary has no
      // sentence for says the value is not valid, in this language, instead of borrowing
      // the sentence of a rule that refused something else.
      invalidValue: {
        name: "El nombre no es válido.",
        email: "El email no es válido.",
        password: "La contraseña no es válida.",
      },
      googleCancelled:
        "La ventana de Google se cerró antes de terminar. Probá de nuevo o usá tu email y contraseña.",
      googleNotShown:
        "Este navegador no pudo mostrar la ventana de inicio de sesión de Google. Permití el inicio de sesión de terceros o usá tu email y contraseña.",
      googleCouldNotLoad:
        "No pudimos cargar el inicio de sesión de Google. Revisá tu conexión y probá de nuevo.",
      googleUnusable:
        "No pudimos completar el inicio de sesión con Google. Probá de nuevo o usá tu email y contraseña.",
      sessionNotSaved:
        "Iniciaste sesión, pero este dispositivo no pudo guardar tu sesión, así que no va a sobrevivir a un reinicio. Revisá el acceso al llavero de este dispositivo y probá de nuevo.",
      resetLinkInvalid:
        "Este enlace de restablecimiento ya no es válido: puede haber vencido o haberse usado antes. Pedí uno nuevo.",
      resetDisabled:
        "Este servidor todavía no puede enviar emails, así que no se envió ningún enlace. Pedile al operador que configure un remitente de email.",
    },
  },
};

/** The shape both languages must have: one key per sentence, no more, no fewer. */
export type Dictionary = typeof es;

/**
 * The English side. Annotated with the shape `es` defines, so a key added to one language
 * and not the other is a type error here before the parity test ever runs (S6).
 */
export const en: Dictionary = {
  auth: {
    signIn: {
      title: "Sign in",
      subtitle: "Use your email and password to continue.",
      emailLabel: "Email address",
      emailPlaceholder: "you@example.com",
      passwordLabel: "Password",
      passwordPlaceholder: "Your password",
      submit: "Sign in",
      submitting: "Signing in…",
      googleSubmit: "Continue with Google",
      googleSubmitting: "Connecting…",
      forgotPrompt: "Forgot your password?",
      forgotAction: "Reset it",
      noAccountPrompt: "No account yet?",
      createAccountAction: "Create one",
    },
    signUp: {
      title: "Create account",
      subtitle:
        "Your practice data stays on this device; the account identifies you to the content service.",
      nameLabel: "Full name",
      namePlaceholder: "Ada Lovelace",
      emailLabel: "Email address",
      emailPlaceholder: "you@example.com",
      passwordLabel: "Password",
      passwordPlaceholder: (minLength: number) =>
        `At least ${minLength} characters`,
      submit: "Create account",
      submitting: "Creating account…",
      haveAccountPrompt: "Already have an account?",
      signInAction: "Sign in",
    },
    forgotPassword: {
      title: "Reset your password",
      subtitle: "We can email you a link to choose a new password.",
      emailLabel: "Email address",
      emailPlaceholder: "you@example.com",
      headerTitle: "Reset password",
      sent: "If an account exists for that address, we have emailed a link to choose a new password. The link expires in an hour.",
      submit: "Send reset link",
      submitting: "Sending…",
      rememberedPrompt: "Remembered your password?",
      signInAction: "Sign in",
    },
    resetPassword: {
      missingTokenTitle: "This reset link is incomplete",
      missingTokenDescription:
        "It is missing the token that proves the request, so there is nothing to reset. Request a new link from the sign-in screen.",
      completeTitle: "Password changed",
      completeDescription:
        "Every session of your account was signed out. Sign in with the new password to continue.",
      title: "Choose a new password",
      subtitle: "Signing in anywhere else will need the new password.",
      newPasswordLabel: "New password",
      passwordPlaceholder: (minLength: number) =>
        `At least ${minLength} characters`,
      submit: "Set new password",
      submitting: "Saving…",
      continue: "Continue",
    },
    verifyEmail: {
      verifiedTitle: "Email verified",
      verifiedDescription:
        "Your email address is verified. You can keep using the app.",
      failedTitle: "Verification failed",
      continue: "Continue",
      expiredLink:
        "That verification link has expired. Sign in and request a new verification email.",
      invalidLink:
        "That verification link is no longer valid: it may have expired or already have been used.",
      unverified:
        "Your email address could not be verified. Try the link again, or sign in and request a new verification email.",
    },
    sessionGate: {
      loadingTitle: "Restoring your session",
      loadingDescription: "One moment…",
      loadingSpinner: "Loading",
      unavailableTitle: "Can't reach the server",
      unavailableDescription:
        "Your session could not be restored. Try again, or sign in again.",
      retry: "Try again",
      signInAnyway: "Sign in anyway",
      signOutIncomplete:
        "Your session may still be active: the server could not be reached to end it.",
      retrying: "Trying again…",
    },
    errors: {
      generic: "Authentication failed. Please try again.",
      unreachable:
        "Could not reach the server. Check your connection and try again.",
      restoreTimedOut:
        "The server did not answer in time. Check your connection and try again.",
      invalidCredentials: "Email or password is incorrect.",
      accountExists: "An account with this email already exists.",
      oauthLink:
        "This Google account cannot be linked to an existing account here. Sign in with your email and password instead.",
      passwordTooShort: (minLength: number) =>
        `Password must be at least ${minLength} characters.`,
      passwordTooLong: (maxLength: number) =>
        `Password must be at most ${maxLength} characters.`,
      invalidEmail: "Enter a valid email address.",
      nameRequired: "User name is required",
      passwordRequired: "Password is required",
      passwordOnlyWhitespace: "Password cannot be only whitespace.",
      invalidValue: {
        name: "Name is not valid.",
        email: "Email address is not valid.",
        password: "Password is not valid.",
      },
      googleCancelled:
        "The Google sign-in window was closed before it finished. Try again, or use your email and password.",
      googleNotShown:
        "This browser could not show the Google sign-in window. Allow third-party sign-in, or use your email and password.",
      googleCouldNotLoad:
        "Google sign-in could not be loaded. Check your connection and try again.",
      googleUnusable:
        "Google sign-in could not be completed. Try again, or use your email and password.",
      sessionNotSaved:
        "You're signed in, but this device could not save your session, so it will not survive a restart. Check this device's keychain access and try again.",
      resetLinkInvalid:
        "This reset link is no longer valid: it may have expired or already have been used. Request a new one.",
      resetDisabled:
        "This server cannot send email yet, so no reset link was sent. Ask the operator to configure an email sender.",
    },
  },
};

/** The dictionary of each language, keyed by the same `Locale` the provider holds. */
export const dictionaries: Record<Locale, Dictionary> = { es, en };

/** The dictionary a screen renders in one language. */
export function dictionaryFor(locale: Locale): Dictionary {
  return dictionaries[locale] ?? dictionaries[DEFAULT_LOCALE];
}
