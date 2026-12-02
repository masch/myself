# Role Capability Gating

Delivered on branch `feat/role-capability-gating`: PR #173 open against `main`, CI green except the human broccoli approval, merge pending.

Turn the role model introduced by `user-authentication-and-roles` into an explicit permission model: one role vocabulary shared by the API and the app, an explicit capability matrix that decides what a role may do, and a tab bar where every tab declares which roles may see it.

## Specs

**S1.** Tabs are shown or hidden according to the roles assigned to the signed-in user. The user asked: "ahora que tenemos usuarios con roles, como se podria hacer para que dependiente de los roles de usuarios asignados se muestra algunos de los tabs de la app? Es posible asignar un rol a un tab para que se pueda ver o no?"

**S2.** A tab can be associated with an explicit list of roles. The user asked: "podemos hacer explicito una lista de roles que permitan o no un tab?"

**S3.** The first version covers the two existing roles and writes the list out on every tab. The user asked: "armemos un para arrancar con user y admin, pero explicito en cada tab".

**S4.** The role definition is one explicit definition, usable from the API and the front end. The user asked: "podriuamos unificar la definicion de los roles sean explitio par que sepuedan usar en api y front?"

**S5.** Permissions are expressed as capabilities rather than as roles named inside route code. The user asked: "como seria la funciondad de capacidades/", and after the explanation chose the explicit matrix over a per-capability role list, and accepted the change of the 403 body from the role to the capability.

## Tasks

- **T1** (S4) — shared role vocabulary (`USER_ROLE`, `parseRoles`, `hasRole`) and the `CAPABILITIES` matrix with `can()`. commit `cb596c9`.
- **T2** (S4, S5) — `requireCapability` replaces `requireRole` on the four curated-write routes; the app asks `can(role, "curateContent")`; the seed stops hard-coding a role literal. commit `0acaeff`.
- **T3** (S1, S2, S3) — `TABS` catalogue with `visibleTo` per tab, `AppTabs` shared by both layouts, and the notice that replaces a navigator with no visible tab. commit `306e2a2`.

## Log

**L1.** "ahora que tenemos usuarios con roles, como se podria hacer para que dependiente de los roles de usuarios asignados se muestra algunos de los tabs de la app? Es posible asignar un rol a un tab para que se pueda ver o no?"

**L2.** "podemos hacer explicito una lista de roles que permitan o no un tab?"

**L3.** "armemos un para arrancar con user y admin, pero explicito en cada tab"

**L4.** "podriuamos unificar la definicion de los roles sean explitio par que sepuedan usar en api y front?"

**L5.** "como seria la funciondad de capacidades/"

**L6.** "pero no entiendo como quedan asociados/"

**L7.** "creamos issue y pr/"

**D1 (S1, S2).** `NativeTabs.Trigger` has a `hidden` prop (expo-router 57, `node_modules/expo-router/build/native-tabs/types.d.ts:471`) and a hidden tab cannot be navigated to at all. Dynamically adding or removing triggers is not supported, so the trigger set stays static and visibility is a prop. Visibility is decided before the navigator mounts: the root session gate only mounts this tree for a resolved session.

**D2 (S1).** If every trigger were hidden, expo-router would register zero routes and `NativeBottomTabsNavigator` would dereference `routes[state.index].key`. `visibleTabs(role).length === 0` therefore renders `NoTabAccessNotice` instead of the tab bar. No product path produces that state — a sign-up writes `user`, the seed writes `user` or `admin` — which is exactly why the crash had to be found before merge rather than in production. Found by the independent verifier on the first slice.

**D3 (S3).** All five tabs list `[USER_ROLE, ADMIN_ROLE]`. The mechanism ships now; restricting a specific tab is a one-line change to that tab's `visibleTo` and is deliberately left to a product decision.

**D4 (S4).** `DEFAULT_ROLE` is what a sign-up writes; `USER_ROLE` is the ordinary role in an authorisation list. They are separate names because reusing one for the other would let a change to the sign-up default move every gate that mentions the ordinary role.

**D5 (S4).** The comma-separated `role` convention was parsed twice — in `apps/api/src/middleware/require-role.ts` and in `apps/mobile/src/features/readings/curation-access.ts`. Both now call the shared `parseRoles`/`hasRole`; the API re-exports them so the middleware keeps owning its vocabulary, and `curation-access.ts` was deleted because it was `can(role, "curateContent")` under another name.

**D6 (S5).** The matrix uses explicit role keys, not computed ones. `{ [USER_ROLE]: false }` widens to the role union, the object falls back to an index signature, and the compile-time guarantee S5 rests on is lost — observed as `TS2739` while implementing it.

**D7 (S5).** The 403 body changed from `The "admin" role is required` to `The "curateContent" capability is required`. No consumer of the old string remained in the repository (source, tests, `e2e/`, `docs/`, `openspec/`, `odd/`).

**D8 (S1).** Tab visibility stays role-based rather than capability-based: a visible screen is layout, not permission, and expressing it as capabilities would require inventing `seeSettings`-style entries that gate nothing.

**D9 (evidence).** `make check` green: 1097 mobile tests, 267 API tests, lint with no errors, typecheck, `expo-doctor` 20/20. Two independent verifier runs: the first found D2; the second compared 27 role spellings against the previous `hasRole(role, "admin")` with zero differences and confirmed no stale consumer of D7.

**D11 (review round).** The automated review left one actionable finding: the `AppTabs` comment promised a navigator reset on every role change. The finding's mechanism was wrong — the library does key its tab view on the visible route keys (`node_modules/expo-router/build/native-tabs/NativeBottomTabsNavigator.js:102,146`), so the reset does happen when a role change alters the visible set — but the comment was still inaccurate, because today both roles see the same five tabs and no reset occurs. Corrected in `8a19e2c` with the condition stated. The review also passed the two things a human should weigh: the 403 body is a client-facing contract, and `requireRole` disappeared without leaving an alternative gate.

**D10 (open item).** The native RDD review never started for this candidate: after the intended-untracked selection the provider returns `stop / managed_assets_outdated`, and its own `gentle-ai sync --agent pi` continuation did not clear the stale digest. The review is therefore absent, not passed; the two independent verifier runs are the only outside view this change has had.

- **Completion & Delivery**:
  - Shared role vocabulary, `CAPABILITIES` matrix and `can()` in `packages/shared/src/modules/auth/`.
  - `requireCapability` gates the four curated-write routes; the app asks `can(role, "curateContent")`; `curation-access.ts` and its test deleted.
  - `TABS` catalogue with `visibleTo` per tab, one `AppTabs` for both layouts, and `NoTabAccessNotice` for a session no tab allows.
  - Verified with `make check`: 1097 mobile tests, 267 API tests, lint, typecheck, `expo-doctor` 20/20. Two independent verifier runs, no blocker.
  - Tracking issue [#172](https://github.com/masch/myself/issues/172); delivery on feature branch `feat/role-capability-gating` (5 commits: `cb596c9`, `0acaeff`, `306e2a2`, this document, and `8a19e2c` for the review finding).
  - The native RDD review was not obtained: the provider stops at `managed_assets_outdated` and its own sync continuation does not clear it (see D10). The reviewer should treat this as "no native review", not "native review passed".
