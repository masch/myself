import { type SQLiteDatabase } from "expo-sqlite";
import { Platform } from "react-native";
import { generateUUID } from "@/utils/uuid";
import {
  SHARED_MIGRATIONS,
  DateTime,
  entityIdSchema,
  generateAuthorId,
  type SupportedLocale,
  type User,
  type TaskItem,
  type AuthorDto as Author,
  type MeditationReading,
  type MeditationReadingTranslation,
  type ReadingLog,
  type MeditationReadingWithAuthor,
  userNameAndEmailSchema,
} from "@myself/shared";
import { seedDatabase } from "./seed";
import { mapUserRow, type RawUserRecord } from "./mappers/user.mapper";
import { MOBILE_MIGRATIONS } from "./migrations";
import { runMigrations, type MigrationBundle } from "./migrator";
import { detectSchemaDrift } from "./schema-shape";

export { generateUUID };
export type {
  SupportedLocale,
  User,
  TaskItem,
  Author,
  MeditationReading,
  MeditationReadingTranslation,
  ReadingLog,
  MeditationReadingWithAuthor,
};

/** Every migration bundle the local database is built from. */
const MIGRATION_BUNDLES: MigrationBundle[] = [
  SHARED_MIGRATIONS,
  MOBILE_MIGRATIONS,
];

/**
 * Drops the given tables and views, or every one this database owns when `only` is
 * omitted.
 *
 * Scoping is the point: only a table this build cannot read may be rebuilt, so a
 * drifted table can never take a healthy one's rows with it. Foreign keys are
 * disabled for the drop and re-enabled in a `finally`: a failure halfway through
 * must not leave the connection able to write orphans.
 */
async function dropSchemaObjects(
  db: SQLiteDatabase,
  only?: readonly string[],
): Promise<void> {
  await db.execAsync("PRAGMA foreign_keys = OFF;");

  try {
    const entities = await db.getAllAsync<{ name: string; type: string }>(
      "SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%';",
    );
    const wanted = only ? new Set(only) : null;

    for (const entity of entities) {
      if (wanted && !wanted.has(entity.name)) continue;

      if (entity.type === "view") {
        await db.execAsync(`DROP VIEW IF EXISTS "${entity.name}";`);
      } else if (entity.type === "table") {
        await db.execAsync(`DROP TABLE IF EXISTS "${entity.name}";`);
      }
    }
  } finally {
    await db.execAsync("PRAGMA foreign_keys = ON;");
  }
}

/**
 * Makes the given bundles apply again on the next `runMigrations`.
 *
 * A bundle is journaled as one unit, so a dropped table needs its bundle replayed.
 * That is safe because every bundled statement is `CREATE ... IF NOT EXISTS`: the
 * replay recreates what is missing and leaves every other table and its rows alone.
 */
async function forgetBundles(
  db: SQLiteDatabase,
  bundles: readonly MigrationBundle[],
): Promise<void> {
  const released = await db.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations';",
  );
  if (released.length === 0) return;

  const tags = bundles.flatMap((bundle) =>
    bundle.journal.entries.map((entry) => entry.tag),
  );
  if (tags.length === 0) return;

  await db.runAsync(
    `DELETE FROM "__drizzle_migrations" WHERE hash IN (${tags.map(() => "?").join(", ")})`,
    tags,
  );
}

/**
 * The message of a thrown value, so a wrapped boot failure never loses what was thrown.
 */
function failureMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/**
 * Runs one phase of a boot and names it when it fails.
 *
 * On web the driver hides which statement broke: `runAsync`, `getFirstAsync` and
 * `getAllAsync` step the statement and finalize it in a `finally`, and expo-sqlite
 * throws `Error finalizing statement` from the finalize when the step failed — the
 * real error replaces nothing and is simply lost. `execAsync` is worse: it delegates
 * to `sqlite3.exec`, which reports `SQLITE_OK` whatever the statement did, so a
 * failing `DROP` or `CREATE` inside `runMigrations` is silent. A boot failure on a
 * deployed build therefore reported the same opaque message from every phase.
 *
 * The label is added here, while the phase is still known. The message starts with
 * `[<label>]` and the original error is kept as `cause`: nothing is swallowed, no
 * statement is retried, and the phase order is untouched — only the report changes.
 * Labels are stable and greppable (`[initDatabase:apply-seed]`, `[resetDatabase:drop-all]`).
 */
async function withBootPhase<T>(
  label: string,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (cause) {
    throw new Error(`[${label}] ${failureMessage(cause)}`, { cause });
  }
}

/**
 * Initializes database schema with UUID keys, foreign keys, and seed data.
 *
 * A local database written by an older build cannot be migrated forward: the shared
 * schema is one `CREATE TABLE IF NOT EXISTS` baseline and the retired incremental
 * chain has no upgrade path (`SHARED_MIGRATIONS`). Such a database therefore keeps
 * its old shape, and the next migration that touches a new column throws
 * `no such column` during boot — on web the OPFS database outlives the deploy, so the
 * app opens broken and every retry fails the same way, with no reachable way out.
 *
 * The shape is checked *before* the migrations run, against the migration SQL itself
 * (`detectSchemaDrift`), because the failure happens inside the migration, not at the
 * first query. Only the tables that are reported drifted are dropped and rebuilt: a
 * table missing a column this build needs is unreadable by this build, but every other
 * table and its rows stay untouched, and a healthy database is never rebuilt. Boot
 * happens before any screen mounts, so there is no concurrent sync or query to lose.
 * Server-owned identity is unaffected — the session token lives outside SQLite and the
 * signed-in user is mirrored back on the next screen mount.
 *
 * The journal is released *before* anything is dropped (see the comment at the call
 * site): the repair has two steps and either of them can be interrupted, so the order is
 * what makes every interruption recoverable.
 *
 * Every phase runs through {@link withBootPhase}, so a failure names the phase it came
 * from; that label is the only diagnosis a deployed build can report.
 */
export async function initDatabase(db: SQLiteDatabase) {
  if (Platform.OS !== "web") {
    await withBootPhase("initDatabase:journal-mode", () =>
      db.execAsync("PRAGMA journal_mode = WAL;"),
    );
  }

  await withBootPhase("initDatabase:foreign-keys", () =>
    db.execAsync("PRAGMA foreign_keys = ON;"),
  );

  const drift = await withBootPhase("initDatabase:detect-drift", () =>
    detectSchemaDrift(db, MIGRATION_BUNDLES),
  );

  if (drift.length > 0) {
    console.warn(
      `[initDatabase] local schema does not match this build (${drift
        .map(
          ({ table, missingColumns }) =>
            `${table}: ${missingColumns.join(", ")}`,
        )
        .join("; ")}). Rebuilding only the drifted tables.`,
    );
    // The journal is released *before* the tables are dropped, and the order is a crash
    // guarantee, not a style choice: do not tidy it back.
    //
    // Interrupted before the release → nothing was dropped and the journal is intact, so
    // the next boot detects the same drift and retries the repair.
    // Interrupted between the release and the last `DROP` → the bundle is no longer
    // journaled as applied, so the next boot replays the idempotent baseline (recreating
    // whatever was dropped) and the drift check still flags any table left behind.
    // Reversed, a kill or a throw between the last `DROP` and the release leaves the
    // drifted table *gone* while its bundle is still journaled as applied: the next boot
    // finds no drift (`detectSchemaDrift` only inspects tables that exist), `runMigrations`
    // skips the journaled bundle, and the missing table fails every query on every boot —
    // a permanent boot failure, worse than the one this repair exists to fix.
    await withBootPhase("initDatabase:forget-bundles", () =>
      forgetBundles(db, MIGRATION_BUNDLES),
    );
    await withBootPhase("initDatabase:drop-drift", () =>
      dropSchemaObjects(
        db,
        drift.map(({ table }) => table),
      ),
    );
  }

  // 1. Apply shared domain migrations (auth, authors, readings, tasks, reflections)
  await withBootPhase("initDatabase:apply-shared-migrations", () =>
    runMigrations(db, SHARED_MIGRATIONS),
  );

  // 2. Apply mobile local infrastructure migrations (sync_outbox)
  await withBootPhase("initDatabase:apply-mobile-migrations", () =>
    runMigrations(db, MOBILE_MIGRATIONS),
  );

  // Populate seed data
  await withBootPhase("initDatabase:apply-seed", () => seedDatabase(db));
}

/**
 * Drops all user tables/views and completely re-initializes migrations and seed data.
 */
export async function resetDatabase(db: SQLiteDatabase): Promise<void> {
  // The journal is released *before* anything is dropped, and the order is a crash
  // guarantee, not a style choice: do not tidy it back.
  //
  // The drop below is unscoped, so it walks `sqlite_master` in creation order and the
  // journal table is only one of the objects it reaches — nothing guarantees it comes
  // first. A recovery that recreates `__drizzle_migrations` leaves it *after* every
  // table, and an interruption in the middle then leaves tables gone while both bundles
  // are still journaled as applied: the next boot finds no drift (`detectSchemaDrift`
  // only inspects tables that exist), `runMigrations` skips the journaled bundles, and
  // `seedDatabase` throws `no such table` on every boot — unrecoverable in-app, because
  // the reset control lives behind a home screen that cannot load.
  //
  // Interrupted before the release → nothing was dropped and the journal is intact, so
  // the next boot keeps working and the reset can simply be retried.
  // Interrupted during the drops → the journal is already empty, so the next boot
  // replays the idempotent baseline, which recreates whatever is missing.
  await withBootPhase("resetDatabase:forget-bundles", () =>
    forgetBundles(db, MIGRATION_BUNDLES),
  );
  await withBootPhase("resetDatabase:drop-all", () => dropSchemaObjects(db));
  await withBootPhase("resetDatabase:init", () => initDatabase(db));
}

/**
 * User Operations (Better Auth `user` table, mapped into the domain entity)
 */

const USER_COLUMNS = `id, name, email, image, created_at`;

export async function getUsers(db: SQLiteDatabase): Promise<User[]> {
  const rows = await db.getAllAsync<RawUserRecord>(
    `SELECT ${USER_COLUMNS} FROM "user" ORDER BY created_at ASC`,
  );
  return rows.map(mapUserRow);
}

export async function getUserById(
  db: SQLiteDatabase,
  id: string,
): Promise<User | null> {
  const row = await db.getFirstAsync<RawUserRecord>(
    `SELECT ${USER_COLUMNS} FROM "user" WHERE id = ?`,
    [id],
  );
  return row ? mapUserRow(row) : null;
}

export async function addUser(
  db: SQLiteDatabase,
  name: string,
  email: string,
  imageUrl: string = "",
): Promise<string> {
  // Same rules the domain `User` applies, applied before the row exists: a local
  // row with a blank name or a malformed email is unreadable, because
  // `mapUserRow` builds `User` and throws. Validating here keeps the table inside
  // the domain's contract instead of persisting a row every read rejects.
  const parsed = userNameAndEmailSchema.safeParse({ name, email });
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message ?? "Invalid user name or email",
    );
  }

  const id = generateUUID();
  const createdAt = DateTime.now().toMillis();
  await db.runAsync(
    'INSERT INTO "user" (id, name, email, image, email_verified, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)',
    [id, parsed.data.name, parsed.data.email, imageUrl, createdAt, createdAt],
  );
  return id;
}

export const createUser = addUser;

/**
 * What a mirror attempt did (T6c `m1`).
 *
 * Returned rather than thrown, and never reduced to a log line: a mirror that did not
 * happen means the signed-in identity has no local owner, so the first local write for
 * that user fails its foreign key. That is a condition the code which depends on the
 * mirror has to handle, not a diagnostic to write down and forget.
 */
export type SessionUserMirrorResult =
  | { status: "mirrored" }
  /** The id the read boundary would reject (`User` parses the same schema). */
  | { status: "invalid-id"; message: string }
  /** A blank name or a malformed email, as every other local user write refuses. */
  | { status: "invalid-profile"; message: string }
  /**
   * `user.email` is UNIQUE and another local row already owns this address, so the row
   * cannot be written without stealing it. Nothing is written and no duplicate is made.
   */
  | {
      status: "email-owned-by-another-profile";
      message: string;
      ownerId: string;
    };

/**
 * Writes the signed-in identity into the local `user` table (S13).
 *
 * Every per-user row on the device — tasks, reflections, preferences, theme progress —
 * owns a `user_id` foreign key, and the identity of a session lives on the server. The
 * admin, and any account created a moment ago, therefore has no local row, so the first
 * local write would fail the constraint. This mirror keeps the FK owner present for
 * whoever is authenticated, and it is an upsert so signing in again only refreshes the
 * profile fields: `created_at` is never rewritten, and a seeded row (the demo identity)
 * keeps its id, its content and its insertion time.
 *
 * The id goes through `entityIdSchema` — the same rule `User` applies on read — because
 * `getUsers()` maps the whole table: a single row with a non-UUID id makes every user
 * read for everybody throw. Name and email go through the same schema as every other
 * local write, and the email is checked against the rows that already exist before the
 * insert, because `user.email` is UNIQUE and the seeded profiles own two of them.
 *
 * That check is a pre-check, not a guarantee: it reads and the insert writes, so another
 * caller could take the address between the two, and there is no transaction here to stop
 * it (the identity mirror runs on a single connection but not in a single statement). The
 * residual is stated instead of implied: the check is advisory, `user.email`'s UNIQUE
 * constraint is the authority, and a write that loses that race is mapped to the same
 * `email-owned-by-another-profile` outcome instead of escaping as a driver error.
 * `email_verified` is written as 0: verification state is the server's (`S23`), nothing on
 * the device reads the column, and claiming `1` here would be a lie.
 *
 * Never throws for a refused identity: every outcome is the returned {@link
 * SessionUserMirrorResult}, so a caller cannot report success by accident (T6c `m1`).
 */
export async function upsertSessionUser(
  db: SQLiteDatabase,
  sessionUser: {
    id: string;
    name: string;
    email: string;
    /** Mirrored for faithfulness; nothing on the device reads the column (L20). */
    role?: string | null;
    imageUrl?: string | null;
  },
): Promise<SessionUserMirrorResult> {
  const id = entityIdSchema.safeParse(sessionUser.id);
  if (!id.success) {
    return {
      status: "invalid-id",
      message: id.error.issues[0]?.message ?? "Invalid ID format",
    };
  }

  const parsed = userNameAndEmailSchema.safeParse({
    name: sessionUser.name,
    email: sessionUser.email,
  });
  if (!parsed.success) {
    return {
      status: "invalid-profile",
      message: parsed.error.issues[0]?.message ?? "Invalid user name or email",
    };
  }

  // Checked before the write as well as enforced by it: an upsert that violates UNIQUE
  // throws away the whole statement, so the identity would keep no local row and the caller
  // would only see a driver error. The pre-check produces the good message; the constraint
  // below is what actually decides, because between the read and the insert another caller
  // can take the address.
  const owner = await findEmailOwner(db, parsed.data.email);
  if (owner && owner.id !== id.data) {
    return emailOwnedByAnotherProfile(parsed.data.email, owner.id);
  }

  const now = DateTime.now().toMillis();
  try {
    await db.runAsync(
      `INSERT INTO "user" (id, name, email, image, email_verified, role, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         email = excluded.email,
         image = COALESCE(excluded.image, "user".image),
         role = COALESCE(excluded.role, "user".role),
         updated_at = excluded.updated_at`,
      [
        id.data,
        parsed.data.name,
        parsed.data.email,
        sessionUser.imageUrl ?? null,
        sessionUser.role ?? null,
        now,
        now,
      ],
    );
  } catch (error) {
    // The write lost the race the pre-check cannot close: report the owner instead of
    // letting a constraint error look like a broken database to the caller.
    const racingOwner = await findEmailOwner(db, parsed.data.email);
    if (racingOwner && racingOwner.id !== id.data) {
      return emailOwnedByAnotherProfile(parsed.data.email, racingOwner.id);
    }
    throw error;
  }

  return { status: "mirrored" };
}

/** The local row that owns an address, if any (the authority behind the UNIQUE constraint). */
async function findEmailOwner(
  db: SQLiteDatabase,
  email: string,
): Promise<{ id: string } | null> {
  return db.getFirstAsync<{ id: string }>(
    'SELECT id FROM "user" WHERE email = ?',
    [email],
  );
}

/** One outcome, built in one place so both the pre-check and the constraint say it alike. */
function emailOwnedByAnotherProfile(
  email: string,
  ownerId: string,
): SessionUserMirrorResult {
  return {
    status: "email-owned-by-another-profile",
    ownerId,
    message: `The address ${email} already belongs to another profile on this device, so the signed-in identity has no local owner.`,
  };
}

/**
 * Task Operations
 */

export async function getTasksByUserId(
  db: SQLiteDatabase,
  userId: string,
): Promise<TaskItem[]> {
  return await db.getAllAsync<TaskItem>(
    "SELECT * FROM tasks WHERE user_id = ? ORDER BY is_done ASC, created_at DESC",
    [userId],
  );
}

export async function addTask(
  db: SQLiteDatabase,
  userId: string,
  title: string,
  category: string = "General",
  description: string = "",
): Promise<string> {
  const id = generateUUID();
  await db.runAsync(
    "INSERT INTO tasks (id, user_id, title, category, description, is_done, created_at) VALUES (?, ?, ?, ?, ?, 0, datetime('now'))",
    [id, userId, title, category, description],
  );
  return id;
}

export async function toggleTaskStatus(
  db: SQLiteDatabase,
  id: string,
  isDone: boolean,
): Promise<void> {
  await db.runAsync("UPDATE tasks SET is_done = ? WHERE id = ?", [
    isDone ? 1 : 0,
    id,
  ]);
}

export const toggleTask = toggleTaskStatus;

export async function deleteTask(
  db: SQLiteDatabase,
  id: string,
): Promise<void> {
  await db.runAsync("DELETE FROM tasks WHERE id = ?", [id]);
}

/**
 * Authors Operations (Independent normalized entity)
 */

export async function getAuthors(db: SQLiteDatabase): Promise<Author[]> {
  return await db.getAllAsync<Author>(
    "SELECT * FROM authors ORDER BY name ASC",
  );
}

export async function getAuthorById(
  db: SQLiteDatabase,
  id: string,
): Promise<Author | null> {
  return await db.getFirstAsync<Author>("SELECT * FROM authors WHERE id = ?", [
    id,
  ]);
}

export async function addAuthor(
  db: SQLiteDatabase,
  name: string,
  bio: string = "",
): Promise<string> {
  const trimmedName = name.trim();
  const id = generateAuthorId(trimmedName);
  const existing = await getAuthorById(db, id);
  if (existing) {
    return existing.id;
  }

  const outboxId = generateUUID();
  const payload = JSON.stringify({ id, name: trimmedName, bio });

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      "INSERT INTO authors (id, name, bio, created_at) VALUES (?, ?, ?, datetime('now'))",
      [id, trimmedName, bio],
    );
    await db.runAsync(
      `INSERT INTO sync_outbox (id, entity, entity_id, operation, payload, status, created_at)
       VALUES (?, 'author', ?, 'CREATE', ?, 'pending', strftime('%Y-%m-%dT%H:%M:%f', 'now'))`,
      [outboxId, id, payload],
    );
  });

  return id;
}

export const createAuthor = addAuthor;

export async function updateAuthor(
  db: SQLiteDatabase,
  id: string,
  name: string,
  bio: string = "",
): Promise<void> {
  await db.runAsync("UPDATE authors SET name = ?, bio = ? WHERE id = ?", [
    name,
    bio,
    id,
  ]);
}

export async function deleteAuthor(
  db: SQLiteDatabase,
  id: string,
): Promise<void> {
  await db.runAsync("DELETE FROM authors WHERE id = ?", [id]);
}

/**
 * Meditation Readings Operations (Global Catalog with 1-to-N Reading Logs)
 */

export async function getAllReadings(
  db: SQLiteDatabase,
  locale: SupportedLocale = "es",
): Promise<MeditationReadingWithAuthor[]> {
  return await db.getAllAsync<MeditationReadingWithAuthor>(
    `SELECT 
       r.id,
       r.author_id,
       COALESCE(target_t.locale, fallback_t.locale, ?) AS locale,
       COALESCE(target_t.title, fallback_t.title, '') AS title,
       COALESCE(target_t.content, fallback_t.content, '') AS content,
       r.created_at,
       a.name AS author_name,
       a.bio AS author_bio,
       COUNT(l.id) AS times_read,
       MAX(l.read_at) AS last_read_at
     FROM meditation_readings r
     INNER JOIN authors a ON r.author_id = a.id
     LEFT JOIN meditation_reading_translations target_t 
       ON r.id = target_t.reading_id AND target_t.locale = ?
     LEFT JOIN meditation_reading_translations fallback_t 
       ON r.id = fallback_t.reading_id AND fallback_t.locale = 'es'
     LEFT JOIN reading_logs l ON r.id = l.reading_id
     GROUP BY r.id, r.author_id, r.created_at, a.name, a.bio, target_t.locale, target_t.title, target_t.content, fallback_t.locale, fallback_t.title, fallback_t.content
     ORDER BY (COUNT(l.id) > 0) ASC, r.created_at DESC`,
    [locale, locale],
  );
}

export async function addReading(
  db: SQLiteDatabase,
  authorId: string,
  translations: {
    es: { title: string; content: string };
    en?: { title: string; content: string };
  },
): Promise<string> {
  const id = generateUUID();
  await db.runAsync(
    "INSERT INTO meditation_readings (id, author_id, created_at) VALUES (?, ?, datetime('now'))",
    [id, authorId],
  );

  await db.runAsync(
    "INSERT INTO meditation_reading_translations (reading_id, locale, title, content) VALUES (?, 'es', ?, ?)",
    [id, translations.es.title, translations.es.content],
  );

  if (translations.en && (translations.en.title || translations.en.content)) {
    await db.runAsync(
      "INSERT INTO meditation_reading_translations (reading_id, locale, title, content) VALUES (?, 'en', ?, ?)",
      [id, translations.en.title, translations.en.content],
    );
  }

  return id;
}

export async function updateReading(
  db: SQLiteDatabase,
  id: string,
  authorId: string,
  translations: {
    es: { title: string; content: string };
    en?: { title: string; content: string };
  },
): Promise<void> {
  await db.runAsync(
    "UPDATE meditation_readings SET author_id = ? WHERE id = ?",
    [authorId, id],
  );

  await db.runAsync(
    `INSERT INTO meditation_reading_translations (reading_id, locale, title, content)
     VALUES (?, 'es', ?, ?)
     ON CONFLICT(reading_id, locale) DO UPDATE SET
       title = excluded.title,
       content = excluded.content`,
    [id, translations.es.title, translations.es.content],
  );

  if (translations.en && (translations.en.title || translations.en.content)) {
    await db.runAsync(
      `INSERT INTO meditation_reading_translations (reading_id, locale, title, content)
       VALUES (?, 'en', ?, ?)
       ON CONFLICT(reading_id, locale) DO UPDATE SET
         title = excluded.title,
         content = excluded.content`,
      [id, translations.en.title, translations.en.content],
    );
  } else {
    await db.runAsync(
      "DELETE FROM meditation_reading_translations WHERE reading_id = ? AND locale = 'en'",
      [id],
    );
  }
}

export async function getReadingTranslations(
  db: SQLiteDatabase,
  readingId: string,
): Promise<MeditationReadingTranslation[]> {
  return await db.getAllAsync<MeditationReadingTranslation>(
    "SELECT * FROM meditation_reading_translations WHERE reading_id = ?",
    [readingId],
  );
}

export async function deleteReading(
  db: SQLiteDatabase,
  id: string,
): Promise<void> {
  await db.runAsync("DELETE FROM meditation_readings WHERE id = ?", [id]);
}

/**
 * Reading Logs Operations (1-to-N History of Reads)
 */

export async function recordReadingLog(
  db: SQLiteDatabase,
  readingId: string,
): Promise<string> {
  const id = generateUUID();
  await db.runAsync(
    "INSERT INTO reading_logs (id, reading_id, read_at) VALUES (?, ?, datetime('now'))",
    [id, readingId],
  );
  return id;
}

export async function deleteLastReadingLog(
  db: SQLiteDatabase,
  readingId: string,
): Promise<void> {
  await db.runAsync(
    `DELETE FROM reading_logs 
     WHERE id = (
       SELECT id FROM reading_logs 
       WHERE reading_id = ? 
       ORDER BY read_at DESC 
       LIMIT 1
     )`,
    [readingId],
  );
}

export async function getReadingLogs(
  db: SQLiteDatabase,
  readingId: string,
): Promise<ReadingLog[]> {
  return await db.getAllAsync<ReadingLog>(
    "SELECT * FROM reading_logs WHERE reading_id = ? ORDER BY read_at DESC",
    [readingId],
  );
}
