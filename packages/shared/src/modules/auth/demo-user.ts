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
 * It is **not** a promise that anything survived the auth migration. `0006` deliberately
 * discards the per-user device rows (D1, "the loss is intentional and accepted"):
 * `user_reflection_items`, `user_reflections`, `user_theme_progress`,
 * `user_question_preferences` and `tasks` are emptied and rebuilt, so a device upgrading
 * across that migration starts with none of them, under whatever id they were written.
 * Only `reading_logs` keeps its rows, with a `NULL` `user_id`, because read history is
 * shared content.
 */
export const DEMO_USER_ID = "e0000000-0000-4000-8000-000000000001" as EntityId;

export const DEMO_USER_NAME = "My self";

export const DEMO_USER_EMAIL = "myself@example.com";
