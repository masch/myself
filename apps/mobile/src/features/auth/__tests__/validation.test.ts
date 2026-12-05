import { describe, expect, it } from "bun:test";
import { dictionaryFor } from "@/i18n/dictionary";
import {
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
