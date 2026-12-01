import type { EntityId } from "../../primitives";

/**
 * The single demo identity shared by the server seed and the device seed (D4).
 *
 * Both seeds write this exact id, so a seeded demo account on the API and the seeded
 * device profile are the same identity. That is what removes the first-login claim
 * step (former T7): nothing has to be remapped once the user signs in.
 *
 * The value reuses the id the device seed already used for its primary profile, so both
 * seeds name one identity and nothing has to be remapped at sign-in.
 *
 * There is no upgrade path from the pre-auth schema, and none is wanted while the project
 * is a POC with no deployed data: the migrations are a single baseline
 * (`packages/shared/src/migrations/0000_baseline.sql`), so the per-user tables
 * (`tasks`, `user_question_preferences`, `user_theme_progress`, `user_reflections`,
 * `user_reflection_items`) are simply created in their final shape. A database that still
 * holds an earlier chain must be deleted rather than replayed — see
 * `odd/tasks/poc-baseline-migration.md` for the tripwire that ends this arrangement.
 */
export const DEMO_USER_ID = "e0000000-0000-4000-8000-000000000001" as EntityId;

export const DEMO_USER_NAME = "My self";

export const DEMO_USER_EMAIL = "myself@example.com";
