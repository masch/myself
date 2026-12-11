import { describe, expect, it } from "bun:test";
import { Database } from "bun:sqlite";
import { type SQLiteDatabase } from "expo-sqlite";
import { addUser, getUsers, initDatabase } from "../database";

function createExpoSqliteAdapter(rawDb: Database): SQLiteDatabase {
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
  } as unknown as SQLiteDatabase;
}

async function columnNames(
  db: SQLiteDatabase,
  table: string,
): Promise<string[]> {
  const rows = await db.getAllAsync<{ name: string }>(
    `PRAGMA table_info("${table}")`,
  );
  return rows.map((row) => row.name);
}

/**
 * The shape a device (or a browser's OPFS database) keeps after an earlier app
 * version: `reading_logs` existed before read history became attributable, so it
 * has no `user_id`. The baseline migration is `CREATE TABLE IF NOT EXISTS`, so it
 * cannot repair this table, and the old chain's journal has no upgrade path.
 */
async function createLegacyShapedDatabase(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS "reading_logs" (
      "id" text PRIMARY KEY NOT NULL,
      "reading_id" text NOT NULL,
      "read_at" text NOT NULL
    );
  `);
}

/** The one statement `forgetBundles` uses to release a bundle from the journal. */
const JOURNAL_RELEASE = /DELETE\s+FROM\s+"__drizzle_migrations"/i;

/**
 * The real adapter with one switchable failure: `runAsync` throws while
 * `state.failJournalRelease` is set and the statement is the journal release.
 *
 * That is the interruption the repair has to survive — the process dying, or the
 * `DELETE` failing, between releasing the journal and dropping a table. It is the
 * only way to place the cut at a chosen point instead of guessing at timing.
 */
function createInterruptibleAdapter(rawDb: Database): {
  db: SQLiteDatabase;
  state: { failJournalRelease: boolean };
} {
  const healthy = createExpoSqliteAdapter(rawDb);
  const state = { failJournalRelease: false };

  const db = {
    ...healthy,
    async runAsync(sql: string, params: any[] = []) {
      if (state.failJournalRelease && JOURNAL_RELEASE.test(sql)) {
        throw new Error("simulated interruption during the journal release");
      }
      return healthy.runAsync(sql, params);
    },
  } as unknown as SQLiteDatabase;

  return { db, state };
}

describe("initDatabase schema drift recovery", () => {
  it("rebuilds a legacy-shaped local database so attributable reads work", async () => {
    const rawDb = new Database(":memory:");
    const db = createExpoSqliteAdapter(rawDb);

    await createLegacyShapedDatabase(db);
    expect(await columnNames(db, "reading_logs")).not.toContain("user_id");

    // The exact query the home reads with: it threw `no such column: user_id`
    // before the rebuild ran.
    let bootFailure: unknown;
    try {
      await db.getAllAsync(
        "SELECT id, reading_id, read_at, user_id FROM reading_logs",
      );
    } catch (error) {
      bootFailure = error;
    }
    expect(bootFailure).toBeInstanceOf(Error);
    expect((bootFailure as Error).message).toContain("no such column: user_id");

    await initDatabase(db);

    expect(await columnNames(db, "reading_logs")).toContain("user_id");
    const logs = await db.getAllAsync<{ user_id: string | null }>(
      "SELECT id, reading_id, read_at, user_id FROM reading_logs",
    );
    expect(logs.length).toBeGreaterThan(0);

    rawDb.close();
  });

  it("keeps the rows of healthy tables when only one table drifted", async () => {
    const rawDb = new Database(":memory:");
    const db = createExpoSqliteAdapter(rawDb);

    await initDatabase(db);
    const userId = await addUser(db, "Ana Pérez", "ana@example.com");
    await db.runAsync(
      "INSERT INTO tasks (id, user_id, title, category, created_at) VALUES (?, ?, ?, ?, ?)",
      ["task-1", userId, "Regar la huerta", "home", new Date().toISOString()],
    );

    // Only `reading_logs` is legacy-shaped; `user` and `tasks` are exactly what this
    // build reads, so their rows must survive the repair.
    await db.execAsync("DROP TABLE reading_logs;");
    await createLegacyShapedDatabase(db);

    await initDatabase(db);

    expect(await columnNames(db, "reading_logs")).toContain("user_id");
    expect((await getUsers(db)).some((user) => user.id === userId)).toBe(true);

    const tasks = await db.getAllAsync<{ id: string }>("SELECT id FROM tasks");
    expect(tasks.map((task) => task.id)).toContain("task-1");

    rawDb.close();
  });

  it("keeps a healthy local database and its rows on the next boot", async () => {
    const rawDb = new Database(":memory:");
    const db = createExpoSqliteAdapter(rawDb);

    await initDatabase(db);
    const seeded = (await getUsers(db)).length;
    const userId = await addUser(db, "Ana Pérez", "ana@example.com");

    await initDatabase(db);

    const users = await getUsers(db);
    expect(users.length).toBe(seeded + 1);
    expect(users.some((user) => user.id === userId)).toBe(true);

    rawDb.close();
  });

  it("recovers on the next boot when the repair is interrupted before its tables are dropped", async () => {
    const rawDb = new Database(":memory:");
    const { db, state } = createInterruptibleAdapter(rawDb);

    // The state a database written by an older build is in: its bundles are journaled
    // as applied and one table predates the current baseline shape.
    await initDatabase(db);
    await db.execAsync("DROP TABLE reading_logs;");
    await createLegacyShapedDatabase(db);
    await db.runAsync(
      "INSERT INTO reading_logs (id, reading_id, read_at) VALUES (?, ?, ?)",
      ["legacy-log-1", "reading-1", "2024-01-01T00:00:00.000Z"],
    );

    state.failJournalRelease = true;

    // Boot fails, as it must: a repair that could not finish is not reported as done.
    let interruption: unknown;
    try {
      await initDatabase(db);
    } catch (error) {
      interruption = error;
    }
    expect(interruption).toBeInstanceOf(Error);
    expect((interruption as Error).message).toContain(
      "simulated interruption during the journal release",
    );

    // Nothing was dropped before the journal was released, so the repair left the
    // database exactly as it found it — still repairable, still holding its rows.
    expect(await columnNames(db, "reading_logs")).not.toContain("user_id");
    expect(
      await db.getFirstAsync<{ id: string }>(
        "SELECT id FROM reading_logs WHERE id = ?",
        ["legacy-log-1"],
      ),
    ).toEqual({ id: "legacy-log-1" });

    // The next boot must converge. Releasing the journal *after* the drop would leave
    // the drifted table gone and its bundle journaled as applied: no drift to detect,
    // nothing to replay, and every query on the table failing until the app is reset.
    state.failJournalRelease = false;
    await initDatabase(db);

    expect(await columnNames(db, "reading_logs")).toContain("user_id");
    const logs = await db.getAllAsync<{ user_id: string | null }>(
      "SELECT id, reading_id, read_at, user_id FROM reading_logs",
    );
    expect(logs.length).toBeGreaterThan(0);

    const foreignKeys = await db.getFirstAsync<{ foreign_keys: number }>(
      "PRAGMA foreign_keys",
    );
    expect(foreignKeys?.foreign_keys).toBe(1);

    rawDb.close();
  });
});
