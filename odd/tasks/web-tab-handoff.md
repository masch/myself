# Web Tab Handoff

- **Status**: open
- **Risk**: item 1 (local data — two connections to one SQLite file is corruption, not a glitch), item 3 (the database gate is a contract every screen consumes), item 4 (cross-tab concurrency). Specification only: no code is authorized by this document.

## Objective

On web, a second tab of the app's origin currently cannot own the local SQLite database and is answered with a blocking explanation screen. This document specifies the alternative the user asked for: the tab that opens last takes ownership, is allowed to open the database, and the tab that held it is released and cancelled — with the current explanation screen kept as the fallback for the case the handoff cannot complete.

## Specs

- **S1** — The user asked, verbatim: _"por que parece La app ya está abierta en otra pestaña, que limitaciones hay y en que pantalla?"_
- **S2** — The user's rule, verbatim: _"y no se podria hacer que el ultimo que abre tome el ownership y deje abrirlo y cancelar el anterior?"_
- **S3** — Why the screen exists today (measured, not assumed). On web `expo-sqlite` backs the persisted database with OPFS sync access handles, and OPFS allows **one access handle per file per origin**. A second tab's open rejects with `NoModificationAllowedError`; `expo-sqlite` rebuilds that `DOMException` as a plain `Error`, so the name survives only as text. `apps/mobile/src/infrastructure/persistence/database-open-error.ts` matches on that name alone and deliberately does not match `SecurityError` or `Invalid VFS state`. `DatabaseGate` in `apps/mobile/src/app/_layout.tsx` turns that failure into `DatabaseInUseScreen`, which renders before any route, session or provider exists.
- **S4** — The identical strings stay identical. Title: `La app ya está abierta en otra pestaña`. Description: `La base de datos local se puede usar desde una sola pestaña a la vez. Cerrá la otra pestaña y volvé a intentar.` Action label: `Reintentar`. testID: `database-in-use-screen`. The retry reloads the document, because a failed open leaves the library's web worker without a usable VFS.
- **S5** — Exactly one live connection per database file at any instant. The handoff changes **who** owns it, never **how many** owners there are. No retry loop, no "open anyway", no second connection that "only reads".
- **S6** — Ownership is decided by an explicit cross-tab mutex, not by catching the OPFS error. The Web Locks API is the primitive: one exclusive lock whose name is derived from the database file name, requested first without `steal` and by a newcomer with `{ steal: true }`. `steal` transfers the lock and aborts the holder's `AbortSignal`; it does **not** release the OPFS access handle.
- **S7** — Eviction is ordered and cooperative, never a kill. The holder, on seeing its signal aborted, cancels its in-flight queries, closes the database cleanly, stops rendering the app shell, and announces the release. The newcomer opens the database only after that announcement, or after a bounded timeout (S8). Reversing the order reproduces `NoModificationAllowedError` on the newcomer.
- **S8** — The handoff is best effort and the fallback is the current screen. A holder that cannot answer — background-throttled, frozen, stuck in a long transaction, crashed mid-close — must not leave the newcomer waiting forever. When the release does not arrive within the bound, the newcomer shows S4 exactly as today. The takeover is therefore an improvement, never a replacement for the explanation screen.
- **S9** — At most one reload per tab. A failed open leaves the worker's VFS unusable, so the taking tab may need a single document reload after the handoff completes. It reloads at most once and must not loop.
- **S10** — Nothing changes on native. The protocol is web-only, exactly as the current screen is: `Platform.OS !== "web"` keeps sending the error to the router's error boundary.
- **S11** — Ownership is not a second source of truth for state that already has one. Unsaved work that lives only in the loser's memory is not a thing this protocol preserves; committed SQLite data is. Whatever the loser shows on eviction must be honest about that distinction and must not claim to have saved anything it did not.
- **S12** — Every spec here is observable from the public surface: two browser pages, one origin, and what each one renders. The existing `e2e/web-second-tab.spec.ts` is the seam this lands on.
- **S13** — The evicted tab is told the truth and is not dead-ended (D1, answered: passive notice plus a reload action). It renders its own surface, distinct from S4, and offers one action: reloading this tab. It does not claim to have saved anything, and it does not offer to re-steal the lock — ownership is one-way per open. Proposed copy, to be frozen when the surface is written: title `Otra pestaña tomó la base local`, description `Recargá esta pestaña para volver a operar acá.`, action `Recargar`, testID `database-evicted-screen`.
- **S14** — The taking tab reloads silently (D2, answered). No intermediate "opening" state is added: the single reload of S9 happens without a new screen or spinner of its own.

## Decisions

- **D1** — Answered by the user: a passive notice with a reload action, not a "recuperar el control" action and not an automatic reload of the loser. Recorded as S13.
- **D2** — Answered by the user: silent reload of the taking tab. Recorded as S14.

## Tasks

- [ ] **TASK-1**: Pure ownership state machine: lock name from the file name, steal request, release announcement, bounded wait, and the fallback branch — with unit pins (S6, S7, S8). Route: inline.
- [ ] **TASK-2**: Replace `SQLiteProvider` with a manual open/close owner in the web gate, keeping `initDatabase` and the retry behaviour, and honouring S9's single reload silently (S3, S4, S9, S14). Route: inline, then verify.
- [ ] **TASK-3**: The evicted surface for the losing tab, wired into the existing locale dictionary (S4, S11, S13). Route: inline.
- [ ] **TASK-4**: Clean shutdown path: cancel in-flight queries, close the database, then announce (S7, S11). Route: inline.
- [ ] **TASK-5**: Browser specs over two pages of one context: the newcomer takes over, the previous tab is evicted without a crash, and its data survives (S2, S5, S7, S12). Route: inline.
- [ ] **TASK-6**: Browser spec for the fallback: a holder that does not answer still yields the current screen, not a hang (S4, S8, S12). Route: inline.
- [ ] **TASK-7**: Close: `make check` plus the full `make check-e2e-web` (S12). Route: inline.

## Log

- **L1** — _"por que parece La app ya está abierta en otra pestaña, que limitaciones hay y en que pantalla?"_
- **L2** — _"y no se podria hacer que el ultimo que abre tome el ownership y deje abrirlo y cancelar el anterior?"_
- **L3** — _"Especificarlo primero (ODD, sin código)"_ — this document is the deliverable of that choice; no source file is touched.
- **L4** — _"Aviso pasivo + botón recargar"_ — the evicted tab gets a passive notice with a reload action (S13), not a re-steal action and not an automatic reload.
- **L5** — _"Silencioso"_ — the taking tab's single reload happens with no intermediate opening state (S14).
- **L6** — Not implemented as specified yet, and deliberately: while the app is a POC with nothing syncing across tabs, the user chose the cheaper temporary route (`odd/tasks/web-tab-poc-per-tab-db.md`, `"Implementarlo detrás de EXPO_PUBLIC_WEB_POC_PER_TAB_DB"`), where each tab owns its own database instead of taking the other's. This document stays open as the product path for when two tabs must see the same state; the evaluations above are what made the POC route the cheap one.
