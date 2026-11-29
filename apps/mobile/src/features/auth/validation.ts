import { z } from "zod";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordSchema,
  userNameAndEmailSchema,
} from "@myself/shared";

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
 * Passwords are never trimmed: the leading/trailing spaces are part of the secret.
 *
 * The sign-in rule is deliberately looser than the shared one (S4): an existing account
 * may carry a password that sign-up would refuse today, so sign-in asks only that
 * something was typed. The other direction is what has to hold — every password sign-up
 * accepts is one sign-in accepts — and that is what `passwordSchema` guarantees.
 */
const signInPasswordSchema = z
  .string()
  .refine((value) => value.trim().length > 0, "Password is required");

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

function toErrors(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): AuthFormErrors {
  const errors: AuthFormErrors = {};
  for (const issue of issues) {
    const field = issue.path[0];
    if (field === "name" || field === "email" || field === "password") {
      errors[field] ??= issue.message;
    }
  }
  return errors;
}

export function validateSignUpForm(
  values: SignUpFormValues,
): ValidationResult<SignUpFormValues> {
  const parsed = signUpSchema.safeParse(values);
  if (!parsed.success)
    return { ok: false, errors: toErrors(parsed.error.issues) };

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
): ValidationResult<SignInFormValues> {
  const parsed = signInSchema.safeParse(values);
  if (!parsed.success)
    return { ok: false, errors: toErrors(parsed.error.issues) };

  return {
    ok: true,
    values: { email: parsed.data.email, password: parsed.data.password },
  };
}

export function validateForgotPasswordForm(
  values: ForgotPasswordFormValues,
): ValidationResult<ForgotPasswordFormValues> {
  const parsed = forgotPasswordSchema.safeParse(values);
  if (!parsed.success)
    return { ok: false, errors: toErrors(parsed.error.issues) };

  return { ok: true, values: { email: parsed.data.email } };
}

export function validateNewPasswordForm(
  values: NewPasswordFormValues,
): ValidationResult<NewPasswordFormValues> {
  const parsed = newPasswordSchema.safeParse(values);
  if (!parsed.success)
    return { ok: false, errors: toErrors(parsed.error.issues) };

  return { ok: true, values: { password: parsed.data.password } };
}
