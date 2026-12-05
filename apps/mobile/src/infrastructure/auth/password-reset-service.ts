import { dictionaryFor, type Dictionary } from "@/i18n/dictionary";
import { resetPasswordUrl } from "./deep-links";
import { describeAuthFailure, type AuthFailure } from "./session-service";

/**
 * The two mail-driven password reset steps (S2, S13).
 *
 * Kept out of the session service on purpose: a reset request has no session and a
 * completed reset *ends* every session, so it is not a session transition. The flows still
 * share the failure vocabulary of `describeAuthFailure`, which is what keeps "wrong
 * password", "unreachable server" and "password too short" worded the same way everywhere.
 */
export interface AuthRequestOutcome {
  error: AuthFailure | null;
}

/** The narrow port this service needs from the auth client. */
export interface PasswordResetApiPort {
  requestPasswordReset(input: {
    email: string;
    redirectTo: string;
  }): Promise<AuthRequestOutcome>;
  resetPassword(input: {
    token: string;
    newPassword: string;
  }): Promise<AuthRequestOutcome>;
}

/**
 * What the forgot-password form can report.
 *
 * `sent` is deliberately address-agnostic (the API answers the same whether or not the
 * account exists), and `disabled` is its own outcome rather than a failure: a deployed
 * server with no email sender refuses the request, and claiming a mail was sent there
 * would be a lie with a user waiting for a link that cannot arrive (T4, S16).
 *
 * Both messages are already in the dictionary of the language the call passed (S1), so a
 * screen renders them as they arrive instead of wording them a second time.
 */
export type PasswordResetRequestOutcome =
  | { status: "sent" }
  | { status: "disabled"; message: string }
  | { status: "failed"; message: string };

export type PasswordResetOutcome =
  { status: "reset" } | { status: "failed"; message: string };

export interface PasswordResetService {
  /**
   * Asks for a reset link (S2, S13).
   *
   * The dictionary is the one the person is reading; a caller that omits it gets the
   * vocabulary's original English, which is what a caller with no language yet reads.
   */
  request(
    email: string,
    dictionary?: Dictionary,
  ): Promise<PasswordResetRequestOutcome>;
  complete(
    token: string,
    newPassword: string,
    dictionary?: Dictionary,
  ): Promise<PasswordResetOutcome>;
}

/** Better Auth's code for "this server has no sendResetPassword function" (T4). */
export const RESET_PASSWORD_DISABLED = "RESET_PASSWORD_DISABLED";

/**
 * The reset flow's own wording for the codes it can see (S1).
 *
 * `INVALID_TOKEN` covers both an expired link and one that was already used — the library
 * consumes the token on completion — so the message names both instead of guessing which.
 * Everything else is the shared failure vocabulary, which is why this table is a subset of
 * `describeAuthFailure`'s rather than a parallel copy. Only the table's own keys count
 * (`Object.hasOwn`): a plain literal also answers for `constructor` or `hasOwnProperty`,
 * and calling an inherited function turned a refusal into an object instead of a sentence.
 */
const RESET_FAILURES: Record<string, (dictionary: Dictionary) => string> = {
  INVALID_TOKEN: (dictionary) => dictionary.auth.errors.resetLinkInvalid,
};

function describeResetFailure(
  failure: AuthFailure | null,
  dictionary: Dictionary,
): string {
  const code = failure?.code;
  const message =
    code && Object.hasOwn(RESET_FAILURES, code)
      ? RESET_FAILURES[code](dictionary)
      : undefined;
  return message ?? describeAuthFailure(failure, dictionary);
}

export function createPasswordResetService({
  api,
}: {
  api: PasswordResetApiPort;
}): PasswordResetService {
  return {
    async request(email, dictionary = dictionaryFor("en")) {
      const { error } = await api.requestPasswordReset({
        email,
        // The server trusts exactly this origin (S13); it is where the reset token lands.
        redirectTo: resetPasswordUrl(),
      });

      if (!error) return { status: "sent" };
      if (error.code === RESET_PASSWORD_DISABLED) {
        return {
          status: "disabled",
          message: dictionary.auth.errors.resetDisabled,
        };
      }
      return {
        status: "failed",
        message: describeResetFailure(error, dictionary),
      };
    },

    async complete(token, newPassword, dictionary = dictionaryFor("en")) {
      const { error } = await api.resetPassword({ token, newPassword });
      if (!error) return { status: "reset" };
      return {
        status: "failed",
        message: describeResetFailure(error, dictionary),
      };
    },
  };
}
