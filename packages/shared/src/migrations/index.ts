/// <reference path="../primitives/sql.d.ts" />
import journal from "./meta/_journal.json";
import m0000 from "./0000_baseline.sql";

export interface MigrationJournalEntry {
  idx: number;
  version: string;
  when: number;
  tag: string;
  breakpoints: boolean;
}

export interface MigrationJournal {
  version: string;
  dialect: string;
  entries: MigrationJournalEntry[];
}

export interface SharedMigrationsBundle {
  journal: MigrationJournal;
  migrations: Record<string, string>;
}

/**
 * The whole server-and-device schema in one baseline (auth identity, curated catalog,
 * device-owned domain rows, read history). It replaces the seven incremental
 * 0000-0006 migrations; there is no upgrade path from them, because this project has
 * no deployed data. A database built by the old chain must be discarded and rebuilt,
 * not migrated forward.
 */
export const SHARED_MIGRATIONS: SharedMigrationsBundle = {
  journal: journal as MigrationJournal,
  migrations: {
    m0000,
  },
};
