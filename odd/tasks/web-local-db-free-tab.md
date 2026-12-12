# Web Tab Without the Local Database

- **Status**: closed
- **Risk**: item 3 (the tab bar and the database gate are contracts every screen consumes). A web-only mode: native has no such conflict and is untouched.

## Objective

A web tab that gives up the local database instead of fighting for it, so several tabs can be open at once. The tab never opens SQLite, and the destinations whose screens read it are not offered. What is left — Barter, which keeps its state in `localStorage` and syncs across tabs with `BroadcastChannel` — works everywhere.

## Specs

- **S1** — The user's decision, verbatim: _"Podemos comentar el uso de la base local y que deje de funcionar los tabs que la usan"_. The trade is explicit: that tab has no local data, and the screens that need it do not exist there.
- **S2** — Opt-in per tab, not per build: `?sinBaseLocal=1` turns the current tab into a free tab and it stays one across reloads (`sessionStorage`). A normal tab is never affected, and no env var or rebuild is needed.
- **S3** — There is no explanation screen and no retry: the tab that cannot own the database marks itself free and opens Barter directly. The user's decision, verbatim: _"B puro"_, after asking why the screen offered `Reintentar` at all (_"no quiero el reintar"_). The mark is per tab, so the reload lands in the free mode instead of attempting the same open and looping.
- **S4** — In a free tab the database gate never mounts the provider, the identity mirror is skipped (there is nothing to write it to), and the app tree renders immediately.
- **S5** — The destinations that cannot exist without the local database — `index`, `practice`, `readings` — are not offered in the tab bar of a free tab, and `/` redirects to Barter instead of throwing `useSQLiteContext must be used within a <SQLiteProvider>`.
- **S8** — The language control is not offered in a free tab either. Its store is `expo-sqlite/kv-store`, a second SQLite database the tab cannot open, so the choice would fall back to the default on the next launch. The row shows the current language as plain text and says why it cannot be changed, instead of a picker that would quietly lose the setting. The user's decision, verbatim: _"deshbilitemos ididioma"_.
- **S7** — `Perfil` stays. A producer's bar has only three destinations (`feria`, `trueques`, `perfil`), so removing it would take a third of a producer's app to answer a database they cannot open. The user's decision, verbatim: _"devolver perfil sin resetear la base"_. The screen resolves the database through a child component that is not mounted in a free tab, so it renders without a provider, and the two `Reset Local Database` controls do not exist there: there is nothing local to erase.
- **S6** — Everything else is unchanged: a normal tab still owns the database and keeps every destination, and native behaves exactly as before. The second tab no longer stops at an explanation — it degrades — which is the one behaviour this mode replaces on web.

## Tasks

- [x] **TASK-1**: The mode itself: the sessionStorage flag, the URL entry point, and the list of destinations that need the database (S2, S5).
- [x] **TASK-2**: Gate and tree: skip the provider, skip the identity mirror, keep the whole app tree rendering (S4).
- [x] **TASK-3**: Tab bar filtering plus the `/` redirect for the destinations that would throw (S5).
- [x] **TASK-4**: The second action on the explanation screen (S3).
- [x] **TASK-5**: Close: `make check` and the two browser specs, both green.

## Evidence & Verification

- **TASK-1 / TASK-5** — `e2e/web-local-db-free-tab.spec.ts`, **2 passed (19.9s)**: two tabs of one context run at once, the free one never shows `database-in-use-screen`, Barter renders in both, `Práctica` and `Perfil` are absent from the free tab's bar while the owner keeps them, and the owner is not disturbed. The second case proves `/` redirects to Barter in a free tab instead of throwing.
- **TASK-4 (revised twice, on the user's calls)** — First the free mode was reachable from a second action on the existing explanation screen (`Reintentar` plus `Abrir Barter sin base local`), which the user questioned because `Reintentar` in a second tab only reloads into the same screen. Then B was chosen: the screen is gone, `DatabaseInUseScreen` was deleted, and `handleOpenError` marks the tab and replaces the location with `/barter?sinBaseLocal=1`. The per-tab mark is what prevents a reload loop: without it the reload would attempt the same open again, fail, and redirect forever.
- **TASK-4b** — `apps/mobile/src/app/(tabs)/settings.tsx` no longer calls `useSQLiteContext` itself: a `DatabaseHandleBridge` child reports the handle, and the screen renders with `db: null` when there is no provider. Both reset controls are behind `{db ? … : null}`. Browser proof in `e2e/web-local-db-free-tab.spec.ts`: the free tab shows the `Perfil` tab, clicking it renders the screen, and `Reset Local Database` is absent — while `Práctica` still is.
- **TASK-4c** — `settings.tsx` renders the current language as text plus a supporting line in a free tab, instead of the `ExpoPicker`. Pinned in `e2e/web-local-db-free-tab.spec.ts`: `Perfil` opens and the line `This tab runs without local storage, so the language cannot be changed here.` is visible. The native `NativePicker` branch is untouched — a free tab is a web-only state.
- **TASK-5 (B puro)** — Browser: `e2e/web-second-tab.spec.ts` + `e2e/web-local-db-free-tab.spec.ts` — **2 passed** for the automatic degradation (straight into Barter, no screen, no crash; and the mode surviving a reload without looping) and the two free-tab cases, which keep passing because they reach the same mode by URL. One assertion had to be corrected: the tab bar mounts every screen, so the gondola exists in the owner's tree too and "the owner has no gondola" proves nothing — the owner keeping `Práctica` is the real evidence.
- **TASK-5 (before B)** — `make check` exit 0: turbo 9/9, **1242 pass / 0 fail**, lint 0 errors, expo-doctor 20/20. Browser: `e2e/web-local-db-free-tab.spec.ts` + `e2e/web-second-tab.spec.ts` together — **4 passed (31.3s)**. The two original second-tab cases still pass untouched, which is S6's proof: a normal tab keeps owning the database and a second normal tab still gets the explanation.
- **TASK-5 (one defect found by the suite, not by review)** — the redirect first used `import { Redirect } from "expo-router"`, and `bun test` failed with `SyntaxError: Export named 'Redirect' not found` because the tests' `expo-router` mock does not provide it. It now navigates with `router.replace` through `@/features/navigation/home-navigation`, which is the wrapper the rest of the screens and the tests already use. Worth recording: the browser specs passed with `Redirect`, and only the unit suite caught it — the mock is the narrower surface.
- **Why this shape** — measured earlier in this session: removing `SQLiteProvider` alone is not enough, because the tab group mounts `HomeScreen`, which calls `useTasks` → `useSQLiteContext`, and the error boundary replaces the whole app even when navigating straight to `/barter`. Hence S5: the destinations have to go too, and the redirect has to exist.

- **Completion & Delivery**: Complete on branch `feat/web-no-local-db`, verified above. Changed: `apps/mobile/src/infrastructure/persistence/local-db-mode.ts` (new), `app/_layout.tsx` (gate, tree, second action on the explanation screen), `app/(tabs)/index.tsx`, `features/navigation/tabs.ts`, `features/navigation/app-tabs.tsx`, `e2e/web-local-db-free-tab.spec.ts` (new), plus this document. No dependency patch, no library change. **Not committed**: GPG signing fails in this environment with `gpg: signing failed: Operation cancelled`, so the work sits in the working tree for the user's commit. Not delivered: sharing local data across tabs (this mode gives that up on purpose) and any CI wiring for the new spec.

- **L3** — _"devolver perfil sin resetear la base"_ — Perfil returns to a free tab; the reset action does not (S7).
- **L4** — _"deshbilitemos ididioma"_ — the language control is withheld in a free tab, where its store cannot open (S8).

## Log

- **L1** — _"La app ya está abierta en otra pestaña no funcoina. Podemos comentar el uso de la base local y que deje de funcionar los tabs que la usan"_
- **L2** — History: a per-tab OPFS directory behind a dependency patch was built, shipped as #192 and rejected by the user (`"no quiero modificar la lib de expo"`); the ownership handoff was measured (1.9 s, no library change) and two of its three specs passed, but the third failed and the user chose this route instead. Both are preserved as decisions, not as code: #192 is closed, and the handoff specification stays in `web-tab-handoff.md`.
