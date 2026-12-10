# Role Capability Gating

Delivered on branch `feat/role-capability-gating`: PR #173 open against `main`, CI green except the human broccoli approval, merge pending.

Turn the role model introduced by `user-authentication-and-roles` into an explicit permission model: one role vocabulary shared by the API and the app, an explicit capability matrix that decides what a role may do, and a tab bar where every tab declares which roles may see it.

## Specs

**S1.** Tabs are shown or hidden according to the roles assigned to the signed-in user. The user asked: "ahora que tenemos usuarios con roles, como se podria hacer para que dependiente de los roles de usuarios asignados se muestra algunos de los tabs de la app? Es posible asignar un rol a un tab para que se pueda ver o no?"

**S2.** A tab can be associated with an explicit list of roles. The user asked: "podemos hacer explicito una lista de roles que permitan o no un tab?"

**S3.** The first version covers the two existing roles and writes the list out on every tab. The user asked: "armemos un para arrancar con user y admin, pero explicito en cada tab".

**S4.** The role definition is one explicit definition, usable from the API and the front end. The user asked: "podriuamos unificar la definicion de los roles sean explitio par que sepuedan usar en api y front?"

**S5.** Permissions are expressed as capabilities rather than as roles named inside route code. The user asked: "como seria la funciondad de capacidades/", and after the explanation chose the explicit matrix over a per-capability role list, and accepted the change of the 403 body from the role to the capability.

**S6.** Every user creation writes the producer role by default, and no request body can choose a role instead. The user asked: "como puedo asingar roles a los uusuario a la hora de crewarlos desde el login" and then "compo podria hacer que si algiuen se crea nu usaurio sea por defecto producer?", choosing the producer-only default over `"user,producer"` and over keeping `user`. The consequences, as the independent verifier restated them: the written value is exactly `producer` and never a list; the sign-up body is still refused with `FIELD_NOT_ALLOWED` and every path in `ADMIN_DISABLED_PATHS` still answers 404, so the default is the only role a public form can produce; the matrix is unchanged, so a producer still cannot curate content and still cannot see `index`, `practice`, `readings`, `meditation`, `reflections`, `modal` or `reading-modal` — a fresh sign-up lands on `barter` and keeps `settings`. "Every user creation" is the breadth the plugin hook actually has: the email form, a first Google sign-in, and `/admin/create-user` (disabled) all run the same `user.create.before`.

## Tasks

- **T1** (S4) — shared role vocabulary (`USER_ROLE`, `parseRoles`, `hasRole`) and the `CAPABILITIES` matrix with `can()`. commit `cb596c9`.
- **T2** (S4, S5) — `requireCapability` replaces `requireRole` on the four curated-write routes; the app asks `can(role, "curateContent")`; the seed stops hard-coding a role literal. commit `0acaeff`.
- **T3** (S1, S2, S3) — `TABS` catalogue with `visibleTo` per tab, `AppTabs` shared by both layouts, and the notice that replaces a navigator with no visible tab. commit `306e2a2`.
- **T4** (S6) — `DEFAULT_ROLE` is now `PRODUCER_ROLE` and `apps/api/src/auth.ts` passes it to the admin plugin as `admin({ defaultRole: DEFAULT_ROLE })`, which is the hook that writes it; four tests updated (shared role catalogue, registration atomicity, mobile auth client, plus the curated-writes refusal that stayed green). Uncommitted working-tree change.

## Log

**L1.** "ahora que tenemos usuarios con roles, como se podria hacer para que dependiente de los roles de usuarios asignados se muestra algunos de los tabs de la app? Es posible asignar un rol a un tab para que se pueda ver o no?"

**L2.** "podemos hacer explicito una lista de roles que permitan o no un tab?"

**L3.** "armemos un para arrancar con user y admin, pero explicito en cada tab"

**L4.** "podriuamos unificar la definicion de los roles sean explitio par que sepuedan usar en api y front?"

**L5.** "como seria la funciondad de capacidades/"

**L6.** "pero no entiendo como quedan asociados/"

**L7.** "creamos issue y pr/"

**L8.** "como puedo asingar roles a los uusuario a la hora de crewarlos desde el login", then "compo podria hacer que si algiuen se crea nu usaurio sea por defecto producer?", answered by choosing the "Sólo `producer`" option over `"user,producer"` and over leaving the default as `user`.

**D1 (S1, S2).** `NativeTabs.Trigger` has a `hidden` prop (expo-router 57, `node_modules/expo-router/build/native-tabs/types.d.ts:471`) and a hidden tab cannot be navigated to at all. Dynamically adding or removing triggers is not supported, so the trigger set stays static and visibility is a prop. Visibility is decided before the navigator mounts: the root session gate only mounts this tree for a resolved session.

**D2 (S1).** If every trigger were hidden, expo-router would register zero routes and `NativeBottomTabsNavigator` would dereference `routes[state.index].key`. `visibleTabs(role).length === 0` therefore renders `NoTabAccessNotice` instead of the tab bar. No product path produces that state — a sign-up writes `producer`, and the seed writes `user`, `admin` or `producer`, all of which match at least the settings tab — which is exactly why the crash had to be found before merge rather than in production. Found by the independent verifier on the first slice.

**D3 (S3).** All five tabs list `[USER_ROLE, ADMIN_ROLE]`. The mechanism ships now; restricting a specific tab is a one-line change to that tab's `visibleTo` and is deliberately left to a product decision.

**D4 (S4).** `DEFAULT_ROLE` is what a sign-up writes; `USER_ROLE` is the ordinary role in an authorisation list. They are separate names because reusing one for the other would let a change to the sign-up default move every gate that mentions the ordinary role. S6 is the case that proves the separation paid: the default moved to the producer role and no gate changed meaning.

**D5 (S4).** The comma-separated `role` convention was parsed twice — in `apps/api/src/middleware/require-role.ts` and in `apps/mobile/src/features/readings/curation-access.ts`. Both now call the shared `parseRoles`/`hasRole`; the API re-exports them so the middleware keeps owning its vocabulary, and `curation-access.ts` was deleted because it was `can(role, "curateContent")` under another name.

**D6 (S5).** The matrix uses explicit role keys, not computed ones. `{ [USER_ROLE]: false }` widens to the role union, the object falls back to an index signature, and the compile-time guarantee S5 rests on is lost — observed as `TS2739` while implementing it.

**D7 (S5).** The 403 body changed from `The "admin" role is required` to `The "curateContent" capability is required`. No consumer of the old string remained in the repository (source, tests, `e2e/`, `docs/`, `openspec/`, `odd/`).

**D8 (S1).** Tab visibility stays role-based rather than capability-based: a visible screen is layout, not permission, and expressing it as capabilities would require inventing `seeSettings`-style entries that gate nothing.

**D9 (evidence).** `make check` green: 1097 mobile tests, 267 API tests, lint with no errors, typecheck, `expo-doctor` 20/20. Two independent verifier runs: the first found D2; the second compared 27 role spellings against the previous `hasRole(role, "admin")` with zero differences and confirmed no stale consumer of D7.

**D11 (review round).** The automated review left one actionable finding: the `AppTabs` comment promised a navigator reset on every role change. The finding's mechanism was wrong — the library does key its tab view on the visible route keys (`node_modules/expo-router/build/native-tabs/NativeBottomTabsNavigator.js:102,146`), so the reset does happen when a role change alters the visible set — but the comment was still inaccurate, because today both roles see the same five tabs and no reset occurs. Corrected in `8a19e2c` with the condition stated. The review also passed the two things a human should weigh: the 403 body is a client-facing contract, and `requireRole` disappeared without leaving an alternative gate.

**D10 (open item).** The native RDD review never started for this candidate: after the intended-untracked selection the provider returns `stop / managed_assets_outdated`, and its own `gentle-ai sync --agent pi` continuation did not clear the stale digest. The review is therefore absent, not passed; the two independent verifier runs are the only outside view this change has had.

**D12 (S6).** The default is written by Better Auth's admin plugin, not by the app's own `databaseHooks.user.create.before`: the plugin installs a `user.create.before` hook that stores `role: options.defaultRole ?? "user"` (`node_modules/better-auth/dist/plugins/admin/admin.mjs:14,29`), and `dist/db/with-hooks.mjs:11-25` runs the plugin's hook and then the app's, merging each returned `data` over the previous value. Passing `defaultRole: DEFAULT_ROLE` is therefore what makes the shared constant the written value instead of leaving the plugin's own `"user"` to decide, and the app's identity-validation hook (which returns nothing) cannot overwrite it. The sign-up body still cannot choose the role: the same plugin answers `400 FIELD_NOT_ALLOWED` for a `role` field. The rejected alternative was a role selector on the sign-up form, which is self-assigned privilege.

**D13 (S6, evidence).** `make check` green after the change (9/9 turbo tasks: lint, typecheck, test; mobile 1219 tests, 0 fail), and the three touched suites pass on their own. RED was observed first: the new assertions failed with `Expected: "producer"` / `Received: "user"` in both `roles.test.ts` and `auth-registration-atomicity.test.ts`. The independent verifier launch was rejected by the runtime for a missing `Risk:` declaration and its instructions forbid retrying it, so the risk checks were run inline instead: the `role` field on the sign-up body is still refused (`curated-writes-authorization.test.ts`), `/admin/set-role` stays in `disabledPaths`, `can(producer, "curateContent")` is still `false`, and the only stale consumers of "a sign-up writes `user`" were `no-tab-access-notice.tsx` and this document, both corrected here.

**D14 (S6, review).** The native RDD review closed `native-approved` on lineage `review-bf7e6ab276f14861` (target `sha256:570eb559…`), authority burned, no blocking findings and no correction offered. Five non-blocking advisories, carried forward as separate work: R1-001 (the blast radius of a public form writing a previously seed-only role, informational), R1-002 (pin the body-supplied `role` refusal inside the atomicity test), R3-001 (no assertion ties the written default to the reachable tab set), R3-002 (the `defaultRole` coupling is only observed through integration tests, silent fallback to `"user"` if the plugin hook stops applying it) and R3-003 (two near-duplicate explanations of the writers, one here and one in `roles.ts`).

- **Completion & Delivery**:
  - Shared role vocabulary, `CAPABILITIES` matrix and `can()` in `packages/shared/src/modules/auth/`.
  - `requireCapability` gates the four curated-write routes; the app asks `can(role, "curateContent")`; `curation-access.ts` and its test deleted.
  - `TABS` catalogue with `visibleTo` per tab, one `AppTabs` for both layouts, and `NoTabAccessNotice` for a session no tab allows.
  - Verified with `make check`: 1097 mobile tests, 267 API tests, lint, typecheck, `expo-doctor` 20/20. Two independent verifier runs, no blocker.
  - Tracking issue [#172](https://github.com/masch/myself/issues/172); delivery on feature branch `feat/role-capability-gating` (5 commits: `cb596c9`, `0acaeff`, `306e2a2`, this document, and `8a19e2c` for the review finding).
  - The native RDD review was not obtained: the provider stops at `managed_assets_outdated` and its own sync continuation does not clear it (see D10). The reviewer should treat this as "no native review", not "native review passed".
