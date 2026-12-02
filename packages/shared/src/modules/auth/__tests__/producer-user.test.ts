import { describe, expect, it } from "bun:test";
import { ADMIN_USER_EMAIL, ADMIN_USER_ID } from "../admin-user";
import { DEMO_USER_EMAIL, DEMO_USER_ID } from "../demo-user";
import {
  PRODUCER_USER_EMAIL,
  PRODUCER_USER_ID,
  PRODUCER_USER_NAME,
} from "../producer-user";
import { isRole, PRODUCER_ROLE } from "../roles";

/**
 * The producer identity (S3).
 *
 * The constants are the only thing this module owns: the seed writes the row and the
 * tests that prove the role read these values instead of repeating literals, exactly as
 * they do for the demo and admin identities.
 */
describe("producer identity (S3)", () => {
  it("names its own identity, not an existing one", () => {
    // A shared id would make the producer the demo person or an admin, which is the
    // choice the user rejected in favour of a third role (L3).
    expect(new Set([PRODUCER_USER_ID, DEMO_USER_ID, ADMIN_USER_ID]).size).toBe(
      3,
    );
    expect(
      new Set([PRODUCER_USER_EMAIL, DEMO_USER_EMAIL, ADMIN_USER_EMAIL]).size,
    ).toBe(3);
  });

  it("carries a fixed id in the seeded range and a usable name and email", () => {
    // Every seeded identity shares the `e0000000-...` prefix so a seeded row is
    // recognisable at a glance in a database that also holds real accounts.
    expect(PRODUCER_USER_ID).toMatch(/^e0000000-0000-4000-8000-[0-9a-f]{12}$/);
    expect(PRODUCER_USER_NAME.trim()).toBe(PRODUCER_USER_NAME);
    expect(PRODUCER_USER_NAME.length).toBeGreaterThan(0);
    expect(PRODUCER_USER_EMAIL).toMatch(/^[^@\s]+@[^@\s]+\.[^@\s]+$/);
  });

  it("is a role identity, so the role itself is not implied by the name", () => {
    // The identity names a person; the role is assigned by the seed. Keeping the two
    // apart is what lets the catalogue stay the only place a role is spelled.
    expect(isRole(PRODUCER_ROLE)).toBe(true);
    expect(PRODUCER_USER_ID).not.toContain(PRODUCER_ROLE);
  });
});
