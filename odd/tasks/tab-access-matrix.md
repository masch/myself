# Tab Access in the Permission Matrix

Delivered on branch `refactor/tab-access-matrix`, PR pending; the drawing below is the
state to review.

Tab visibility stops being part of the tab bar. Every tab's role assignment is a row in the
shared permission matrix, and the navigation layer only renders what that matrix allows.

## Specs

**S1.** Every tab goes through an explicit role assignment. The user asked: "revaluamos, queremos que todos los tabs pasen por asginacion de rol explicito".

**S2.** A tab's roles cannot be defined outside the matrix. The user asked: "y que no se pueda deifnir fuera de la matriz".

**S3.** The two answers — what a role may do, what a role may see — are consistent with each other. The user asked: "hacer que sea consistente".

## Tasks

- **T1** (S2, S3) — `packages/shared/src/modules/auth/permissions.ts`: one module holding `CAPABILITIES` and `TAB_ACCESS`, both `satisfies RoleMatrix` (`Record<Role, boolean>` per row), resolved by the single `allows()` rule. `capabilities.ts` and its test are replaced by this module and `permissions.test.ts`.
- **T2** (S1, S2) — `apps/mobile/src/features/navigation/tabs.ts` becomes presentation only: `TabSpec` loses `visibleTo`, `name` is typed `TabName` (a key of `TAB_ACCESS`), and the catalogue is filtered through the shared `canSeeTab`. Tests pin catalogue ↔ matrix ↔ route files.

## Log

**L1.** "revaluamos, queremos que todos los tabs pasen por asginacion de rol explicito y que no se pueda deifnir fuera de la matriz, hacer que sea consistente"

**D1.** This supersedes the `visibleTo` allowlist of `role-capability-gating` (its D3/D8): visibility is no longer declared next to the tab, and the navigation file no longer imports `Role` at all. That document stays closed; its mechanism is replaced here, not corrected.

**D2.** Consistency is structural, not stylistic: both matrices have the same shape, and both resolve through one function (`allows`). Before this, `can` had its own body and a tab's list had its own predicate; two implementations of one rule is exactly how the answers drift.

**D3.** The cost is named in the code: `packages/shared` now knows the five route names of the app. That is the price of S2 — if the matrix has to be the only place, the matrix has to hold the keys. The mobile test compares those keys against the route files on disk, so a route without a row or a row without a route fails.

**D4.** `requires`-style optionality was rejected in favour of a mandatory row per tab. An optional field answers "visible to everyone" by omission; a row that says `{ user: true, admin: true }` is a decision someone made and can be reviewed. The user asked for explicit assignment, and a default would have made the first restricted tab indistinguishable from the five that are not.

**D5.** A role may legitimately hold no capability (`user` holds none today), but it may not see zero tabs: that would land the session on the "no access" notice with no way out. The shared test asserts the second and deliberately not the first.

**D6.** Nothing about enforcement moved. `can(role, "curateContent")` answers exactly what it answered before, the API gate and its 403 body are untouched, and the 267 API tests are unchanged.

**D7 (evidence).** `make check` green: 1091 mobile tests (down from 1097 — the capability tests were merged into `permissions.test.ts` and the tab tests lost their duplicated predicate cases), 267 API tests, lint with no errors, typecheck, `expo-doctor` 20/20.

- **Completion & Delivery**:
  - `packages/shared/src/modules/auth/permissions.ts` replaces `capabilities.ts`: `RoleMatrix`, `allows`, `CAPABILITIES`/`can`, `TAB_ACCESS`/`canSeeTab`.
  - `apps/mobile/src/features/navigation/tabs.ts` is presentation only; `app-tabs.tsx` asks the matrix by tab name.
  - Tests: `permissions.test.ts` (both matrices, one rule, fail-closed, unknown key) and `__tests__/tabs.test.ts` (catalogue ↔ matrix ↔ route files).
  - Verified with `make check`. No native RDD review available for this candidate either: the provider still stops at `managed_assets_outdated`.
