import { describe, expect, it } from "bun:test";
import {
  ADMIN_ROLE,
  DEFAULT_ROLE,
  hasRole,
  isRole,
  parseRoles,
  PRODUCER_ROLE,
  ROLES,
  USER_ROLE,
} from "../roles";

describe("role catalogue (S5)", () => {
  it("holds every role exactly once", () => {
    // Set equality avoids asserting on a literal-typed length, which the
    // `as const` tuple makes unassignable to `number`.
    expect([...ROLES]).toEqual([...new Set(ROLES)]);
    expect(ROLES).toContain("admin");
    expect(ROLES).toContain("user");
    expect(ROLES).toContain("producer");
  });

  it("keeps the named roles inside the catalogue", () => {
    expect(ROLES).toContain(ADMIN_ROLE);
    expect(ROLES).toContain(USER_ROLE);
    expect(ROLES).toContain(DEFAULT_ROLE);
    expect(ROLES).toContain(PRODUCER_ROLE);
  });

  it("is exactly the three roles the app assigns (S3)", () => {
    // The catalogue is the whole vocabulary (assignment happens only in the seed), so
    // the order and the membership are both part of the decision, not an implementation
    // detail: a role added here and nowhere else would be a typo the gate never sees.
    expect([...ROLES]).toEqual(["user", "admin", "producer"]);
  });

  it("names the producer role without widening the other two (S3)", () => {
    expect(PRODUCER_ROLE).toBe("producer");
    expect(isRole(PRODUCER_ROLE)).toBe(true);
    // The producer trades; it does not curate content (D4). Two names for one role would
    // make a producer an admin by accident, which is the whole point of a third role.
    expect(PRODUCER_ROLE).not.toBe(ADMIN_ROLE);
    expect(PRODUCER_ROLE).not.toBe(USER_ROLE);
    expect(ADMIN_ROLE).toBe("admin");
    // A sign-up now writes the producer role, and the producer is still not an admin:
    // an account created by the public form trades, and curates nothing.
    expect(DEFAULT_ROLE).toBe(PRODUCER_ROLE);
    expect(DEFAULT_ROLE).not.toBe(ADMIN_ROLE);
  });

  it("names the ordinary role without tying it to the sign-up default", () => {
    // Separate names on purpose: authorization lists mean "a user", while the default
    // means "what a sign-up writes". Reusing one for the other would make a change to
    // the sign-up default silently widen or narrow every gate that mentions the ordinary
    // role — which is exactly what this pair of names kept from happening when the
    // default moved to the producer role.
    expect(USER_ROLE).toBe("user");
    expect(DEFAULT_ROLE).toBe(PRODUCER_ROLE);
  });

  it("rejects anything the app would silently fail to honour", () => {
    // A capital letter or a trailing space parses to a role nobody holds, so the
    // request answers 403 with no explanation. The catalogue is what makes that
    // impossible at the write boundary instead of mysterious at the read boundary.
    for (const value of [
      "Admin",
      "ADMIN",
      "admin ",
      " admin",
      "admin,user",
      "admin, user",
      "",
      "owner",
      // The producer role is a catalogue member, and its spelling matters as much as
      // every other one: "Producer" parses to a role nobody holds.
      "Producer",
      "PRODUCER",
      "producer ",
      " producer",
      "producer,admin",
      "producer, admin",
      "produser",
    ]) {
      expect(isRole(value)).toBe(false);
    }
    for (const value of [null, undefined, 1, {}, []]) {
      expect(isRole(value)).toBe(false);
    }
  });

  it("accepts every declared role and nothing more", () => {
    for (const role of ROLES) {
      expect(isRole(role)).toBe(true);
    }
  });
});

/**
 * The comma-separated `role` convention Better Auth stores (S5).
 *
 * The API keeps its own cases against the same implementation: it re-exports these
 * functions rather than holding a copy, and its tests are what prove that. The app reads
 * the same column, so this is the one parser both callers share.
 */
describe("parseRoles", () => {
  it("splits a single role", () => {
    expect(parseRoles("admin")).toEqual(["admin"]);
    expect(parseRoles("user")).toEqual(["user"]);
  });

  it("splits a list and trims each entry", () => {
    expect(parseRoles("user,admin")).toEqual(["user", "admin"]);
    expect(parseRoles("admin, user")).toEqual(["admin", "user"]);
    expect(parseRoles(" admin ")).toEqual(["admin"]);
    expect(parseRoles(" , ,")).toEqual([]);
  });

  it("has no roles to report without a value", () => {
    expect(parseRoles("")).toEqual([]);
    expect(parseRoles("   ")).toEqual([]);
    expect(parseRoles(null)).toEqual([]);
    expect(parseRoles(undefined)).toEqual([]);
  });

  it("trims every kind of surrounding whitespace and drops empty entries", () => {
    expect(parseRoles("\tadmin\t")).toEqual(["admin"]);
    expect(parseRoles(",admin,,")).toEqual(["admin"]);
    expect(parseRoles("admin\n")).toEqual(["admin"]);
    expect(hasRole(",admin,,", ADMIN_ROLE)).toBe(true);
    expect(hasRole("user", "")).toBe(false);
  });

  it("does not correct what it is given", () => {
    // Case and spelling are the caller's problem: guessing a second spelling would
    // widen whatever gate wanted the role.
    expect(parseRoles("Admin")).toEqual(["Admin"]);
    expect(parseRoles("superuser")).toEqual(["superuser"]);
  });
});

describe("hasRole", () => {
  it("matches by membership, not equality", () => {
    expect(hasRole("admin", ADMIN_ROLE)).toBe(true);
    expect(hasRole("user,admin", ADMIN_ROLE)).toBe(true);
    expect(hasRole(" admin ", ADMIN_ROLE)).toBe(true);
    expect(hasRole("user", ADMIN_ROLE)).toBe(false);
  });

  it("holds nothing without a value", () => {
    for (const value of ["", "   ", null, undefined, "Admin", "superuser"]) {
      expect(hasRole(value, ADMIN_ROLE)).toBe(false);
    }
  });
});
