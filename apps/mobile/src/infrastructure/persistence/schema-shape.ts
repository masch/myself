import { type SQLiteDatabase } from "expo-sqlite";
import { type MigrationBundle } from "./migrator";

/**
 * A local database whose tables predate the current baseline.
 *
 * The baseline is a single `CREATE TABLE IF NOT EXISTS` set, so it cannot add a
 * column to a table that already exists, and the retired seven-migration chain has
 * no upgrade path. A device — or a browser's OPFS database, which outlives a
 * deploy — keeps the old shape forever, and the next migration that touches a new
 * column fails with `no such column`, which surfaces as a boot error the user
 * cannot dismiss.
 */
export interface SchemaDrift {
  table: string;
  /** Columns the baseline declares that the existing table does not have. */
  missingColumns: string[];
}

const CREATE_TABLE =
  /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"[]?([A-Za-z_][A-Za-z0-9_$]*)[`"\]]?\s*\(([\s\S]*)\)\s*;?\s*$/i;

/** Column-definition keywords that start a table constraint, not a column. */
const CONSTRAINT_KEYWORDS = new Set([
  "CONSTRAINT",
  "PRIMARY",
  "UNIQUE",
  "FOREIGN",
  "CHECK",
]);

function unquote(identifier: string): string {
  return identifier.replace(/^[`"[]/, "").replace(/[`"\]]$/, "");
}

/**
 * Splits a `CREATE TABLE` body on the commas that separate definitions, ignoring
 * the commas inside a definition (e.g. `REFERENCES t(a, b)` or a `CHECK (...)`).
 */
function splitDefinitions(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";

  for (const char of body) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current);

  return parts;
}

/**
 * The columns every bundled migration expects, read from the migration SQL itself.
 *
 * Deriving them from the bundle rather than restating them keeps the check honest:
 * a future column is covered the moment its migration exists, and there is no
 * second list to forget.
 */
export function expectedColumns(
  bundles: MigrationBundle[],
): Map<string, string[]> {
  const expected = new Map<string, string[]>();

  for (const bundle of bundles) {
    for (const sql of Object.values(bundle.migrations)) {
      for (const statement of sql.split("--> statement-breakpoint")) {
        const match = CREATE_TABLE.exec(statement.trim());
        if (!match) continue;

        const [, table, body] = match;
        const columns = expected.get(table) ?? [];

        for (const definition of splitDefinitions(body)) {
          const trimmed = definition.trim();
          if (trimmed.length === 0) continue;

          const firstToken = trimmed.split(/\s+/)[0];
          if (CONSTRAINT_KEYWORDS.has(firstToken.toUpperCase())) continue;

          const column = unquote(firstToken);
          if (!columns.includes(column)) columns.push(column);
        }

        expected.set(table, columns);
      }
    }
  }

  return expected;
}

/**
 * Tables that exist locally with fewer columns than the baseline declares.
 *
 * Only columns the schema expects are checked: an extra column is harmless (an
 * older build reading a newer database), while a missing one is exactly what makes
 * a migration or a query fail. A table that does not exist yet is not drift — the
 * migrations are about to create it.
 */
export async function detectSchemaDrift(
  db: SQLiteDatabase,
  bundles: MigrationBundle[],
): Promise<SchemaDrift[]> {
  const existing = await db.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%';",
  );
  const present = new Set(existing.map((row) => row.name));

  const drift: SchemaDrift[] = [];

  for (const [table, columns] of expectedColumns(bundles)) {
    if (!present.has(table)) continue;

    const info = await db.getAllAsync<{ name: string }>(
      `PRAGMA table_info("${table}")`,
    );
    const actual = new Set(info.map((row) => row.name));
    const missingColumns = columns.filter((column) => !actual.has(column));

    if (missingColumns.length > 0) drift.push({ table, missingColumns });
  }

  return drift;
}
