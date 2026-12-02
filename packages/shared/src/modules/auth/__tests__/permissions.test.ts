import { describe, expect, it } from "bun:test";
import {
  CAPABILITIES,
  can,
  canSeeTab,
  TAB_ACCESS,
  type RoleMatrix,
} from "../permissions";
import { ADMIN_ROLE, ROLES, USER_ROLE } from "../roles";

/**
 * One module, two matrices, one resolution rule.
 *
 * `CAPABILITIES` answers "what may this role do"; `TAB_ACCESS` answers "what may this
 * role see". Both are explicit per role, and neither answer can be given anywhere else:
 * the navigation layer holds presentation only, and it names a tab that must exist here.
 */
const MATRICES: [string, RoleMatrix][] = [
  ["CAPABILITIES", CAPABILITIES],
  ["TAB_ACCESS", TAB_ACCESS],
];

describe("matrices", () => {
  for (const [name, matrix] of MATRICES) {
    it(`${name}: decides every catalogue role in every row`, () => {
      // A row that omits a role would answer a permission nobody decided.
      for (const [row, byRole] of Object.entries(matrix)) {
        expect(`${name}/${row}:${Object.keys(byRole).sort()}`).toBe(
          `${name}/${row}:${[...ROLES].sort()}`,
        );
        for (const role of ROLES) {
          expect(typeof byRole[role]).toBe("boolean");
        }
      }
    });

    it(`${name}: declares at least one row`, () => {
      expect(Object.keys(matrix).length).toBeGreaterThan(0);
    });
  }

  it("gives every catalogue role at least one visible tab", () => {
    // A role that can see nothing is a broken assignment, not a policy: it would land on
    // the "no access" notice with no way out. Capabilities are deliberately not asserted
    // here — a role holding no capability at all is a legitimate state.
    for (const role of ROLES) {
      const seesSomething = Object.entries(TAB_ACCESS).some(
        ([, byRole]) => byRole[role] === true,
      );
      expect(`${role} -> ${seesSomething}`).toBe(`${role} -> true`);
    }
  });
});

describe("can — actions", () => {
  it("answers from the matrix, not from the role's name", () => {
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

  it("judges each role the value carries on its own", () => {
    expect(can("user,editor", "curateContent")).toBe(false);
    expect(can("editor,admin", "curateContent")).toBe(true);
    expect(can("superuser", "curateContent")).toBe(false);
  });
});

describe("canSeeTab — navigation", () => {
  it("answers from the same matrix shape as an action", () => {
    for (const tab of Object.keys(TAB_ACCESS) as (keyof typeof TAB_ACCESS)[]) {
      expect(`${tab} user -> ${canSeeTab(USER_ROLE, tab)}`).toBe(
        `${tab} user -> ${TAB_ACCESS[tab][USER_ROLE]}`,
      );
      expect(`${tab} admin -> ${canSeeTab(ADMIN_ROLE, tab)}`).toBe(
        `${tab} admin -> ${TAB_ACCESS[tab][ADMIN_ROLE]}`,
      );
    }
  });

  it("reads the roles a session holds, not the whole string", () => {
    expect(canSeeTab("user,admin", "settings")).toBe(true);
    expect(canSeeTab(" admin ", "settings")).toBe(true);
  });
});

describe("the rule both matrices share", () => {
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
      for (const tab of Object.keys(
        TAB_ACCESS,
      ) as (keyof typeof TAB_ACCESS)[]) {
        expect(`${String(role)}/${tab}:${canSeeTab(role, tab)}`).toBe(
          `${String(role)}/${tab}:false`,
        );
      }
      expect(can(role, "curateContent")).toBe(false);
    }
  });

  it("fails closed for a key the matrix does not hold", () => {
    // The typed surface cannot produce these; a value read from data still can.
    expect(canSeeTab("admin", "notATab" as never)).toBe(false);
    expect(can("admin", "notACapability" as never)).toBe(false);
  });
});
