import { describe, expect, it } from "bun:test";
import {
  ANONYMOUS_ROUTES,
  CAPABILITIES,
  can,
  canSeeScreen,
  LINK_ROUTES,
  SCREEN_ACCESS,
  SESSION_FREE_ROUTES,
  type RoleMatrix,
  type ScreenName,
} from "../permissions";
import { ADMIN_ROLE, PRODUCER_ROLE, ROLES, USER_ROLE } from "../roles";

/**
 * One module, two matrices, one resolution rule.
 *
 * `CAPABILITIES` answers "what may this role do"; `SCREEN_ACCESS` answers what may this
 * role see, for every screen of the authenticated tree and not only for the tabs. Both are
 * explicit per role, and neither answer can be given anywhere else: the navigation layer
 * holds presentation only, and it names a screen that must exist here.
 */
const MATRICES: [string, RoleMatrix][] = [
  ["CAPABILITIES", CAPABILITIES],
  ["SCREEN_ACCESS", SCREEN_ACCESS],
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

  it("gives every catalogue role at least one visible screen", () => {
    // A role that can see nothing is a broken assignment, not a policy: it would land on
    // the "no access" notice with no way out, and the route guard would have nowhere to
    // redirect it. Capabilities are deliberately not asserted here — a role holding no
    // capability at all is a legitimate state.
    for (const role of ROLES) {
      const seesSomething = Object.entries(SCREEN_ACCESS).some(
        ([, byRole]) => byRole[role] === true,
      );
      expect(`${role} -> ${seesSomething}`).toBe(`${role} -> true`);
    }
  });

  it("leaves the producer the gondola, the settings tab and the screens they open", () => {
    // S3 adds the role, and the request pins what it sees: the gondola and the screens the
    // gondola opens. Settings is the one exception, and it is a usability one rather than a
    // trading one: sign-out lives there and nowhere else, so denying it would leave a
    // producer with no way to end its own session. Every other row denies the producer.
    const producerSees = new Set<ScreenName>([
      "barter",
      "barter-inbox",
      "barter-trade/[id]",
      "settings",
      // Settings opens the showcase, so the row it opens follows the row that opens it.
      "dev-showcase",
    ]);
    for (const screen of Object.keys(SCREEN_ACCESS) as ScreenName[]) {
      expect(`${screen}:${canSeeScreen(PRODUCER_ROLE, screen)}`).toBe(
        `${screen}:${producerSees.has(screen)}`,
      );
    }
  });
});

describe("can — actions", () => {
  it("answers from the matrix, not from the role's name", () => {
    expect(can(USER_ROLE, "curateContent")).toBe(false);
    expect(can(ADMIN_ROLE, "curateContent")).toBe(true);
  });

  it("does not let a producer write curated content (D4)", () => {
    // A producer trades; curating content stays admin-only. Asking for the capability
    // rather than the role is what lets this answer a second role without a new gate.
    expect(can(PRODUCER_ROLE, "curateContent")).toBe(false);
    expect(CAPABILITIES.curateContent[PRODUCER_ROLE]).toBe(false);
    // Holding the producer role alongside another one still answers per role.
    expect(can("user,producer", "curateContent")).toBe(false);
    expect(can("producer,admin", "curateContent")).toBe(true);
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

describe("canSeeScreen — navigation", () => {
  it("answers from the same matrix shape as an action", () => {
    for (const screen of Object.keys(
      SCREEN_ACCESS,
    ) as (keyof typeof SCREEN_ACCESS)[]) {
      expect(`${screen} user -> ${canSeeScreen(USER_ROLE, screen)}`).toBe(
        `${screen} user -> ${SCREEN_ACCESS[screen][USER_ROLE]}`,
      );
      expect(`${screen} admin -> ${canSeeScreen(ADMIN_ROLE, screen)}`).toBe(
        `${screen} admin -> ${SCREEN_ACCESS[screen][ADMIN_ROLE]}`,
      );
    }
  });

  it("reads the roles a session holds, not the whole string", () => {
    expect(canSeeScreen("user,admin", "settings")).toBe(true);
    expect(canSeeScreen(" admin ", "settings")).toBe(true);
  });

  it("covers the screens outside the tab group, not only the tabs", () => {
    // The matrix used to answer for five tab routes; a screen reached from anywhere else
    // had no row at all, so nothing could restrict it.
    for (const screen of [
      "barter",
      "barter-inbox",
      "barter-trade/[id]",
      "dev-showcase",
      "modal",
      "reading-modal",
    ] as const) {
      expect(`${screen}:${canSeeScreen(USER_ROLE, screen)}`).toBe(
        `${screen}:${SCREEN_ACCESS[screen][USER_ROLE]}`,
      );
    }
  });

  it("lets the admin see every screen, gondola included", () => {
    // The request's other half, asserted literally rather than through a generic loop: the
    // admin is the one role whose row is `true` everywhere, and a row that quietly closed
    // would make the gondola unreachable by everyone.
    const screens = Object.keys(SCREEN_ACCESS) as ScreenName[];
    expect(screens.filter((s) => !canSeeScreen(ADMIN_ROLE, s))).toEqual([]);
    expect("barter" in SCREEN_ACCESS).toBe(true);
  });

  it("restricts barter to the admin and the producer", () => {
    // Barter became a tab and the first restricted row of the matrix (S2, S4). The gondola is
    // the trading surface: the producer owns it and the admin may look, while the ordinary
    // role sees every other tab and not this one. The row is the whole restriction — nothing
    // in the navigation layer repeats it.
    expect(canSeeScreen(USER_ROLE, "barter")).toBe(false);
    expect(canSeeScreen(ADMIN_ROLE, "barter")).toBe(true);
    expect(canSeeScreen(PRODUCER_ROLE, "barter")).toBe(true);
    // The screens the gondola opens answer the same way, or the restriction is a front door
    // with the back door open.
    for (const screen of ["barter-inbox", "barter-trade/[id]"] as const) {
      expect(`${screen}/user:${canSeeScreen(USER_ROLE, screen)}`).toBe(
        `${screen}/user:false`,
      );
      expect(`${screen}/producer:${canSeeScreen(PRODUCER_ROLE, screen)}`).toBe(
        `${screen}/producer:true`,
      );
    }
    // A value carrying several roles is judged per role and any held role wins, so a user
    // that is also an admin still opens the gondola — the admin row is the reason.
    expect(canSeeScreen(`${USER_ROLE},${PRODUCER_ROLE}`, "barter")).toBe(true);
    expect(canSeeScreen(`${USER_ROLE},${ADMIN_ROLE}`, "barter")).toBe(true);
  });

  it("lets every role but the producer see the practice tab, and keeps the two URLs it holds reachable", () => {
    // A native tab bar holds five tabs, so the two practice screens became one tab (T4).
    // The tab is a row like any other — every role but the producer practices, since the
    // producer's rows are the gondola's — and the two URLs are still rows of their own,
    // because they are still deep links that open the same content.
    expect(SCREEN_ACCESS.practice).toEqual({
      user: true,
      admin: true,
      producer: false,
    });
    for (const screen of ["meditation", "reflections"] as const) {
      expect(`${screen}/user:${canSeeScreen(USER_ROLE, screen)}`).toBe(
        `${screen}/user:true`,
      );
      expect(`${screen}/producer:${canSeeScreen(PRODUCER_ROLE, screen)}`).toBe(
        `${screen}/producer:false`,
      );
    }
  });

  it("lists a shared reading among the routes a link opens (T7)", () => {
    // A reading is curated public content: the link has to open with no session, and it
    // must not bounce a signed-in reader either, so the entry belongs with the link
    // landings rather than with the visitor-only routes. Its row is written with the
    // placeholder the route file has, because that is what the address carries as a value.
    expect(LINK_ROUTES as readonly string[]).toContain("reading/[id]");
    expect(SESSION_FREE_ROUTES as readonly string[]).not.toContain(
      "reading/[id]",
    );
    expect(ANONYMOUS_ROUTES as readonly string[]).toContain("reading/[id]");
  });

  it("leaves the routes outside the session gate to their own list", () => {
    // They are not screens of the authenticated tree: a person following an emailed link
    // has no session yet, so a row here would describe a session that cannot exist.
    for (const route of ANONYMOUS_ROUTES) {
      expect(`${route}:${Object.hasOwn(SCREEN_ACCESS, route)}`).toBe(
        `${route}:false`,
      );
      expect(`${route}:${canSeeScreen(USER_ROLE, route as never)}`).toBe(
        `${route}:false`,
      );
    }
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
      for (const screen of Object.keys(
        SCREEN_ACCESS,
      ) as (keyof typeof SCREEN_ACCESS)[]) {
        expect(`${String(role)}/${screen}:${canSeeScreen(role, screen)}`).toBe(
          `${String(role)}/${screen}:false`,
        );
      }
      expect(can(role, "curateContent")).toBe(false);
    }
  });

  it("fails closed for a key the matrix does not hold", () => {
    // The typed surface cannot produce these; a value read from data still can.
    expect(canSeeScreen("admin", "notAScreen" as never)).toBe(false);
    expect(can("admin", "notACapability" as never)).toBe(false);
  });
});
