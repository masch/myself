import { z } from "zod";

/**
 * The password rule, owned once (S4).
 *
 * Two places have to refuse the same passwords: the forms on the client and the
 * endpoints that set a credential on the server. Before this module they were two
 * hand-copied rules that had drifted — sign-up only measured length, so
 * `"        "` (eight spaces) was accepted at sign-up while the sign-in form refused
 * it with "Password is required", and the account could be created but never entered.
 * The rule is written here and both sides apply it, so a password one of them accepts
 * the other accepts too.
 *
 * Two properties are deliberate:
 *
 * - Nothing is trimmed. A leading or trailing space is part of the secret, and the
 *   value a schema returns is the value that was submitted. What is refused is a value
 *   that is *only* whitespace, because it carries no secret at all.
 * - The length bounds are the ones the server already enforced (Better Auth's defaults,
 *   stated explicitly in the API config). They are named here so the client's messages
 *   and the server's bounds cannot drift either.
 */

/** Better Auth's own default, now stated by the app (see `createAuth`). */
export const PASSWORD_MIN_LENGTH = 8;

/** Better Auth's own default, now stated by the app (see `createAuth`). */
export const PASSWORD_MAX_LENGTH = 128;

export const PASSWORD_TOO_SHORT_MESSAGE = `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`;

export const PASSWORD_TOO_LONG_MESSAGE = `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`;

export const PASSWORD_ONLY_WHITESPACE_MESSAGE =
  "Password cannot be only whitespace.";

/**
 * Whether a password carries any non-whitespace character.
 *
 * `trim()` is used only to answer that question, never to change the value: the
 * submitted string stays exactly what it was.
 */
export function hasNonWhitespaceCharacter(password: string): boolean {
  return password.trim().length > 0;
}

/**
 * The content rule alone (S4).
 *
 * The API applies this one: `minPasswordLength` / `maxPasswordLength` are already
 * enforced by Better Auth on every credential write, with its own error codes, so
 * copying the length checks here would only replace existing refusals.
 */
export const passwordContentSchema = z
  .string()
  .refine(hasNonWhitespaceCharacter, PASSWORD_ONLY_WHITESPACE_MESSAGE);

/**
 * The rule a form applies before it submits (S4): 8..128 characters, at least one of
 * them not a space. The value is returned untrimmed.
 */
export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, PASSWORD_TOO_SHORT_MESSAGE)
  .max(PASSWORD_MAX_LENGTH, PASSWORD_TOO_LONG_MESSAGE)
  .refine(hasNonWhitespaceCharacter, PASSWORD_ONLY_WHITESPACE_MESSAGE);
