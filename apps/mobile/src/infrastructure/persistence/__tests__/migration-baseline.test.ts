import { describe, expect, it } from "bun:test";
import { Database } from "bun:sqlite";
import { SHARED_MIGRATIONS } from "@myself/shared";
import { MOBILE_MIGRATIONS } from "../migrations";
import { runMigrations } from "../migrator";

function createExpoSqliteAdapter(rawDb: Database) {
  return {
    async getAllAsync<T>(sql: string, params: any[] = []): Promise<T[]> {
      const stmt = rawDb.query(sql);
      return stmt.all(...params) as T[];
    },
    async getFirstAsync<T>(sql: string, params: any[] = []): Promise<T | null> {
      const stmt = rawDb.query(sql);
      const res = stmt.get(...params) as T | undefined;
      return res ?? null;
    },
    async runAsync(sql: string, params: any[] = []): Promise<any> {
      const stmt = rawDb.query(sql);
      return stmt.run(...params);
    },
    async execAsync(sql: string): Promise<void> {
      rawDb.run(sql);
    },
    async withTransactionAsync<T>(callback: () => Promise<T>): Promise<T> {
      rawDb.run("BEGIN IMMEDIATE;");
      try {
        const result = await callback();
        rawDb.run("COMMIT;");
        return result;
      } catch (err) {
        rawDb.run("ROLLBACK;");
        throw err;
      }
    },
  } as any;
}

/** The identity tables Better Auth owns (S3). */
const AUTH_TABLES = ["user", "session", "account", "verification"];

/** The device-local tables that own a `user_id` and owe it a cascade (S4). */
const USER_OWNED_TABLES = [
  "tasks",
  "user_question_preferences",
  "user_theme_progress",
  "user_reflections",
];

async function tableExists(db: any, name: string): Promise<boolean> {
  const rows = (await db.getAllAsync(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
    [name],
  )) as { name: string }[];
  return rows.length > 0;
}

async function indexExists(db: any, name: string): Promise<boolean> {
  const rows = (await db.getAllAsync(
    "SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?",
    [name],
  )) as { name: string }[];
  return rows.length > 0;
}

async function countRows(db: any, table: string): Promise<number> {
  const rows = (await db.getAllAsync(
    `SELECT COUNT(*) AS total FROM \`${table}\``,
  )) as { total: number }[];
  return rows[0].total;
}

async function foreignKeys(
  db: any,
  table: string,
): Promise<{ table: string; from: string; to: string; on_delete: string }[]> {
  return (await db.getAllAsync(`PRAGMA foreign_key_list(\`${table}\`)`)) as {
    table: string;
    from: string;
    to: string;
    on_delete: string;
  }[];
}

function openDeviceDb(): { rawDb: Database; db: any } {
  const rawDb = new Database(":memory:");
  // Mirrors initDatabase: the device connection enforces foreign keys.
  rawDb.run("PRAGMA foreign_keys = ON;");
  return { rawDb, db: createExpoSqliteAdapter(rawDb) };
}

/** The whole device schema, in the order `initDatabase` applies it. */
async function migrateDeviceDb(db: any): Promise<void> {
  await runMigrations(db, SHARED_MIGRATIONS);
  await runMigrations(db, MOBILE_MIGRATIONS);
}

const USER_ID = "e0000000-0000-4000-8000-000000000009";
const CATEGORY_ID = "c0000000-0000-4000-8000-000000000001";
const THEME_ID = "th000000-0000-4000-8000-000000000001";
const COHORT_ID = "co000000-0000-4000-8000-000000000001";
const QUESTION_ID = "q0000000-0000-4000-8000-000000000001";

/** One row in every table that points at `user`, plus the content it depends on. */
async function seedUserOwnedRows(db: any): Promise<void> {
  await db.execAsync(`
    INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
      VALUES ('${USER_ID}', 'Baseline Profile', 'baseline@example.com', 0, 1770000000000, 1770000000000);
    INSERT INTO tasks (id, user_id, title, category, description, is_done, created_at)
      VALUES ('t1', '${USER_ID}', 'Baseline task', 'Work', '', 0, '2026-01-01T00:00:00.000Z');
    INSERT INTO reflection_categories (id, slug, name, description, created_at)
      VALUES ('${CATEGORY_ID}', 'baseline-category', 'Baseline', '', '2026-01-01T00:00:00.000Z');
    INSERT INTO reflection_themes (id, category_id, title, description, target_question_count, catch_up_window_days, edit_window_days, created_at)
      VALUES ('${THEME_ID}', '${CATEGORY_ID}', 'Baseline theme', '', 1, 2, 3, '2026-01-01T00:00:00.000Z');
    INSERT INTO theme_cohorts (id, theme_id, name, enrollment_start_date, enrollment_end_date, program_start_date, enrollment_grace_days, status, created_at)
      VALUES ('${COHORT_ID}', '${THEME_ID}', 'Baseline cohort', '2026-01-01', '2026-12-31', '2026-02-01', 5, 'open', '2026-01-01T00:00:00.000Z');
    INSERT INTO reflection_questions (id, category_id, theme_id, prompt, periodicity, preferred_time_of_day, response_type, config, is_default_suggested, order_index, created_at)
      VALUES ('${QUESTION_ID}', '${CATEGORY_ID}', '${THEME_ID}', 'Baseline prompt', 'daily', NULL, 'text', NULL, 0, 0, '2026-01-01T00:00:00.000Z');
    INSERT INTO user_question_preferences (id, user_id, question_id, is_enabled, is_pinned_shortcut, updated_at)
      VALUES ('p1', '${USER_ID}', '${QUESTION_ID}', 1, 0, '2026-01-01T00:00:00.000Z');
    INSERT INTO user_theme_progress (id, user_id, theme_id, cohort_id, cycle_run_number, current_step, answered_count, skipped_count, status, started_at, completed_at)
      VALUES ('up1', '${USER_ID}', '${THEME_ID}', '${COHORT_ID}', 1, 1, 0, 0, 'in_progress', '2026-01-01T00:00:00.000Z', NULL);
    INSERT INTO user_reflections (id, user_id, question_id, theme_id, cycle_run_id, status, content, numeric_value, skip_reason, for_date, created_at, updated_at)
      VALUES ('ur1', '${USER_ID}', '${QUESTION_ID}', '${THEME_ID}', 'up1', 'answered', 'baseline', NULL, NULL, '2026-01-01', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    INSERT INTO user_reflection_items (id, reflection_id, order_index, content, created_at, updated_at)
      VALUES ('uri1', 'ur1', 0, 'baseline item', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    INSERT INTO authors (id, name, bio, created_at)
      VALUES ('a0000000-0000-4000-8000-000000000001', 'Baseline Author', 'bio', '2026-01-01T00:00:00.000Z');
    INSERT INTO meditation_readings (id, author_id, created_at)
      VALUES ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', '2026-01-01T00:00:00.000Z');
    INSERT INTO reading_logs (id, reading_id, user_id, read_at) VALUES
      ('log-1', 'b0000000-0000-4000-8000-000000000001', '${USER_ID}', '2026-01-02T08:00:00.000Z'),
      ('log-2', 'b0000000-0000-4000-8000-000000000001', NULL, '2026-01-03T08:00:00.000Z');
  `);
}

describe("the shared baseline — the device database in one migration", () => {
  it("registers exactly one migration and no longer discards local rows (S3, S4, S12)", () => {
    // One entry, so a fresh install is one pass and there is no upgrade path to keep.
    expect(SHARED_MIGRATIONS.journal.entries).toHaveLength(1);
    expect(SHARED_MIGRATIONS.journal.entries[0]?.tag).toBe("0000_baseline");
    expect(Object.keys(SHARED_MIGRATIONS.migrations)).toEqual(["m0000"]);

    // The old 0006 had to `DELETE` five tables' rows and `DROP`/recreate four tables
    // because SQLite cannot repoint a foreign key. With no deployed data the baseline
    // creates the final shape directly, so none of that survives. Comments are stripped
    // first: they explain the compromise, they must not contain it.
    const statements = SHARED_MIGRATIONS.migrations.m0000
      .split("--> statement-breakpoint")
      .map((statement) =>
        statement
          .split("\n")
          .filter((line) => !line.trimStart().startsWith("--"))
          .join("\n")
          .trim(),
      )
      .filter((statement) => statement.length > 0);

    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) {
      expect(statement).toMatch(/^CREATE\s/i);
    }
  });

  it("gives the device Better Auth identity and the sync outbox on a fresh install", async () => {
    const { db } = openDeviceDb();

    await migrateDeviceDb(db);

    // S3: Better Auth owns identity; the legacy `users` table never exists.
    expect(await tableExists(db, "users")).toBe(false);
    for (const table of AUTH_TABLES) {
      expect(await tableExists(db, table)).toBe(true);
    }
    // The mobile-only bundle still lands: the outbox is the device's alone.
    expect(await tableExists(db, "sync_outbox")).toBe(true);

    expect(
      (await db.getAllAsync("PRAGMA foreign_key_check")) as unknown[],
    ).toEqual([]);
  });

  it("points every user-owned table at user(id) with a cascade (S4)", async () => {
    const { db } = openDeviceDb();
    await migrateDeviceDb(db);

    for (const table of USER_OWNED_TABLES) {
      const userId = (await foreignKeys(db, table)).find(
        (key) => key.from === "user_id",
      );
      expect({ table, target: userId?.table, column: userId?.to }).toEqual({
        table,
        target: "user",
        column: "id",
      });
      expect(userId?.on_delete).toBe("CASCADE");
    }
  });

  it("keeps reading_logs.user_id nullable, set-null on delete, and indexed (S12)", async () => {
    const { db } = openDeviceDb();
    await migrateDeviceDb(db);

    const columns = (await db.getAllAsync(
      "PRAGMA table_info('reading_logs')",
    )) as { name: string; notnull: number }[];
    expect(columns.find((column) => column.name === "user_id")?.notnull).toBe(
      0,
    );

    const userId = (await foreignKeys(db, "reading_logs")).find(
      (key) => key.from === "user_id",
    );
    expect({ target: userId?.table, column: userId?.to }).toEqual({
      target: "user",
      column: "id",
    });
    expect(userId?.on_delete).toBe("SET NULL");

    expect(await indexExists(db, "reading_logs_user_idx")).toBe(true);
  });

  it("applies the stored actions: deleting a user cascades its rows and detaches read history", async () => {
    const { db } = openDeviceDb();
    await migrateDeviceDb(db);
    await seedUserOwnedRows(db);

    await db.runAsync('DELETE FROM "user" WHERE id = ?', [USER_ID]);

    for (const table of USER_OWNED_TABLES) {
      expect(await countRows(db, table)).toBe(0);
    }
    // Read history is shared content: the identity detaches, the rows stay.
    const logs = (await db.getAllAsync(
      "SELECT id, user_id FROM reading_logs ORDER BY id",
    )) as { id: string; user_id: string | null }[];
    expect(logs).toEqual([
      { id: "log-1", user_id: null },
      { id: "log-2", user_id: null },
    ]);
    // Curated content is untouched, and reflects the read history that remains.
    expect(await countRows(db, "authors")).toBe(1);
    expect(
      (await db.getAllAsync("PRAGMA foreign_key_check")) as unknown[],
    ).toEqual([]);
  });

  it("is idempotent: re-running both bundles changes nothing", async () => {
    const { db } = openDeviceDb();
    await migrateDeviceDb(db);
    await seedUserOwnedRows(db);

    await migrateDeviceDb(db);

    expect(await countRows(db, "tasks")).toBe(1);
    expect(await countRows(db, "reading_logs")).toBe(2);
  });
});
