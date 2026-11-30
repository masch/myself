# Auth: the open PR review comments

Six findings from the CodeRabbit waves on PR #170 that survived the earlier passes. Each is quoted from the review, not paraphrased, and each gets a test that fails when its rule stops holding.

## Specs

**S1.** `A stale sign-in or sign-up can replace the current session user` — an auth operation that finishes after a newer one started must not write the identity; the newer operation wins regardless of which resolves last.

**S2.** `Do not let an old restore clear a newer session token` — a restore that judged a credential the store no longer holds must not clear the token a newer sign-in wrote. The clear is conditional on the credential still being the one that was judged.

**S3.** `Fence the stored token write to the sign-in that issued it` — the token write that follows an auth response belongs to the operation that issued the request; a response for an earlier operation must not overwrite the stored token of a later one.

**S4.** `Align the sign-up and sign-in rules for whitespace-only passwords` — the two forms accept the same passwords. The submitted value stays untrimmed in both schemas; whatever rule is chosen is also the server's, so an account the client can create is an account the client can enter.

**S5.** `Keep the incomplete sign-out notice visible after native identity clears` — when the server revoke could not be reached and the identity is dropped because the device lost its credential, the person still sees that the sign-out is incomplete and can retry. The notice must not depend on a screen the gate unmounts.

**S6.** `Clear the cached identity when a signed-in user completes a password reset` — the server revokes every session of that user, so the client must stop presenting that identity; the recovery path must end somewhere a person can actually reach, not on a route the guard leaves unmounted.

## Tasks

- [x] **T1** — **DONE — see L3.** Session races: S1, S2, S3. One guard for all three, in the layer that already carries the generation, rather than three separate patches. `S1`,`S2`,`S3`.
- [x] **T2** — **DONE — see L4.** The password rule: S4, client and server together. `S4`.
- [x] **T3** — **DONE — see L5.** The two surfaces: S5 and S6. `S5`,`S6`.

## Log

**L1** (the user, verbatim): `arregamos todos?` — the six open findings are fixed in this document, none deferred.

**L2** (scope): the findings are quoted from the PR #170 review waves. The ones already closed by `022000d`, `61ea07c`, `fb1ffb9`, `53c6b61`, `cd1c1a1`, `8c77027` and `a188625` are not repeated here.

**L3** (T1 — `S1`, `S2`, `S3`. One guard instead of three patches, in the module that already owned the notion of "which operation is current".)

**The guard answers two questions, not one.** `session-generation.ts` hands out operations from a monotonic counter and each one can say `isCurrent` (has a newer operation **started**) and `mayStore` (has a newer one **settled**), plus `settle()`. The distinction is the whole point: two requests are routinely open together, and refusing a write on "started" would drop a call's own keychain failure merely because a sibling call was in flight — the `R3-001` correlation that an existing case pins. Each boundary holds its own instance (provider, session service, auth client) because their operations nest — a provider sign-in runs inside a service sign-in — and one shared counter would let a nested `begin()` stale its caller's own fence until nothing could ever be written. What they share is the rule, in one file.

**S1** — the provider's `signIn`/`signUp` begin an operation and write `user` only while it is still current; sign-out begins one too, but its own writes stay unconditional, because an identity whose credential was just cleared must go. Restores and the foreground revalidation now use the same guard instead of the private `restoreGeneration` ref.

**S2** — `restore()` records the credential it judges with one store read before the request, and clears only while it is still the current restore **and** the store still holds that same credential. A newer restore that proved the credential live also blocks the clear: the conservative side, since nothing provable is removed.

**S3** — every auth-client `call()` begins an operation and settles it in `finally`, after the response hook, and `createTokenWrite` stores a token only while that operation `mayStore`.

**Evidence.** RED, quoted in the worker's report: S1 both directions (`- "email": "later@example.com"` / `+ "email": "myself@example.com"`, **26 pass / 2 fail**); S2 (`expect(state.clears).toBe(0)` → `Received: 1`, twice, **35 / 2**); S3 (`Expected: "LV3R5…"` / `Received: "token-from-the-previous-session"`, **19 / 1**); the guard module itself failed to load before it existed. GREEN: 3 / 28 / 37 / 20 across the four suites, every pre-existing case intact — the only test edits are additive (`holdAuth`, `pendingAuth`, `deferredLookup`).

**L4** (T2 — `S4`. The rule got one owner, and the direction chosen is the one that cannot leave an account nobody can enter.)

**Which direction, and why.** The reviewer offered both: reject whitespace-only at sign-up, or accept it at sign-in. Accepting it would weaken the server to match a form bug; refusing it at sign-up removes the createable-but-unenterable account without making the rule looser anywhere. `packages/shared/src/modules/auth/password.ts` now owns it — bounds (8–128), the messages, `hasNonWhitespaceCharacter`, `passwordContentSchema` (content only, for the server) and `passwordSchema` (bounds + content, for the forms) — and nothing anywhere trims: a leading or trailing space is part of the secret, which the round-trip case proves by signing in with the exact value and failing with the trimmed one.

**Both sides, one rule.** The mobile sign-up and reset forms validate with `passwordSchema`; the API states `minPasswordLength`/`maxPasswordLength` from the same constants and refuses content-free passwords through `hooks.before` on `/sign-up/email` and `/reset-password`, leaving the library's own `PASSWORD_TOO_SHORT`/`PASSWORD_TOO_LONG` codes and messages alone rather than replacing refusals that already worked. Sign-in stays deliberately looser — it creates nothing, and the existing "an old short password still signs in" case is the reason. `/set-password` and `/change-password` are **not** in the guard map: they have no client form behind them, a session-bearing caller could still set an all-space password there, and the map's comment says a future password surface belongs in it. That residual is named rather than hidden.

**Evidence.** RED on both sides: mobile **7 pass / 2 fail** (`error: expected the form to be rejected` for eight spaces, and the differential over ten shapes), API **16 pass / 2 fail / 1 error** (`Expected: 400 / Received: 200` for both sign-up and reset, plus the shared export not existing yet). GREEN: validation 9, `routes/__tests__/auth.test.ts` 18, `__tests__/auth.test.ts` 39, shared 3, and the adjacent flow suites 15 — reset and sign-up still work with valid passwords.

**L5** (T3 — `S5`, `S6`. The notice moved to the surface that outlives the screen, and a reset no longer strands the client holding an identity the server just revoked.)

**S5 — the notice belongs to the shell.** The finding is exact: on native the identity clears, the app branch closes, Settings unmounts, and the notice it owned vanished with it. The fact moved to the provider (`signOutProblem`, set on an unreachable revoke **before** the identity decision so it survives the identity going, cleared by a sign-out that is not unreachable, by sign-in/sign-up, by a reset's `endSession`), and the rendering moved to `context/sign-out-notice.tsx` — the same pattern as `LocalIdentityNotice` — which `_layout.tsx` mounts as a sibling of the gate. Its "Try again" runs the same `signOutAndClearCache` sequence the screen performs: same transition, same cache drop. The kept-identity (web) case became the **same** notice rather than a screen-local twin, because one fact needs one owner and the hole was not native-only: on web the person leaving Settings also left a live session unreported. The cost is stated: it is an in-memory banner, so a relaunch loses it while the server session may survive until expiry.

**S6 — a reset ends the client's session too.** The server revokes every session of the user, so the client keeping `user` meant presenting an identity that no longer exists and sending "Continue" to `/sign-in`, a route the guard does not mount while an identity is present. `SessionProvider.endSession()` (own fence, drops the identity, clears the restore problem and any notice, leaves the stored token to the next restore) is called by the reset screen **after** the request's `try`/`catch`, so a transition can never be reported as a failed reset; the outcome's action now goes through `backToAppTarget(user)`, which is `/sign-in` once the identity is gone, and the no-token path uses the same one.

**Evidence.** S5 RED (**1 pass / 4 fail**) — `Expected: "Your session may still be active: the server could not be reached to end it." / Received: null` for the native drop, the single copy, the retry and its clearing, with the negative case passing throughout — and the same three failures returned when the notice component was stubbed to render `null`, so the placement is load-bearing rather than incidental. S6 RED: `Received: { id: "e0…", name: "My self", … }`, the identity the client kept. GREEN: notice 5, settings 5, session-context 30, gate layout 2, recovery screens 16.

**One composition is reviewed, not executed, and that is stated.** The single line in `_layout.tsx` that mounts the notice cannot be imported by a test in a multi-file Bun run: a route file links `Stack` against the real `expo-router` once any sibling test has loaded it (`SyntaxError: Export named 'Stack' not found`), which is why the component was moved out of the route in the first place. The component, its retry and its lifecycle are executed through the shell; the mount itself is a visual review point. `test-setup.ts` was not touched.

Checks (all green): `make check-types` 3/3 packages; `make check-lint` 3/3, 0 errors and the same 16 pre-existing mobile warnings; `make check-format` clean after formatting five test files; `make check-tests` **1415 pass / 0 fail** (shared 111, api 245, mobile 1059).

- **Completion & Delivery**: the six findings of the PR #170 review waves that survived the earlier passes are closed, each with a test that fails when its rule stops holding, in three commits on `feat/user-authentication`. Two residuals named rather than buried: `/set-password` and `/change-password` are outside the password guard map because no client form drives them, and the shell line that mounts the sign-out notice is a visual review point because a route file cannot be imported in this test runtime.

**L6** (after the document closed: the independent verifier found a blocker in L3's own work, and it is fixed here rather than deferred.)

**The blocker.** `signOut` began an operation but wrote `setUser(null)` unconditionally at three sites, reasoning that an identity whose credential was just cleared must go. That reasoning is right about the _fallback_ and wrong about _ownership_: the revoke waits up to its deadline, so a person can sign in again while the sign-out is still open, and the identity that arrives is newer than the operation that then clears it. The verifier reproduced both orderings — a completed revoke settling last, and an unreachable one — and both end with the person signed out immediately after signing in, with the new token still in the store, so the next restore silently re-authenticates them. `signOut` now writes through `writeOwned`, fenced on the operation it began, like every other transition; what stays specific to sign-out is that it does not wait for anything before deciding, so when nothing newer has started it still clears.

**The advisory it also found, and the answer is better than the finding.** `/change-password` sets a credential for a session-bearing caller and was missing from `PASSWORD_SETTING_ENDPOINTS`: the verifier drove it, set eight spaces with `200`, and the API then signed in with a password the app's own form refuses. It is in the map now. The same investigation settled the route L4 got wrong: **`/set-password` does not exist over HTTP in 1.7.28** — it is a `createAuthEndpoint.serverOnly`, which only marks `metadata.SERVER_ONLY` and is never registered on the router — so the map's comment no longer names a route that answers 404.

**Evidence.** The tests arrived with the aborted worker and were **verified here rather than trusted**: five cases in `session-context.test.tsx` (both orderings, both outcomes, plus the ordinary "nothing newer started, so it still clears") and two at the API (the whitespace refusal at the change endpoint and a real password still working). RED was established by removing the fence — **4 fail / 31 pass**, exactly the new cases — then restored. GREEN: session-context 35, api auth 20. Checks: `make check-types` 3/3; `make check-lint` 3/3, 0 errors, the same 16 pre-existing mobile warnings; `make check-format` clean; `make check-tests` **1422 pass / 0 fail** (shared 111, api 247, mobile 1064).

**Process note worth keeping.** The worker delivering this was cancelled mid-call and left the tree edited but unverified. The edits were complete and of good quality — including a library investigation — but nothing in them was evidence until the suites were run and the fence was removed to watch the cases fail. A cancelled writer's work is a proposal, not a result.

**L7** (the verifier's second pass on `d352982`, and the correction it forced on L6's own fix.)

**The fix reintroduced the hole it was fixing, one layer over.** Fencing every write of the sign-out meant fencing the notice too — and the notice is a fact about the **server session**, not about which transition owns the identity. Once a newer transition owned the tree, an unreachable revoke recorded nothing: the person stayed on a signed-in tree whose credential was already cleared (every request unauthenticated) with no notice and no retry, and every ordering the verifier drove ended that way, including the plain "sign back in while the revoke is still waiting" one. The notice is now written unconditionally; only the identity and the loading flag are fenced. Whoever is on screen is the newer transition's business; whether the revoke they asked for succeeded is not.

**The two cases that pinned the wrong rule were corrected, not deleted.** They asserted `signOutProblem` was `null` after a newer sign-in — true of the code as written and false of the rule: a live server session is worth reporting to the person now signed in. A third case was added for the shape the verifier called out, a newer transition that starts and then fails, leaving the old identity on screen beside a cleared credential. RED is a mutation, `writeOwned` restored around the notice: **3 fail / 33 pass**, exactly those three cases.

Checks: `make check-types` 3/3; `make check-lint` 3/3, 0 errors, the same 16 pre-existing mobile warnings; `make check-format` clean; `make check-tests` **1423 pass / 0 fail** (shared 111, api 247, mobile 1065).

**A pattern worth writing down, since it cost two rounds.** Fencing is about _ownership of a write_, and the two things this provider writes are not the same kind of fact: an identity belongs to whichever transition is newest, a failed revoke belongs to the person using the app. Applying one rule to both produced a state nobody could see and nobody could fix from the screen.

**L8** (the last advisory of that pass — `R3-002` — and the receipt for `d352982`'s own review.)

`PASSWORD_SETTING_ENDPOINTS` is keyed by path and nothing pinned its contents, which is the shape that let `/change-password` escape: an endpoint can be added to the map without anyone proving it refuses a content-free password, and nothing goes red. The map is exported now and its contents are asserted exactly, so adding a path is a deliberate act that fails the suite until a case for it exists. The case does not prove a behaviour test exists — it makes its absence a decision someone has to make on purpose, which is the most an assertion can do about coverage.

`d352982` also got its own native review, `review-0fca7d828adcc69d`, approved and burned with no advisory findings: the boundary between "the identity belongs to the newest transition" and "the failed revoke belongs to the person" was reviewed by an outside lens and held.

Checks: `make check-types` 3/3; `make check-lint` 3/3, 0 errors, the same 16 pre-existing mobile warnings; `make check-format` clean; `make check-tests` **1424 pass / 0 fail** (shared 111, api 248, mobile 1065).

**L9** (the four advisories that were still open, closed one by one. None of them was a blocker and none opened a correction; this entry exists because "recorded rather than fixed" is only honest while it stays recorded.)

**`R1-003` — the only one with a consequence.** The shell banner and the Settings control could each start a sign-out, so two presses produced two sequences. The provider now keeps one sign-out in flight and a second press joins it instead of starting another, and both controls refuse while it is open; two presses in either order produce one service call and one cache drop, and the second cannot change the outcome the first is waiting for. The refusal window is the provider's transition, not the whole `signOutAndClearCache` sequence — a press landing between the two would start a second, idempotent cache drop. Named, not fixed, because the flag belongs to the one owner both surfaces share.

**`R3-1` — the reverse of the token fence, pinned where it happens.** A newer operation settles, then an older response carrying a token arrives, and the store keeps the newer one. The worker also corrected the advisory's premise: the pre-existing case fails under the same mutation, so the stale-answer path was already covered — what was missing is the other role assignment, where the late answer is a sign-in rather than a lookup.

**`R3-3` — a claim made true instead of deleted.** `endSession()` was called outside the reset request's `try`/`catch` while a comment promised a completed reset could never be reported as a failure. The call is wrapped now (logged, never rethrown) and a case throws from the transition and asserts the completed-reset surface still renders.

**`R3-4` — the behaviour pinned, and a disagreement recorded.** A store that throws on the restore's second read rejects, skips the clear, and leaves the rejected credential for the next restore to clear. The review's parenthetical described that following restore as if it were the failing one; the test says which is which, and states that the author would keep the `unauthenticated` verdict and record the store failure rather than let it displace the answer — not changed here, deliberately, because it is a design call and not a defect.

**Evidence.** RED for each where behaviour changed: the call-site guards (**5 pass / 2 fail** on the cache-drop count, which is the discriminating observable because the provider join already kept the service call at one), the provider join (**37 / 1**, re-checked here by removing the join and watching the overlapping-presses case fail), the reset transition (**16 / 1**, the press rejecting and the completed surface never rendering). `R3-1` and `R3-4` are pins: RED for `R3-1` is a mutation (removing `mayStore` fails the new case and one pre-existing one), and `R3-4` has no RED because nothing changed.

Checks: `make check-types` 3/3; `make check-lint` 3/3, 0 errors, the same 16 pre-existing mobile warnings; `make check-format` clean; `make check-tests` **1432 pass / 0 fail** (shared 111, api 248, mobile 1073 — eight new cases).

**L10** (the advisory that rejecting L9's own prose produced, and the fix.)

**L9 said the window "starts a second, idempotent cache drop". It starts a whole second sequence.** The verifier measured it in both surface orders: after the provider's transition settles but while the first press is still dropping the cache, a press on the _other_ control runs the service call again as well — two service calls, two cache drops. Native is not reachable (Settings is unmounted by then); on web it needs a cross-surface press inside a window whose length is the cache drop itself, so a slow refetch makes it reachable by a person.

**Its own correction, in the right module.** The single-flight belonged to the sequence, not to the transition: `sign-out.ts` now exports `runSignOutSequence({ signOut, cache })`, which hands an asking caller the open run instead of starting another and releases it only after the cache drop. It is keyed on the transition, because a _different_ `signOut` is a different session to revoke and must not join; a `WeakMap` keeps nothing alive. Both surfaces ask through it and a joined press reports nothing — the press that opened the run is already reporting that outcome, so the second cannot double-report. The provider keeps its own join for callers that are not sequences, and the two existing cases that pin it still pass.

**Evidence.** RED reproduced as the verifier's probe, both orders: `serviceCalls 2 → 1`, `resets 2 → 1`, `clears 2 → 1`, with `duringWindow` read after the second press so the diff names the press that asked twice. The "cannot re-report" rule has no natural RED after the join exists, so it was proven by mutation: removing `if (run.joined) return;` fails both cases on `Expected: 1 / Received: 2`, and the parent re-ran one of the two here (`8 pass / 1 fail`, restored). GREEN: sign-out 8, notice 9, session-context 38, settings 5. Checks: `make check-types` 3/3; `make check-lint` 3/3, 0 errors, the same 16 pre-existing mobile warnings; `make check-format` clean; `make check-tests` **1437 pass / 0 fail** (shared 111, api 248, mobile 1078).

**What it costs, stated.** The join is keyed on the provider's `signOut` identity; a future change that recreated that callback mid-run would let a press miss the open sequence, and a joiner with a different query client would not drop its own cache. Neither is reachable with one `QueryClient` and a stable `useCallback`, and the unit case "does not join a sequence opened for a different transition" documents the intended side of that line.

**L11** (the three Major findings of CodeRabbit's re-review on the branch tip — the same thread, one level deeper: the sign-out must tell the truth end to end.)

**A — the returned error was discarded.** `signOut` awaited the Better Auth client and threw the result away. The library reports HTTP failures in a `{ data, error }` envelope rather than throwing, so a revoke the server refused was answered `revoked` — the same lie the network-failure work had already removed, hiding one layer down. It reads the envelope now and classifies any failure as `unreachable`. It deliberately does not go through `call()`: that path is a token _write_ hook, and a sign-out must not write the credential it just cleared.

**B — the retry could not revoke anything.** `signOut` read the token, cleared the store and revoked; after that the "Try again" control had no credential to send, so it could only re-run a request the server cannot attribute. The token is retained **in memory** for the retry — the store stays cleared, which is what makes the local sign-out authoritative — and dropped when the revoke reaches the server, when a sign-in or sign-up actually establishes a new identity, and with the process. No timer: the window is exactly "this process is showing the retry".

**C — `undefined` is not a statement.** The native transport was leaving `credentials` unset and inheriting whatever the runtime defaults to. It says `"omit"` now, so `S22` rests on a value rather than on a platform's default; the web half keeps `"include"`.

**Costs, named.** A revoke answered 401/403 (the session already ended server-side) still reports the notice and keeps reporting it on retry, because the rule is "any refusal is unreachable" — the finding's rule, and its price. And a direct concurrent `signOut` on one service instance could overwrite the retained value; the provider's single-flight and the sequence guard are what keep that unreachable from the UI.

**Evidence.** RED for each, quoted in the worker's report: the native mode (`Expected: "omit" / Received: undefined`), the retry's credential (`- "token-abc", + undefined`), and the envelope (`Expected: "unreachable" / Received: "revoked"` over a 500). GREEN 69 pass / 0 fail across the three suites. Checks: `make check-types` 3/3; `make check-lint` 3/3, 0 errors, the same 16 pre-existing mobile warnings; `make check-format` clean; `make check-tests` **1464 pass / 0 fail** (shared 111, api 266, mobile 1087). One stale comment in `http-client.ts` still described the omitted key and was corrected here rather than left to mislead the next reader.
