# Keep the barter tests from leaking a partial window

CI failed loading `sync-engine.test.ts` and `e2e-reading-flow.test.ts` with
`TypeError: window.removeEventListener is not a function`, thrown by
`@tanstack/query-core`'s `onlineManager` out of
`apps/mobile/src/infrastructure/query/query-client.ts`. The suite never reached those files'
tests, so 10 of them simply did not run.

## Specs

S1. A test file that replaces `globalThis.window` restores exactly what the process had when it
finishes, whether that was a real object or the property was absent.

S2. A window a test installs answers the two listener calls the query client's online manager
makes, so importing the client can never throw because of a test stub.

S3. No production file changes: the defect is in the test harness, not in the app.

## Tasks

| ID  | Spec  | Ruta                                                                  | Commit  |
| --- | ----- | --------------------------------------------------------------------- | ------- |
| T1  | S1,S2 | `apps/mobile/src/features/barter/__tests__/fake-window.ts` helper     | 71e2552 |
| T2  | S1    | The eight stubbing files install through it and restore in `afterAll` | 71e2552 |
| T3  | S1,S2 | Regression test for the helper's contract                             | 71e2552 |

## Log

L1 (CI failure, verbatim): `TypeError: window.removeEventListener is not a function. (In
'window.removeEventListener("online", onlineListener)', 'window.removeEventListener' is
undefined)` at `node_modules/@tanstack/query-core/build/modern/onlineManager.js:16:13`, via
`apps/mobile/src/infrastructure/query/query-client.ts:13`.

L2 (root cause): eight files assigned
`(globalThis as Record<string, unknown>).window = { location: { search: "" } }` and none
restored it. Several of them boot the store twice (`boot()` then `boot(raw)`), and their own
saved-window map was overwritten by the first stub, so even a per-test restore handed the next
file a window with no listener methods. The failure is order-dependent: it does not reproduce
locally with the failing pair, the full suite, or randomized seeds.

- **Completion & Delivery**:
  - `apps/mobile/src/features/barter/__tests__/fake-window.ts` captures the process window once,
    installs a stub with `location` plus no-op listeners, and puts back what was there — deleting
    the property when the process never had one.
  - The eight barter test files install and restore through it; `barter-carts.test.ts` keeps its
    deliberate no-window case and only gains the restore.
  - `fake-window.test.ts` pins the contract (three cases).
  - Verified with `cd apps/mobile && bun run test` — 1221 pass, 0 fail, 124 files (baseline
    1218 / 123), the barter directory 241 pass, `make check-types` 3/3, and prettier clean. The
    CI re-run is the confirmation that the two victim suites load again.
