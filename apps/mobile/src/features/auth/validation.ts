import { z } from "zod";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_ONLY_WHITESPACE_MESSAGE,
  PASSWORD_TOO_LONG_MESSAGE,
  PASSWORD_TOO_SHORT_MESSAGE,
  passwordSchema,
  userNameAndEmailSchema,
} from "@myself/shared";
import type { Dictionary } from "@/i18n/dictionary";

/**
 * Form validation for the auth surfaces (S13).
 *
 * The name and the email rules are not restated here: they belong to the shared user
 * schema that the API hooks and the device insert already enforce, so a form cannot
 * accept an identity the server (or the local `user` table) would reject. The password
 * rule is not restated here either (S4): it is `passwordSchema` from the shared module,
 * the same rule the server applies, so a form cannot accept a password the server
 * refuses and the sign-in form cannot refuse one sign-up accepted. The client copy only
 * exists to fail fast, never as the authority.
 */

export { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH };

export type AuthFormField = "name" | "email" | "password";

export type AuthFormErrors = Partial<Record<AuthFormField, string>>;

export type ValidationResult<T> =
  { ok: true; values: T } | { ok: false; errors: AuthFormErrors };

export interface SignInFormValues {
  email: string;
  password: string;
}

export interface SignUpFormValues extends SignInFormValues {
  name: string;
}

export interface ForgotPasswordFormValues {
  email: string;
}

export interface NewPasswordFormValues {
  password: string;
}

/**
 * The two refusals the client's own rules word, and the shared one they mirror (S1).
 *
 * The schemas are built once, above any render, so they cannot ask which language the form
 * is in: they carry a stable marker instead, and `localizeIssue` turns the marker into the
 * line of the dictionary the form was rendered with. The name marker is the shared
 * schema's own wording — the shared module owns that rule and does not export the sentence,
 * so this constant is the contract `localizeIssue` matches; a rewording there fails the
 * English form test instead of silently rendering the shared English text to a Spanish
 * reader.
 */
const USER_NAME_REQUIRED_MESSAGE = "User name is required";
const PASSWORD_REQUIRED_MESSAGE = "Password is required";

/**
 * Passwords are never trimmed: the leading/trailing spaces are part of the secret.
 *
 * The sign-in rule is deliberately looser than the shared one (S4): an existing account
 * may carry a password that sign-up would refuse today, so sign-in asks only that
 * something was typed. The other direction is what has to hold — every password sign-up
 * accepts is one sign-in accepts — and that is what `passwordSchema` guarantees.
 */
const signInPasswordSchema = z
  .string()
  .refine((value) => value.trim().length > 0, PASSWORD_REQUIRED_MESSAGE);

const signUpSchema = userNameAndEmailSchema.extend({
  password: passwordSchema,
});

const signInSchema = userNameAndEmailSchema
  .pick({ email: true })
  .extend({ password: signInPasswordSchema });

/** The forgot-password form asks for the address only; the rule is the shared one. */
const forgotPasswordSchema = userNameAndEmailSchema.pick({ email: true });

/**
 * The new password of a reset (S13).
 *
 * The same rule as sign-up, and not a looser one: a reset is the only way back into an
 * The same rule as sign-up, and not a looser one: a reset is the only way back into an
 * account, so it must not be able to set something sign-up would have refused. The server
 * applies the same shared rule at `/reset-password` (S4), so this is a fail-fast copy,
 * never the authority.
 */
const newPasswordSchema = z.object({ password: passwordSchema });

/**
 * The dictionary message a shared-schema issue corresponds to (S1).
 *
 * The shared schemas are the authority and stay untouched: their messages are English and
 * are produced for the API and the device write as well as for this form. The client edge
 * is where they become the sentence the person reading the form can act on, so the rule is
 * identified here by the field and, for the password, by the shared message constant that
 * states which bound was broken.
 *
 * The shared schema also refuses a blank name and a password made only of whitespace, and
 * the sign-in form refuses an empty password. Each of the three is matched here and
 * answered with its dictionary line, so a Spanish form cannot show the shared English
 * sentence (S1, S7): an issue nobody anticipated still falls back to its own message, which
 * the English test suite is what keeps honest.
 */
function localizeIssue(
  field: AuthFormField,
  message: string,
  dictionary: Dictionary,
): string {
  if (field === "email") return dictionary.auth.errors.invalidEmail;

  if (field === "name" && message === USER_NAME_REQUIRED_MESSAGE) {
    return dictionary.auth.errors.nameRequired;
  }

  if (field === "password") {
    if (message === PASSWORD_TOO_SHORT_MESSAGE) {
      return dictionary.auth.errors.passwordTooShort(PASSWORD_MIN_LENGTH);
    }
    if (message === PASSWORD_TOO_LONG_MESSAGE) {
      return dictionary.auth.errors.passwordTooLong(PASSWORD_MAX_LENGTH);
    }
    if (message === PASSWORD_ONLY_WHITESPACE_MESSAGE) {
      return dictionary.auth.errors.passwordOnlyWhitespace;
    }
    if (message === PASSWORD_REQUIRED_MESSAGE) {
      return dictionary.auth.errors.passwordRequired;
    }
  }

  return message;
}

function toErrors(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
  dictionary: Dictionary,
): AuthFormErrors {
  const errors: AuthFormErrors = {};
  for (const issue of issues) {
    const field = issue.path[0];
    if (field === "name" || field === "email" || field === "password") {
      errors[field] ??= localizeIssue(field, issue.message, dictionary);
    }
  }
  return errors;
}

export function validateSignUpForm(
  values: SignUpFormValues,
  dictionary: Dictionary,
): ValidationResult<SignUpFormValues> {
  const parsed = signUpSchema.safeParse(values);
  if (!parsed.success)
    return { ok: false, errors: toErrors(parsed.error.issues, dictionary) };

  return {
    ok: true,
    values: {
      name: parsed.data.name,
      email: parsed.data.email,
      password: parsed.data.password,
    },
  };
}

export function validateSignInForm(
  values: SignInFormValues,
  dictionary: Dictionary,
): ValidationResult<SignInFormValues> {
  const parsed = signInSchema.safeParse(values);
  if (!parsed.success)
    return { ok: false, errors: toErrors(parsed.error.issues, dictionary) };

  return {
    ok: true,
    values: { email: parsed.data.email, password: parsed.data.password },
  };
}

export function validateForgotPasswordForm(
  values: ForgotPasswordFormValues,
  dictionary: Dictionary,
): ValidationResult<ForgotPasswordFormValues> {
  const parsed = forgotPasswordSchema.safeParse(values);
  if (!parsed.success)
    return { ok: false, errors: toErrors(parsed.error.issues, dictionary) };

  return { ok: true, values: { email: parsed.data.email } };
}

export function validateNewPasswordForm(
  values: NewPasswordFormValues,
  dictionary: Dictionary,
): ValidationResult<NewPasswordFormValues> {
  const parsed = newPasswordSchema.safeParse(values);
  if (!parsed.success)
    return { ok: false, errors: toErrors(parsed.error.issues, dictionary) };

  return { ok: true, values: { password: parsed.data.password } };
}
