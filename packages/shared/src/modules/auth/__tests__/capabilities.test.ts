import { describe, expect, it } from "bun:test";
import { CAPABILITIES, can } from "../capabilities";
import { ADMIN_ROLE, ROLES, USER_ROLE } from "../roles";

/**
 * The capability table.
 *
 * A capability says what a role may do; a role is only how it was assigned. The point of
 * the table is that no cell is answered by omission: the type requires every role in every
 * capability, and this asserts the same thing at runtime so the guarantee survives a type
 * widening somewhere else.
 */
describe("capability table", () => {
  it("decides every catalogue role in every capability", () => {
    for (const [capability, byRole] of Object.entries(CAPABILITIES)) {
      expect(`${capability}:${Object.keys(byRole).sort()}`).toBe(
        `${capability}:${[...ROLES].sort()}`,
      );
      for (const role of ROLES) {
        expect(typeof byRole[role]).toBe("boolean");
      }
    }
  });

  it("declares at least one capability", () => {
    expect(Object.keys(CAPABILITIES).length).toBeGreaterThan(0);
  });
});

describe("can", () => {
  it("answers from the table, not from the role's name", () => {
    expect(can(USER_ROLE, "curateContent")).toBe(false);
    expect(can(ADMIN_ROLE, "curateContent")).toBe(true);
  });

  it("reads the roles a session holds, not the whole string", () => {
    for (const role of ["admin", "user,admin", "admin, user", " admin "]) {
      expect(`${role} -> ${can(role, "curateContent")}`).toBe(
        `${role} -> true`,
      );
    }
  });

  it("holds nothing without a usable role", () => {
    for (const role of [
      null,
      undefined,
      "",
      "   ",
      "Admin",
      "ADMIN",
      "superuser",
      "administrator",
      "superadmin",
    ]) {
      expect(`${String(role)} -> ${can(role, "curateContent")}`).toBe(
        `${String(role)} -> false`,
      );
    }
  });

  it("judges each role the value carries on its own", () => {
    // A role the table does not know adds nothing, and does not erase a role it does.
    expect(can("user,editor", "curateContent")).toBe(false);
    expect(can("editor,admin", "curateContent")).toBe(true);
    expect(can("superuser", "curateContent")).toBe(false);
  });
});
