import { describe, expect, it } from "bun:test";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordContentSchema,
  passwordSchema,
} from "../password";

function messageOf(parsed: { success: boolean }): string {
  const result = parsed as {
    success: false;
    error: { issues: Array<{ message: string }> };
  };
  return result.error.issues[0]!.message;
}

describe("password rule (S4)", () => {
  it("keeps the 8..128 bounds the server already enforced", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(PASSWORD_MAX_LENGTH).toBe(128);
    expect(passwordSchema.safeParse("12345678").success).toBe(true);
    expect(passwordSchema.safeParse("x".repeat(128)).success).toBe(true);
    expect(messageOf(passwordSchema.safeParse("1234567"))).toBe(
      "Password must be at least 8 characters.",
    );
    expect(messageOf(passwordSchema.safeParse("x".repeat(129)))).toBe(
      "Password must be at most 128 characters.",
    );
  });

  it("refuses a password that is only whitespace and accepts a meaningful one", () => {
    expect(messageOf(passwordSchema.safeParse("        "))).toBe(
      "Password cannot be only whitespace.",
    );
    expect(messageOf(passwordContentSchema.safeParse("\t\t\t\t\t"))).toBe(
      "Password cannot be only whitespace.",
    );
    expect(passwordContentSchema.safeParse("        a").success).toBe(true);
  });

  it("returns the submitted value untrimmed", () => {
    const password = " a-long-password ";

    expect(passwordSchema.parse(password)).toBe(password);
    expect(passwordContentSchema.parse(password)).toBe(password);
  });
});
