import { describe, expect, it } from "bun:test";
import {
  validateSignInForm,
  validateSignUpForm,
  type AuthFormErrors,
  type ValidationResult,
} from "../validation";

function errorsOf(result: ValidationResult<unknown>): AuthFormErrors {
  if (result.ok) throw new Error("expected the form to be rejected");
  return result.errors;
}

describe("auth form validation (S13)", () => {
  describe("sign up", () => {
    it("reuses the shared user schema for the name and the email", () => {
      const errors = errorsOf(
        validateSignUpForm({
          name: "   ",
          email: "not-an-email",
          password: "a-long-password",
        }),
      );

      // Messages come from `userNameAndEmailSchema`, not from a second copy here.
      expect(errors.name).toBe("User name is required");
      expect(errors.email).toBe("Invalid email address");
    });

    it("requires a password of at least 8 characters", () => {
      expect(
        errorsOf(
          validateSignUpForm({
            name: "My self",
            email: "myself@example.com",
            password: "short",
          }),
        ).password,
      ).toBe("Password must be at least 8 characters.");
    });

    it("reports no error for valid input and returns trimmed values", () => {
      const result = validateSignUpForm({
        name: "  My self  ",
        email: "  myself@example.com ",
        password: "a-long-password",
      });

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
        errorsOf(validateSignUpForm({ ...identity, password: "        " }))
          .password,
      ).toBe("Password cannot be only whitespace.");
      expect(
        errorsOf(
          validateSignUpForm({ ...identity, password: "\t\t\t\t\t\t\t\t" }),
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
        const signUp = validateSignUpForm({ ...identity, password });
        if (!signUp.ok) continue;

        expect(validateSignInForm({ email: identity.email, password })).toEqual(
          {
            ok: true,
            values: { email: identity.email, password },
          },
        );
      }
    });

    it("keeps the spaces around an accepted password on both forms", () => {
      const password = " a-long-password ";

      expect(validateSignUpForm({ ...identity, password })).toEqual({
        ok: true,
        values: { ...identity, password },
      });
      expect(validateSignInForm({ email: identity.email, password })).toEqual({
        ok: true,
        values: { email: identity.email, password },
      });
    });

    it("holds the 8..128 character boundaries of the rule", () => {
      expect(validateSignUpForm({ ...identity, password: "12345678" }).ok).toBe(
        true,
      );
      expect(
        errorsOf(validateSignUpForm({ ...identity, password: "1234567" }))
          .password,
      ).toBe("Password must be at least 8 characters.");
      expect(
        validateSignUpForm({ ...identity, password: "x".repeat(128) }).ok,
      ).toBe(true);
      expect(
        errorsOf(validateSignUpForm({ ...identity, password: "x".repeat(129) }))
          .password,
      ).toBe("Password must be at most 128 characters.");
    });
  });

  describe("sign in", () => {
    it("rejects a malformed email without asking for a name", () => {
      const result = validateSignInForm({
        email: "not-an-email",
        password: "a-long-password",
      });

      expect(result.ok).toBe(false);
      expect(errorsOf(result)).toEqual({
        email: "Invalid email address",
      });
    });

    it("requires a password, and does not re-apply the sign-up length rule", () => {
      expect(
        errorsOf(
          validateSignInForm({ email: "myself@example.com", password: "  " }),
        ),
      ).toEqual({ password: "Password is required" });

      expect(
        validateSignInForm({ email: "myself@example.com", password: "old" }),
      ).toEqual({
        ok: true,
        values: { email: "myself@example.com", password: "old" },
      });
    });
  });
});
