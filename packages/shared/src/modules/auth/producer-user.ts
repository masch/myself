import type { EntityId } from "../../primitives";

/**
 * The single producer identity the server seed creates (S3).
 *
 * `producer` owns the trading surface (barter), and the seed is the only producer of
 * the role, exactly as it is for {@link ADMIN_USER_ID}: the admin plugin's
 * `/admin/set-role` endpoint is disabled (`apps/api/src/auth.ts`), so no HTTP request can
 * grant it.
 *
 * The credential is deployment configuration (`PRODUCER_USER_PASSWORD`), not a value this
 * repository can carry: a committed one would publish a producer account in every deploy
 * that runs the seed. Without it the seed stores no producer identity and says so.
 *
 * The constants live here, next to `DEMO_USER_ID` and `ADMIN_USER_ID`, so the seed and the
 * tests that prove the role read the same values instead of repeating literals.
 */
export const PRODUCER_USER_ID =
  "e0000000-0000-4000-8000-0000000000ba" as EntityId;

export const PRODUCER_USER_NAME = "Barter Producer";

export const PRODUCER_USER_EMAIL = "producer@example.com";
