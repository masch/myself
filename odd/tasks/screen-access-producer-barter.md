# Screen Access, the Producer Role and Barter as a Tab

Extends the permission matrix from the tab bar to every authenticated screen, adds a third
role, and promotes barter to a tab — which requires the simulation notice to move from the
tab layout into the screens that actually need a local database.

## Specs

**S1.** Access is validated for every screen, not only for the tabs. The user asked: "queres que sea una vlaidacion real para todos las pantallas por tab".

**S2.** Barter becomes a new tab, restricted by a new role. The user asked: "esa debe ser un tab nuevo que se retringido por un rol nuevo".

**S3.** The new role is `producer`, with its own seed identity: `ROLES` becomes `["user", "admin", "producer"]` and a new `PRODUCER_USER_ID` identity is seeded, mirrored locally and covered by the seed tests. Chosen by the user over reusing the demo identity or leaving barter admin-only.

**S4.** Barter enters as a tab and the simulation guard moves out of the tab layout into the screens that need a local database, so the simulation tab keeps working instead of losing barter. Chosen by the user over leaving barter in the root stack.

## Tasks

- **T1** (S1) — `SCREEN_ACCESS` replaces `TAB_ACCESS`: one row per authenticated route, `ScreenName` is its key type, `canSeeScreen` replaces `canSeeTab`, every row still decides every role. One guard in the authenticated tree redirects a session that may not see the current route, and a test walks `src/app/**` so a route without a row — or a row without a route — fails. Anonymous routes (sign-in, sign-up, forgot-password, reset-password, verify-email) are listed explicitly and excluded by construction.
- **T2** (S3) — `producer` joins the catalogue with `PRODUCER_ROLE`, a shared identity, the API seed, the local mirror and the seed tests. Every row of both matrices must decide it, which is the compile-time cost the shape is designed to charge.
- **T3** (S2, S4) — `barter.tsx` moves into `(tabs)` with its icon and label, its row allows `admin` and `producer`, the two tab layouts stop replacing the whole navigator, and the five screens that use SQLite wrap their content in `RequiresLocalDatabase`.

## Log

**L1.** "evaluemos, queres que sea una vlaidacion real para todos las pantallas por tab y aprovechemos de barter. en realidad esa debe ser un tab nuevo que se retringido por un rol nuevo"

**L2.** On being asked how the other tabs relate to their screens, the user asked: "como son los otros tabs ahora con sus pantalla correspondiente?" — the answer given was that a tab is one route file, the group `(tabs)` does not appear in the URL, and screens outside the group are pushed on top of the tab bar (readings + `reading-modal` is the precedent). The user then chose barter as a tab with the notice moved per screen.

**L3.** The user chose `producer` with a new seed identity over reusing the demo identity and over leaving barter admin-only.

**D1.** `SCREEN_ACCESS` keeps the tab bar's existing behaviour and widens it: a tab is a screen that also appears in the tab bar. The tab catalogue keeps its order and icons, and `TabSpec.name` becomes `ScreenName`, so the navigator still cannot decide anything.

**D2.** Not every screen can be described by roles. `sign-in`, `sign-up`, `forgot-password`, `reset-password` and `verify-email` are registered outside the session gate on purpose, because a person following an emailed link has no session yet. They are an explicit list, not an omission: the structural test asserts that the route tree is exactly the matrix plus that list, so a new screen cannot fall into the anonymous gap unnoticed. That list turned out to hold two different things, and the guard has to tell them apart: the routes a link opens (`forgot-password`, `reset-password`, `verify-email`) are reachable **with** a session, because the person following the link is usually already signed in, so the guard leaves them alone; `sign-in` and `sign-up` are the visitor's branch and a session that reaches them is sent home. Exempting the whole list — the obvious reading of "anonymous routes" — would have shown a signed-in person a sign-in form; asking the matrix about the link routes, which is what the first version did, sent them home and made a reset form unreachable.

**D3.** The guard belongs in one place. A per-screen check would be twenty places that can silently disagree, which is the defect this whole line of work exists to remove. The guard reads the current route, asks the matrix, and redirects to a safe screen when the answer is no — the redirect target must itself be a row the session is allowed to see, or the guard loops.

**D4.** `producer` is not an admin. `curateContent` stays admin-only, so a producer sees their own trading surface and cannot write curated content. Barter's row is `{ user: false, admin: true, producer: true }`.

**D5.** Barter's data is device-local: `features/barter` talks to no API. Restricting the screen is therefore product behaviour, not data protection — a device owner can still read the local database. The API remains the only enforcement point for anything that leaves the device, and barter is not that.

**D6 (evidence).** `make check` green before this work: 1091 mobile tests, 267 API tests, lint with no errors, typecheck, `expo-doctor` 20/20. PR #175 (the matrix consolidation) was merged separately; this document starts from that state.

**D7 (simulation tab).** A simulation tab has no session, so the tab bar there is rendered with `PRODUCER_ROLE`. Without a role the matrix would hide every tab and the gondola would be unreachable from the very tab that exists to view it. The consequence is coupling worth knowing: if barter's row ever stops allowing `producer`, a simulation tab focused on `/barter` hits the library's hidden-focused-tab throw in development, and nothing redirects it because no guard is mounted in that tree. Four tests and two e2e specs catch the row edit before a browser does; no compile-time guard exists.

**D8 (render before effect).** With the first restricted row, a plain user opening `/barter` by deep link or typed URL made `NativeTabs` throw during render — the focused route was hidden — before the guard's effect could redirect. `SessionTabs` now withholds the navigator while the same `decideScreenAccess` refuses the current route, so the navigator is never handed that state; the guard then replaces the route within the tick. The gate renders `NoTabAccessNotice` for `unreachable` on purpose: a role that sees nothing should be told why, not shown a blank frame for a tick.

**D9 (evidence).** `make check` green on the final slice: 1113 mobile tests, 275 API tests, 141 shared tests, lint with no errors, typecheck, `expo-doctor` 20/20. Commits: `56b55fa` (T1 screens and guard), `5ff3fba` (T2 producer role and seed), `b9b88d8` (T3 barter as a tab), `e64dcb9` (this document). The browser suite was run: 53 Playwright specs pass, including the simulation tab bar and the two-tab barter specs. One spec needed scoping and no assertion was weakened — a simulation tab now renders the tab bar, so each database-backed tab mounts its own notice and the assertion had to name the tab panel instead of counting notices app-wide. Still proven only by typecheck and the pure decision tests: the gate component's own render in the authenticated tree.

- **Completion & Delivery**:
  - T1 (`56b55fa`): `SCREEN_ACCESS` (one row per authenticated route), `canSeeScreen`, the single route guard, the structural route-tree test and the tab gate.
  - T2 (`5ff3fba`): `producer` in `ROLES`, its shared identity, the AppConfig credential binding documented in `.dev.vars.example`, and the extended seed tests.
  - T3 (`b9b88d8`): barter as a tab restricted to `admin` and `producer`, `RequiresLocalDatabase` around the five SQLite screens, the tab layouts no longer replacing the navigator, and the Home card gated on the same question.
  - Verified with `make check` on each slice. Native RDD review unavailable: the provider still stops at `managed_assets_outdated`.
