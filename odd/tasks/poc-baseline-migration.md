# POC: one baseline migration

The project is a proof of concept with no deployed data. The seven-step migration chain (including a step that deliberately deleted device-local rows, because SQLite cannot repoint a foreign key in place) is replaced by a single baseline that creates the final shape directly.

## Specs

**S1.** One migration produces the schema the whole chain produced: byte-identical `sqlite_master` output, proven by dumping a chain-built database and a baseline-built database and comparing them with nothing normalised away.

**S2.** Nothing is destroyed on the way in. The baseline carries no `DELETE`, no `DROP TABLE` and no `ALTER`-era reconstruction, because there is nothing to preserve and nothing to repoint.

**S3.** Both bundles still work and still differ for a reason: the server and the device share the baseline, and the device additionally gets the outbox table it alone writes.

**S4.** The consequence is written down where a developer will hit it: a database that already holds an earlier chain must be deleted, not replayed, because `CREATE TABLE IF NOT EXISTS` would skip the tables that changed and leave them pointing at a `users` table the baseline never creates.

**S5.** This arrangement has an expiry, and the expiry is recorded rather than remembered: from the first real account onward, a schema change needs a preserved upgrade path. The baseline is a POC shortcut, not a house style.

## Tasks

- [x] **T1** — Collapse the chain to `0000_baseline.sql`, reduce the registration to it, and replace the two tests that rehearse the removed upgrade path with ones that pin the baseline. `S1`,`S2`,`S3`.
- [x] **T2** — Record the developer step and the expiry here, and correct the code comment that still described the old chain's wipe. `S4`,`S5`.

## Log

**L1** (the user, verbatim): `esatmos en etapa poc, como hacemos para arrancar de 0? en que cambia en analiss?` — and, on the mechanical decisions, `1. hacemos wipe, no importa lo que hay` earlier in the session, plus the choice of collapsing the migrations and keeping the commit history.

**L2** (the collapse). `packages/shared/src/migrations/0000_baseline.sql` is now the only shared migration: 19 tables and 12 indexes, including the four auth tables, the five foreign keys repointed at `user.id` (four `cascade`, `reading_logs.user_id` `set null` with its index) and no destructive statement of any kind. `index.ts` registers one bundle entry and `meta/_journal.json` has one tag.

**Evidence.** Equivalence was proven by dumping, not by reading: a database built from the old chain, one built from the baseline through `bun:sqlite`, one built from the baseline through `drizzle-kit migrate`, and the device path through the repo's own runner (shared + mobile bundles) all produce the same `sqlite_master` dump — md5 `746242d796d0fdf2fabc897dd3992c0b` — with the device adding exactly one object, `sync_outbox`. Zero normalisation was applied: the three columns an `ALTER` once appended (`version`, `user_id`, `config`) sit inline on the preceding line because that is exactly how SQLite renders them, and reflowing them would have forced the comparison to start ignoring whitespace. `drizzle-kit generate`'s own body was rejected because its dump differs structurally (two column orders and a `DEFAULT false` where the table stores `DEFAULT 0`); its snapshot and journal entry are kept so `db:generate` still has a diff base.

**Two tests were replaced, not deleted.** `migration-0006.test.ts` and `migrations-upgrade.test.ts` rehearsed the upgrade path that no longer exists — with the chain gone they failed for the right reason (`tableExists(db, "users")` and a duplicate `program_step_resources`), so they became `migration-baseline.test.ts` and `migrations-baseline.test.ts`, which pin the single-entry registration, the absence of destructive statements, the cascade-versus-set-null behaviour (by deleting a `user`), the outbox on the device only, and that a re-run is a no-op.

**What a developer must do, and it cannot be automated away safely.** Delete `apps/api/local.db`, `apps/api/test-e2e.db` and any other local database file (with their `-wal`/`-shm` siblings) before running against them, and clear the device or simulator app data. A database stopped anywhere in the old chain would replay the baseline onto itself and keep the tables that changed pointing at a table nothing creates any more — a silent, confusing failure, which is why `S4` says delete rather than replay.

**Where this stops being right.** There are no accounts, no server rows and no devices worth preserving today. The first one that exists makes `S5` binding: from then on, a change to these tables is an upgrade path with the same evidence standard T1 was held to, and `0000_baseline.sql` stops being editable in place.

- **Completion & Delivery**: both tasks done, gates green (1441 tests, types/lint/format), in one commit on `feat/user-authentication`. The three earlier documents keep their references to the old chain on purpose: their log entries record what was true when they were written, and history is not rewritten to match a later decision.
