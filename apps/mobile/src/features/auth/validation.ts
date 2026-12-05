import { z } from "zod";
import {
  hasNonWhitespaceCharacter,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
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
 * The marker the sign-in password rule carries, and the only rule here that no shared
 * schema words (S1).
 *
 * The schemas are built once, above any render, so they cannot ask which language the form
 * is in, and their messages are the shared kernel's English: nothing a person reads may
 * come from a sentence. Each rule is therefore identified by the shape of the issue it
 * produces — the field, the code, the bound it states — and, where two rules of the same
 * field share a shape, by this marker on the issue's own params.
 */
const PASSWORD_REQUIRED_RULE = "passwordRequired";

/**
 * Passwords are never trimmed: the leading/trailing spaces are part of the secret.
 *
 * The sign-in rule is deliberately looser than the shared one (S4): an existing account
 * may carry a password that sign-up would refuse today, so sign-in asks only that
 * something was typed. The other direction is what has to hold — every password sign-up
 * accepts is one sign-in accepts — and that is what `passwordSchema` guarantees. The
 * predicate is the shared one, not a copy of it, and the marker is what tells this rule
 * apart from the shared schema's own refinement; the issue's message is never read (S1).
 */
const signInPasswordSchema = z.string().refine(hasNonWhitespaceCharacter, {
  params: { rule: PASSWORD_REQUIRED_RULE },
});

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
 * The rule an issue of a known field is, named once so the dictionary line it reads is
 * chosen from the rule and never from a sentence (S1).
 *
 * Closed on purpose: a rule this union does not name is one the dictionary has no line for,
 * and `localizeIssue` answers it with the field's own neutral sentence instead of another
 * rule's (S2).
 */
type AuthErrorRule =
  | "nameRequired"
  | "emailInvalid"
  | "passwordRequired"
  | "passwordTooShort"
  | "passwordTooLong"
  | "passwordOnlyWhitespace";

/**
 * The part of a validation issue the reader below is allowed to look at: its shape.
 *
 * `message` is carried because every issue has one and a test hands in a reworded issue,
 * but nothing here reads it: the shared kernel words its sentences for the API and the
 * device write as well as for this form, in English, and a rewording there must not be
 * able to change what a Spanish reader is told (S1). `input` is the value the rule refused:
 * it is how the shared password content rule is recognized without its sentence. Zod does
 * not report `input` on the issues it returns, so `toErrors` restores it from the values
 * that were submitted.
 */
export interface AuthIssueShape {
  readonly code?: string;
  readonly format?: string;
  readonly minimum?: number | bigint;
  readonly maximum?: number | bigint;
  readonly input?: unknown;
  readonly params?: Readonly<Record<string, unknown>>;
  readonly message?: string;
}

/** The rule an issue states, or `null` for one this client has no line for (S2). */
function ruleOfIssue(
  field: AuthFormField,
  issue: AuthIssueShape,
): AuthErrorRule | null {
  switch (field) {
    case "name":
      // The shared name rule is the only bound it has: at least one character, trimmed.
      return issue.code === "too_small" && issue.minimum === 1
        ? "nameRequired"
        : null;
    case "email":
      // The address rule, and only it: the format the issue names decides, so a different
      // email check (a length, a reserved domain) is not the malformed-address sentence.
      return issue.code === "invalid_format" && issue.format === "email"
        ? "emailInvalid"
        : null;
    case "password": {
      // The password rules are told apart by what they state, never by what they say.
      if (issue.code === "too_small") {
        return issue.minimum === PASSWORD_MIN_LENGTH
          ? "passwordTooShort"
          : null;
      }
      if (issue.code === "too_big") {
        return issue.maximum === PASSWORD_MAX_LENGTH ? "passwordTooLong" : null;
      }
      if (issue.code === "custom") {
        if (issue.params?.rule === PASSWORD_REQUIRED_RULE) {
          return "passwordRequired";
        }
        // The shared schema's own refinement refuses a value that carries no secret at
        // all (S4). Asking the shared predicate about the value it refused keeps a future
        // refinement of that schema from borrowing its sentence (S2).
        return typeof issue.input === "string" &&
          !hasNonWhitespaceCharacter(issue.input)
          ? "passwordOnlyWhitespace"
          : null;
      }
      return null;
    }
  }
}

/** The dictionary line a rule reads, in the language the form was rendered with. */
function dictionaryLineOf(rule: AuthErrorRule, dictionary: Dictionary): string {
  const errors = dictionary.auth.errors;
  switch (rule) {
    case "nameRequired":
      return errors.nameRequired;
    case "emailInvalid":
      return errors.invalidEmail;
    case "passwordRequired":
      return errors.passwordRequired;
    case "passwordTooShort":
      return errors.passwordTooShort(PASSWORD_MIN_LENGTH);
    case "passwordTooLong":
      return errors.passwordTooLong(PASSWORD_MAX_LENGTH);
    case "passwordOnlyWhitespace":
      return errors.passwordOnlyWhitespace;
  }
}

/**
 * The sentence one issue becomes on the form (S1, S2).
 *
 * The shared schemas are the authority and stay untouched: their messages are English and
 * are produced for the API and the device write as well as for this form. The client edge
 * is where an issue becomes the sentence the person reading the form can act on, so the
 * rule is identified from the issue itself and the line comes from the dictionary the form
 * was rendered with. A rule of a known field that the dictionary has no line for — a
 * future email check, a new password bound — is answered with that field's own neutral
 * sentence, never with another rule's.
 */
export function localizeIssue(
  field: AuthFormField,
  issue: AuthIssueShape,
  dictionary: Dictionary,
): string {
  const rule = ruleOfIssue(field, issue);
  return rule
    ? dictionaryLineOf(rule, dictionary)
    : dictionary.auth.errors.invalidValue[field];
}

function toErrors(
  issues: readonly (AuthIssueShape & {
    readonly path: readonly PropertyKey[];
  })[],
  values: Partial<Record<AuthFormField, string>>,
  dictionary: Dictionary,
): AuthFormErrors {
  const errors: AuthFormErrors = {};
  for (const issue of issues) {
    const field = issue.path[0];
    if (field === "name" || field === "email" || field === "password") {
      // The value that was submitted is the value the rule refused; zod drops it from the
      // issues it reports, and the password content rule is read from it rather than from
      // the sentence it words (S1).
      errors[field] ??= localizeIssue(
        field,
        { ...issue, input: values[field] },
        dictionary,
      );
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
    return {
      ok: false,
      errors: toErrors(parsed.error.issues, values, dictionary),
    };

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
    return {
      ok: false,
      errors: toErrors(parsed.error.issues, values, dictionary),
    };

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
    return {
      ok: false,
      errors: toErrors(parsed.error.issues, values, dictionary),
    };

  return { ok: true, values: { email: parsed.data.email } };
}

export function validateNewPasswordForm(
  values: NewPasswordFormValues,
  dictionary: Dictionary,
): ValidationResult<NewPasswordFormValues> {
  const parsed = newPasswordSchema.safeParse(values);
  if (!parsed.success)
    return {
      ok: false,
      errors: toErrors(parsed.error.issues, values, dictionary),
    };

  return { ok: true, values: { password: parsed.data.password } };
}
