import { describe, expect, it } from "bun:test";
import { dictionaryFor } from "@/i18n/dictionary";
import {
  localizeIssue,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validateForgotPasswordForm,
  validateNewPasswordForm,
  validateSignInForm,
  validateSignUpForm,
  type AuthFormErrors,
  type ValidationResult,
} from "../validation";

/** The dictionary every English assertion below is worded from. */
const english = dictionaryFor("en");
/** The dictionary a Spanish reader's form is worded from (S1). */
const spanish = dictionaryFor("es");

function errorsOf(result: ValidationResult<unknown>): AuthFormErrors {
  if (result.ok) throw new Error("expected the form to be rejected");
  return result.errors;
}

describe("auth form validation (S13)", () => {
  describe("sign up", () => {
    it("reuses the shared user schema for the name and the email", () => {
      const errors = errorsOf(
        validateSignUpForm(
          {
            name: "   ",
            email: "not-an-email",
            password: "a-long-password",
          },
          english,
        ),
      );

      // The rules (and the name's wording) come from `userNameAndEmailSchema`; only the
      // address sentence is reworded at the client edge, from the English dictionary.
      expect(errors.name).toBe("User name is required");
      expect(errors.email).toBe(english.auth.errors.invalidEmail);
    });

    it("requires a password of at least 8 characters", () => {
      expect(
        errorsOf(
          validateSignUpForm(
            {
              name: "My self",
              email: "myself@example.com",
              password: "short",
            },
            english,
          ),
        ).password,
      ).toBe("Password must be at least 8 characters.");
    });

    it("reports no error for valid input and returns trimmed values", () => {
      const result = validateSignUpForm(
        {
          name: "  My self  ",
          email: "  myself@example.com ",
          password: "a-long-password",
        },
        english,
      );

      expect(result).toEqual({
        ok: true,
        values: {
          name: "My self",
          email: "myself@example.com",
          password: "a-long-password",
        },
      });
    });
  });

  describe("the password rule shared by both forms (S4)", () => {
    const identity = { name: "My self", email: "myself@example.com" };

    it("refuses a password made only of whitespace at sign-up", () => {
      // The same shape sign-in already refuses ("Password is required"): accepting it
      // at sign-up produced an account whose password the sign-in form will not submit.
      expect(
        errorsOf(
          validateSignUpForm({ ...identity, password: "        " }, english),
        ).password,
      ).toBe("Password cannot be only whitespace.");
      expect(
        errorsOf(
          validateSignUpForm(
            { ...identity, password: "\t\t\t\t\t\t\t\t" },
            english,
          ),
        ).password,
      ).toBe("Password cannot be only whitespace.");
    });

    it("never accepts at sign-up a password the sign-in form would refuse", () => {
      const candidates = [
        "        ",
        "          ",
        "\t\t\t\t\t\t\t\t",
        "       a",
        "a-long-password ",
        " a-long-password ",
        "12345678",
        "x".repeat(128),
        "x".repeat(129),
        "1234567",
      ];

      for (const password of candidates) {
        const signUp = validateSignUpForm({ ...identity, password }, english);
        if (!signUp.ok) continue;

        expect(
          validateSignInForm({ email: identity.email, password }, english),
        ).toEqual({
          ok: true,
          values: { email: identity.email, password },
        });
      }
    });

    it("keeps the spaces around an accepted password on both forms", () => {
      const password = " a-long-password ";

      expect(validateSignUpForm({ ...identity, password }, english)).toEqual({
        ok: true,
        values: { ...identity, password },
      });
      expect(
        validateSignInForm({ email: identity.email, password }, english),
      ).toEqual({
        ok: true,
        values: { email: identity.email, password },
      });
    });

    it("holds the 8..128 character boundaries of the rule", () => {
      expect(
        validateSignUpForm({ ...identity, password: "12345678" }, english).ok,
      ).toBe(true);
      expect(
        errorsOf(
          validateSignUpForm({ ...identity, password: "1234567" }, english),
        ).password,
      ).toBe("Password must be at least 8 characters.");
      expect(
        validateSignUpForm({ ...identity, password: "x".repeat(128) }, english)
          .ok,
      ).toBe(true);
      expect(
        errorsOf(
          validateSignUpForm(
            { ...identity, password: "x".repeat(129) },
            english,
          ),
        ).password,
      ).toBe("Password must be at most 128 characters.");
    });
  });

  describe("sign in", () => {
    it("rejects a malformed email without asking for a name", () => {
      const result = validateSignInForm(
        {
          email: "not-an-email",
          password: "a-long-password",
        },
        english,
      );

      expect(result.ok).toBe(false);
      expect(errorsOf(result)).toEqual({
        email: english.auth.errors.invalidEmail,
      });
    });

    it("requires a password, and does not re-apply the sign-up length rule", () => {
      expect(
        errorsOf(
          validateSignInForm(
            { email: "myself@example.com", password: "  " },
            english,
          ),
        ),
      ).toEqual({ password: "Password is required" });

      expect(
        validateSignInForm(
          { email: "myself@example.com", password: "old" },
          english,
        ),
      ).toEqual({
        ok: true,
        values: { email: "myself@example.com", password: "old" },
      });
    });
  });

  describe("the address of the reset request (S2, S13)", () => {
    it("words a malformed address from the dictionary, as it always did", () => {
      // The forgot-password form shares the address rule, so it reads the same line; the
      // rule is now found from the issue instead of from the sentence (S1).
      expect(
        errorsOf(validateForgotPasswordForm({ email: "nope" }, spanish)),
      ).toEqual({ email: spanish.auth.errors.invalidEmail });
      expect(
        validateForgotPasswordForm({ email: "  me@example.com " }, spanish),
      ).toEqual({ ok: true, values: { email: "me@example.com" } });
    });
  });

  describe("the copy the form renders (S1)", () => {
    it("tells a Spanish reader what rule the password broke", () => {
      expect(
        errorsOf(
          validateSignUpForm(
            {
              name: "My self",
              email: "myself@example.com",
              password: "short",
            },
            spanish,
          ),
        ).password,
      ).toBe(spanish.auth.errors.passwordTooShort(8));
      expect(
        errorsOf(
          validateSignUpForm(
            {
              name: "My self",
              email: "myself@example.com",
              password: "x".repeat(129),
            },
            spanish,
          ),
        ).password,
      ).toBe(spanish.auth.errors.passwordTooLong(128));
    });

    it("tells a Spanish reader the address is malformed, on both forms", () => {
      expect(
        errorsOf(
          validateSignUpForm(
            {
              name: "My self",
              email: "not-an-email",
              password: "a-long-password",
            },
            spanish,
          ),
        ).email,
      ).toBe(spanish.auth.errors.invalidEmail);
      expect(
        errorsOf(
          validateSignInForm(
            { email: "not-an-email", password: "a-long-password" },
            spanish,
          ),
        ).email,
      ).toBe(spanish.auth.errors.invalidEmail);
    });

    it("tells a Spanish reader the name is required", () => {
      // The name rule belongs to the shared schema, so this is the client edge doing its
      // job: the shared English sentence never reaches a Spanish form (S1).
      expect(
        errorsOf(
          validateSignUpForm(
            {
              name: "   ",
              email: "myself@example.com",
              password: "a-long-password",
            },
            spanish,
          ),
        ).name,
      ).toBe("El nombre es obligatorio");
    });

    it("tells a Spanish reader a password is required", () => {
      // Sign-in's own rule: an empty or whitespace-only password is not submitted.
      expect(
        errorsOf(
          validateSignInForm(
            { email: "myself@example.com", password: "  " },
            spanish,
          ),
        ),
      ).toEqual({ password: "La contraseña es obligatoria" });
    });

    it("reads the rule from the issue, never from the sentence that words it", () => {
      // S1: the shared kernel is free to reword its English sentences — a rewording that
      // keeps the English test in step must not turn a Spanish form back into English.
      expect(
        localizeIssue(
          "name",
          {
            code: "too_small",
            minimum: 1,
            message: "Please tell us your name",
          },
          spanish,
        ),
      ).toBe(spanish.auth.errors.nameRequired);
      expect(
        localizeIssue(
          "password",
          {
            code: "too_small",
            minimum: PASSWORD_MIN_LENGTH,
            message: "A longer secret, please",
          },
          spanish,
        ),
      ).toBe(spanish.auth.errors.passwordTooShort(PASSWORD_MIN_LENGTH));
      expect(
        localizeIssue(
          "password",
          {
            code: "too_big",
            maximum: PASSWORD_MAX_LENGTH,
            message: "A shorter secret, please",
          },
          spanish,
        ),
      ).toBe(spanish.auth.errors.passwordTooLong(PASSWORD_MAX_LENGTH));
      expect(
        localizeIssue(
          "password",
          {
            code: "custom",
            input: "        ",
            message: "That is not a password",
          },
          spanish,
        ),
      ).toBe(spanish.auth.errors.passwordOnlyWhitespace);
      expect(
        localizeIssue(
          "password",
          {
            code: "custom",
            params: { rule: "passwordRequired" },
            message: "That is not a password",
          },
          spanish,
        ),
      ).toBe(spanish.auth.errors.passwordRequired);
    });

    it("gives a rule the dictionary has no line for its own neutral line (S2)", () => {
      // A future password bound: the message matches no rule of this form, and it must not
      // be rendered as the min-length sentence of another rule.
      const futurePasswordBound = localizeIssue(
        "password",
        {
          code: "too_small",
          minimum: PASSWORD_MIN_LENGTH + 4,
          message: spanish.auth.errors.passwordTooShort(PASSWORD_MIN_LENGTH),
        },
        spanish,
      );
      expect(futurePasswordBound).toBe(
        spanish.auth.errors.invalidValue.password,
      );
      expect(futurePasswordBound).not.toBe(
        spanish.auth.errors.passwordTooShort(PASSWORD_MIN_LENGTH),
      );

      // A future name rule (a minimum length, not "required").
      const futureNameRule = localizeIssue(
        "name",
        {
          code: "too_small",
          minimum: 3,
          message: spanish.auth.errors.nameRequired,
        },
        spanish,
      );
      expect(futureNameRule).toBe(spanish.auth.errors.invalidValue.name);
      expect(futureNameRule).not.toBe(spanish.auth.errors.nameRequired);

      // A refinement of the shared password schema that is not the whitespace rule: the
      // value it refused does carry a secret, so it is not that rule's sentence either.
      expect(
        localizeIssue(
          "password",
          {
            code: "custom",
            input: "a-long-password",
            message: spanish.auth.errors.passwordOnlyWhitespace,
          },
          spanish,
        ),
      ).toBe(spanish.auth.errors.invalidValue.password);
    });

    it("never labels a non-address email rule a malformed address (S2)", () => {
      // An email issue that is not "this is not an address": a reserved-domain rule, a
      // length bound, anything. The field is known; the rule is not one the dictionary has
      // a sentence for, so it gets the field's neutral line instead of the address line.
      expect(
        localizeIssue(
          "email",
          {
            code: "invalid_format",
            format: "url",
            message: english.auth.errors.invalidEmail,
          },
          spanish,
        ),
      ).toBe(spanish.auth.errors.invalidValue.email);
      expect(
        localizeIssue(
          "email",
          {
            code: "too_big",
            maximum: 254,
            message: spanish.auth.errors.invalidEmail,
          },
          spanish,
        ),
      ).toBe(spanish.auth.errors.invalidValue.email);
    });

    it("keeps an unmapped issue in the active language", () => {
      // The last thing a neutral line may do is echo the shared English sentence.
      expect(
        localizeIssue(
          "email",
          { code: "too_small", minimum: 5, message: "Invalid email address" },
          spanish,
        ),
      ).toBe(spanish.auth.errors.invalidValue.email);
      expect(
        localizeIssue(
          "email",
          { code: "too_small", minimum: 5, message: "Invalid email address" },
          english,
        ),
      ).toBe(english.auth.errors.invalidValue.email);
    });

    it("tells a Spanish reader when the password is only whitespace", () => {
      // The shared content rule, which both the sign-up and the reset forms apply.
      expect(
        errorsOf(
          validateSignUpForm(
            {
              name: "My self",
              email: "myself@example.com",
              password: "        ",
            },
            spanish,
          ),
        ).password,
      ).toBe("La contraseña no puede tener solo espacios.");
      expect(
        errorsOf(validateNewPasswordForm({ password: "        " }, spanish))
          .password,
      ).toBe("La contraseña no puede tener solo espacios.");
    });
  });
});
