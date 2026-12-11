# Local schema drift recovery at boot

A local database written by an older build is repaired at boot by rebuilding only the tables this
build cannot read, so the app stops opening on an unrecoverable error screen. Proof of concept: no
upgrade path from the retired migration chain is built.

- **Completion & Delivery**: task T1 is committed on `fix/schema-drift-boot-recovery`; issue #187
  holds the evidence and the PR carries the exemption-free ODD document this gate asks for.
- **Slice boundary**: 391 authored lines of code and tests in `641e191`, the document in its own
  commit. Delivered as one PR: the document, the fix and its tests describe a single behavior, and
  splitting them would hand a reviewer a document with nothing to read it against.

## Specs

- **S1.** The reported symptom is the app failing on the home screen of some web visitors, with
  `Error code 1: no such column: user_id`. User: «porque da este error en algunas web cuadno entro a
  la home».
- **S2.** The recovery must not be reachable only through the reset control, because the failure
  happens before it. User: «no llego al boton resetDatabase, se cuelga antes y por eso no lo puedo
  seleccoinar».
- **S3.** Drift must rebuild on both platforms, not only on web. User: «se reconstruya
  automaticamente en ambas».
- **S4.** The repair must stay invisible to the person using the app: no confirmation, no notice.
  User: «no, para el usuario debe ser transparente».
- **S5.** Drift is a table that exists with a column the bundled schema declares and the table does
  not have. Extra columns, unknown tables and tables that do not exist yet are not drift; a healthy
  database is never rebuilt.
- **S6.** Only the drifted tables are dropped. Every other table keeps its rows, because a healthy
  table is readable by this build even when a sibling table is not.
- **S7.** `foreign_keys` returns to `ON` after the drop, including when a `DROP` throws midway.
- **S8.** Local rows this build cannot read are lost. Server-owned identity is not: the session token
  lives outside SQLite and the signed-in user is mirrored back on the next screen mount.
- **S9.** The repair is crash-safe: an interruption at any point converges on the next boot. The
  journal rows are released before the tables are dropped, because the reverse order leaves a
  missing table journaled as applied, which no later boot can detect or repair.

## Tasks

| ID  | Spec  | Route                                                                                                    | Commit    |
| --- | ----- | -------------------------------------------------------------------------------------------------------- | --------- |
| T1  | S1-S8 | Detect drift before migrations, drop only drifted tables, replay the baseline; tests for both boundaries | `641e191` |

## Log

- **L1.** User: «[Image#1] porque da este error en algunas web cuadno entro a la home».
- **L2.** User: «cualquier error en esquema local resetearia solo la db local o en algunos casos no
  funcionaria?» — answered from evidence: only the local database, and it cannot fix a failure that
  is not schema-shaped (corrupt file, locked connection, OPFS quota).
- **L3.** User: «no llego al boton resetDatabase, se cuelga antes y por eso no lo puedo
  seleccoinar» — moves the repair out of the UI and into `initDatabase`, before any query.
- **L4.** User: «se reconstruya automaticamente en ambas» — no platform split: both web and native.
- **L5.** Decision recorded from native review findings R1-001 and R3-001: the first version dropped
  every table on any drift, destroying rows this build can still read. Corrected to a scoped rebuild
  (S6) before approval.
- **L6.** User: «no, para el usuario debe ser transparente» — rejects a visible "local database was
  rebuilt" notice; `console.warn` stays as the only trace (S4).
- **L7.** User: «issue y pr?» — delivery authorized: issue #187, branch
  `fix/schema-drift-boot-recovery`, this document, and a PR against `main`.
- **L8.** External review of PR #188 (CodeRabbit, Major) found the repair released the journal
  after dropping the tables: a kill or a throw in that window left `reading_logs` gone while its
  bundle stayed journaled as applied, so every later boot skipped the replay — a permanent boot
  failure (S9). Fixed by inverting the order, with a test that simulates the interrupted boot and
  requires the next one to converge. User: «pero el review de coderabbit?».
- **L9.** An independent verifier found `resetDatabase` carried the same interruption hazard
  (pre-existing): its unscoped drop walks `sqlite_master` order, so a cut mid-drop could leave
  tables missing while both bundles stayed journaled, which no later boot repairs. Extended S9 to
  cover it and fixed it in the same PR at the user's decision ("arreglarlo en este PR").
- **L10.** The deployed preview built from this branch shows `Error: Error finalizing statement` on a
  legacy OPFS database. Verified cause of the _message_: `expo-sqlite/web/worker.ts:301` throws it
  when `sqlite3.finalize` returns the statement's sticky step error, and `runAsync`/`getAllAsync`
  finalize in a `finally`, so the real error is replaced; `execAsync` (every DDL here) returns
  `SQLITE_OK` regardless of a step failure. The boot now labels its phase so the deployed build
  reports where it failed; the underlying trigger is still unknown and is not reproducible with
  `bun test`, which has no finalize path.
