import { describe, expect, it } from "bun:test";
import {
  ADMIN_ROLE,
  LINK_ROUTES,
  PRODUCER_ROLE,
  ROLES,
  SCREEN_ACCESS,
  USER_ROLE,
  type RoleMatrix,
} from "@myself/shared";
import {
  decideScreenAccess,
  screenHref,
  screenNameFromFile,
  screenNameFromSegments,
} from "../screen-access";

/**
 * The guard of the authenticated tree (S1, T1).
 *
 * Access used to be asked once, by the tab bar, so a screen outside the tab group was
 * readable by anybody the session gate let in. The decision now belongs to one pure helper
 * that takes the current route, the role and the matrix — the matrix is a parameter, not an
 * import, so a restriction can be exercised while every real row still allows everybody.
 *
 * The redirect target is the part worth pinning: a guard that sends a session to a screen
 * the same guard refuses it is an infinite loop, so every denial here is followed through
 * the matrix a second time.
 */

/** The route segments the router hands a screen: `(tabs)` is a group, not a URL part. */
function segmentsFor(screen: string): string[] {
  return screen.split("/");
}

/** One matrix that denies `settings` and `modal` to a plain user, everything else unchanged. */
const RESTRICTED: RoleMatrix = {
  ...SCREEN_ACCESS,
  settings: { user: false, admin: true, producer: true },
  modal: { user: false, admin: true, producer: true },
};

describe("screen names", () => {
  it("reads the route name a screen file answers", () => {
    // The extra `__tests__` and `_layout` files are excluded before this is called; what
    // matters is that a group segment is not part of a route's name and that a nested route
    // keeps its placeholder.
    for (const [path, screen] of [
      ["index.tsx", "index"],
      ["(tabs)/readings.tsx", "readings"],
      ["modal.tsx", "modal"],
      ["barter-trade/[id].tsx", "barter-trade/[id]"],
    ] as const) {
      expect(`${path} -> ${screenNameFromFile(path)}`).toBe(
        `${path} -> ${screen}`,
      );
    }
  });

  it("reads the screen name the current route answers", () => {
    for (const [segments, screen] of [
      [[], "index"],
      [["(tabs)"], "index"],
      [["(tabs)", "index"], "index"],
      [["(tabs)", "settings"], "settings"],
      [["modal"], "modal"],
      [["barter-trade", "[id]"], "barter-trade/[id]"],
    ] as const) {
      expect(
        `${JSON.stringify(segments)} -> ${screenNameFromSegments(segments)}`,
      ).toBe(`${JSON.stringify(segments)} -> ${screen}`);
    }
  });
});

describe("decideScreenAccess — the authenticated tree's guard", () => {
  it("keeps every screen for every role its row allows", () => {
    // The guard reads the same row the tab bar reads, so the answer per role is the row's
    // answer: `stay` where the role is allowed, `redirect` where it is not. Until T3 every
    // row allowed everybody and this was a list of `stay`; barter is the first row that
    // makes the second half of the sentence observable.
    for (const role of ROLES) {
      for (const screen of Object.keys(SCREEN_ACCESS)) {
        const decision = decideScreenAccess(
          SCREEN_ACCESS,
          segmentsFor(screen),
          role,
        );
        const allowed =
          SCREEN_ACCESS[screen as keyof typeof SCREEN_ACCESS][role];
        expect(`${role}/${screen}:${decision.kind}`).toBe(
          `${role}/${screen}:${allowed ? "stay" : "redirect"}`,
        );
      }
    }
  });

  it("redirects the ordinary role away from the barter tab", () => {
    // Barter is a tab now, so the tab bar hides it — but a URL reaches a tab without the
    // tab bar, and that is what the guard exists for. The decision is asserted, not the
    // wiring: the authenticated tree mounts this guard beside the navigator.
    expect(
      decideScreenAccess(SCREEN_ACCESS, ["(tabs)", "barter"], USER_ROLE),
    ).toEqual({ kind: "redirect", screen: "index" });
    expect(
      decideScreenAccess(SCREEN_ACCESS, ["(tabs)", "barter"], ADMIN_ROLE),
    ).toEqual({ kind: "stay", screen: "barter" });
    expect(
      decideScreenAccess(SCREEN_ACCESS, ["(tabs)", "barter"], PRODUCER_ROLE),
    ).toEqual({ kind: "stay", screen: "barter" });
  });

  it("sends the producer to its first tab from a tab it may not see", () => {
    // The producer's rows are the gondola's plus settings, and the fallback resolves a refusal
    // with the same matrix — declaration order makes that the gondola, not `/`. Asking the
    // matrix for the target is what keeps this redirect from looping.
    for (const tab of ["index", "practice", "readings"]) {
      expect(
        decideScreenAccess(SCREEN_ACCESS, ["(tabs)", tab], PRODUCER_ROLE),
      ).toEqual({ kind: "redirect", screen: "barter" });
    }
    // Settings is allowed, because it is the only surface that can end a session.
    expect(
      decideScreenAccess(SCREEN_ACCESS, ["(tabs)", "settings"], PRODUCER_ROLE),
    ).toEqual({ kind: "stay", screen: "settings" });
  });

  it("resolves a nested route to the row written with its placeholder", () => {
    // The router hands the value, never `[id]`, so a row written as `barter-trade/[id]` is
    // only reachable if the guard accepts the placeholder it was declared with.
    const decision = decideScreenAccess(
      SCREEN_ACCESS,
      ["barter-trade", "trade-7"],
      ADMIN_ROLE,
    );
    expect(decision).toEqual({ kind: "stay", screen: "barter-trade/[id]" });
  });

  it("denies the ordinary role the trade screens the gondola denies it", () => {
    // The gondola is closed to `user`; the screens it opens must be closed too, or the row
    // above becomes a promise the verdict below breaks. The producer owns both, so its own
    // refusal is the other way round and lives in the tab cases above.
    for (const segments of [["barter-inbox"], ["barter-trade", "trade-7"]]) {
      const decision = decideScreenAccess(SCREEN_ACCESS, segments, USER_ROLE);
      expect(`${segments.join("/")}:${JSON.stringify(decision)}`).toBe(
        `${segments.join("/")}:${JSON.stringify({ kind: "redirect", screen: "index" })}`,
      );
      for (const role of [ADMIN_ROLE, PRODUCER_ROLE]) {
        expect(decideScreenAccess(SCREEN_ACCESS, segments, role).kind).toBe(
          "stay",
        );
      }
    }
  });

  it("redirects a screen the session's role may not see", () => {
    expect(
      decideScreenAccess(RESTRICTED, ["(tabs)", "settings"], USER_ROLE),
    ).toEqual({ kind: "redirect", screen: "index" });
    // The same screen, the role the row allows: the matrix is the whole answer.
    expect(
      decideScreenAccess(RESTRICTED, ["(tabs)", "settings"], ADMIN_ROLE),
    ).toEqual({ kind: "stay", screen: "settings" });
  });

  it("sends a route the matrix does not know to a screen it may see", () => {
    // Fails closed, and lands somewhere usable rather than on a dead end.
    expect(
      decideScreenAccess(SCREEN_ACCESS, ["not-a-route"], USER_ROLE),
    ).toEqual({ kind: "redirect", screen: "index" });
    // The anonymous routes are not rows, so a session that reaches one is moved away: they
    // belong to the branch outside the gate, never to this tree.
    expect(decideScreenAccess(SCREEN_ACCESS, ["sign-in"], USER_ROLE)).toEqual({
      kind: "redirect",
      screen: "index",
    });
  });

  it("stays put when no screen allows the session at all", () => {
    // A redirect needs a reachable target; without one the guard must not invent a route.
    // The "no access" surface belongs to the tab bar, which renders it for this state.
    const closed: RoleMatrix = {
      index: { user: false, admin: false, producer: false },
    };
    expect(decideScreenAccess(closed, [], USER_ROLE)).toEqual({
      kind: "unreachable",
    });
    expect(decideScreenAccess(SCREEN_ACCESS, [], null)).toEqual({
      kind: "unreachable",
    });
    expect(decideScreenAccess(SCREEN_ACCESS, [], "superuser")).toEqual({
      kind: "unreachable",
    });
  });
});

describe("the guard cannot loop", () => {
  it("redirects to a screen the same guard keeps", () => {
    let denials = 0;

    for (const screen of Object.keys(SCREEN_ACCESS)) {
      const first = decideScreenAccess(
        RESTRICTED,
        segmentsFor(screen),
        USER_ROLE,
      );
      if (first.kind === "stay") {
        continue;
      }

      // A denial must always name somewhere to go, or the session stays on a screen it may
      // not see with nothing explaining why.
      expect(`${screen}:${first.kind}`).toBe(`${screen}:redirect`);
      const target = first.kind === "redirect" ? first.screen : "";
      denials += 1;

      // The proof: the target's own route segments are decided again and kept. A target the
      // matrix refused would be redirected from in turn, and the second redirect would point
      // back here — the loop this test exists to rule out.
      expect(`${screen} -> ${target}:${screenHref(target)}`).toBe(
        `${screen} -> ${target}:${target === "index" ? "/" : `/${target}`}`,
      );
      expect(
        decideScreenAccess(RESTRICTED, segmentsFor(target), USER_ROLE),
      ).toEqual({ kind: "stay", screen: target });
    }

    // Every row that denies this role must have been exercised, or the loop was never
    // reached. Derived from the matrix rather than counted by hand: this matrix denies
    // `settings` and `modal`, and it spreads the real one, which denies `barter` too.
    const denied = Object.keys(RESTRICTED).filter(
      (screen) => !RESTRICTED[screen][USER_ROLE],
    ).length;
    expect(denials).toBe(denied);
  });

  it("keeps the target of an unknown route too", () => {
    const decision = decideScreenAccess(RESTRICTED, ["not-a-route"], USER_ROLE);
    const target = decision.kind === "redirect" ? decision.screen : "";
    expect(
      decideScreenAccess(RESTRICTED, segmentsFor(target), USER_ROLE),
    ).toEqual({ kind: "stay", screen: target });
  });
});

/**
 * The routes a link opens (D2).
 *
 * `reset-password` and `verify-email` are reachable *with* a session — that is the whole
 * reason they are registered outside the protected groups: the person who follows the link
 * in their email is usually already signed in on that device. The guard is mounted by
 * session mode, not by route, so it sees them, and a matrix lookup would find no row and
 * bounce them home: a reset form that never appears, or an address that never verifies.
 */
describe("the guard and the routes a link opens", () => {
  for (const route of LINK_ROUTES) {
    it(`leaves /${route} alone, for every role and for none`, () => {
      for (const role of [...ROLES, null, undefined]) {
        expect(
          `${String(role)}/${route}:${JSON.stringify(decideScreenAccess(SCREEN_ACCESS, [route], role))}`,
        ).toBe(
          `${String(role)}/${route}:${JSON.stringify({ kind: "stay", screen: route })}`,
        );
      }
    });
  }

  it("still sends a session away from the visitor-only screens", () => {
    // The other half of D2: `sign-in` and `sign-up` belong to the branch with no session,
    // so a session that reaches them is better off home.
    for (const route of ["forgot-password", "sign-in", "sign-up"]) {
      expect(decideScreenAccess(SCREEN_ACCESS, [route], USER_ROLE)).toEqual({
        kind: "redirect",
        screen: "index",
      });
    }
  });

  it("still fails closed for something that is neither", () => {
    // Exempting the anonymous list must not turn the guard into a pass-through.
    expect(
      decideScreenAccess(SCREEN_ACCESS, ["not-a-route"], USER_ROLE).kind,
    ).toBe("redirect");
    expect(
      decideScreenAccess(SCREEN_ACCESS, ["(tabs)", "barter"], USER_ROLE).kind,
    ).toBe("redirect");
  });
});

/**
 * A shared reading (T7).
 *
 * A meditation reading is curated public content, so its address has to open for a person
 * who has no session — and stay open for one who does, which is why it is listed beside the
 * reset and verification landings rather than among the visitor-only routes. The router
 * hands the *value* the address carries (`reading/b000…`) where the route file says
 * `reading/[id]`, so the guard has to match that row by shape: an exact-name comparison
 * sees `reading/b000…`, finds nothing in a list written as `reading/[id]`, and would send a
 * perfectly good link home.
 */
describe("the guard and a shared reading link", () => {
  const READING_ID = "b0000000-0000-4000-8000-000000000001";

  it("keeps the address a shared link carries, for every role and for none", () => {
    for (const role of [...ROLES, null, undefined]) {
      const decision = decideScreenAccess(
        SCREEN_ACCESS,
        ["reading", READING_ID],
        role,
      );
      expect(`${String(role)}:${JSON.stringify(decision)}`).toBe(
        `${String(role)}:${JSON.stringify({ kind: "stay", screen: `reading/${READING_ID}` })}`,
      );
    }
  });

  it("does not read the folder, or a longer path, as that reading", () => {
    // The placeholder stands for exactly one segment: `/reading` names no reading, and the
    // address of something below it is not the route the row describes.
    for (const segments of [["reading"], ["reading", READING_ID, "extra"]]) {
      expect(
        `${segments.join("/")}:${decideScreenAccess(SCREEN_ACCESS, segments, USER_ROLE).kind}`,
      ).toBe(`${segments.join("/")}:redirect`);
    }
  });
});
