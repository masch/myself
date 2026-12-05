import { describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { eq } from "drizzle-orm";
import {
  account,
  ADMIN_USER_EMAIL,
  ADMIN_USER_ID,
  DEMO_USER_EMAIL,
  DEMO_USER_ID,
  PRODUCER_USER_EMAIL,
  PRODUCER_USER_ID,
  readingLogs,
  isRole,
  ROLES,
  user,
} from "@myself/shared";
import { createTestDatabase } from "../test-db";
import {
  DEMO_USER_PASSWORD,
  seedConfigFromBindings,
  seedFromConfig,
} from "../seed";
import { createDb } from "../client";
import { AppConfig } from "../../../config";

/**
 * The admin credential is a deployment secret (R1-001), so the suite supplies its own
 * value explicitly instead of importing one from the seed. Any value works: these tests
 * only prove the seed hashes exactly what the caller hands it.
 */
const TEST_ADMIN_PASSWORD = "seed-suite-admin-password";

/**
 * The producer credential is a deployment secret too (S3, R1-001), carried into the seed
 * through the same binding the admin one uses. As with the admin value, the suite
 * supplies its own.
 */
const TEST_PRODUCER_PASSWORD = "seed-suite-producer-password";

describe("server demo identity seed (D4)", () => {
  it("creates the demo user with the shared fixed id and a usable credential", async () => {
    const db = await createTestDatabase({
      seed: true,
      adminPassword: TEST_ADMIN_PASSWORD,
    });

    const [demoUser] = await db
      .select()
      .from(user)
      .where(eq(user.id, DEMO_USER_ID));

    expect(demoUser).toBeDefined();
    expect(demoUser.email).toBe(DEMO_USER_EMAIL);
    expect(demoUser.emailVerified).toBe(true);

    const accounts = await db
      .select()
      .from(account)
      .where(eq(account.userId, DEMO_USER_ID));

    expect(accounts).toHaveLength(1);
    expect(accounts[0].providerId).toBe("credential");
    expect(accounts[0].accountId).toBe(DEMO_USER_ID);

    const hash = accounts[0].password ?? "";
    // Better Auth's scrypt format is `<32-hex salt>:<128-hex key>`.
    expect(hash).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
    expect(hash.length).toBe(161);

    // The hash must be verifiable by Better Auth's own password verifier, which is
    // what the sign-in path calls.
    const { verifyPassword } = await import("better-auth/crypto");
    expect(await verifyPassword({ hash, password: DEMO_USER_PASSWORD })).toBe(
      true,
    );
    expect(
      await verifyPassword({ hash, password: `${DEMO_USER_PASSWORD}-wrong` }),
    ).toBe(false);
  });

  it("leaves the seeded read history unattributed (S12)", async () => {
    const db = await createTestDatabase({
      seed: true,
      adminPassword: TEST_ADMIN_PASSWORD,
    });

    const logs = await db.select().from(readingLogs);

    expect(logs.length).toBeGreaterThan(0);
    expect(logs.every((log) => log.userId === null)).toBe(true);
  });
});

describe("server admin identity seed (S20, R1-001)", () => {
  it("creates exactly one admin identity with a usable credential", async () => {
    const db = await createTestDatabase({
      seed: true,
      adminPassword: TEST_ADMIN_PASSWORD,
    });

    const [adminUser] = await db
      .select()
      .from(user)
      .where(eq(user.id, ADMIN_USER_ID));

    expect(adminUser).toBeDefined();
    expect(adminUser.email).toBe(ADMIN_USER_EMAIL);
    expect(adminUser.emailVerified).toBe(true);
    expect(adminUser.role).toBe("admin");

    const accounts = await db
      .select()
      .from(account)
      .where(eq(account.userId, ADMIN_USER_ID));

    expect(accounts).toHaveLength(1);
    expect(accounts[0].providerId).toBe("credential");
    expect(accounts[0].accountId).toBe(ADMIN_USER_ID);

    // Same scrypt shape as the demo identity: only Better Auth's own hasher is used,
    // so the real sign-in path verifies it.
    const hash = accounts[0].password ?? "";
    expect(hash).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
    const { verifyPassword } = await import("better-auth/crypto");
    expect(await verifyPassword({ hash, password: TEST_ADMIN_PASSWORD })).toBe(
      true,
    );
    // No fallback credential: a value nobody supplied is not the password.
    expect(
      await verifyPassword({
        hash,
        password: "some-default-admin-password",
      }),
    ).toBe(false);
    expect(
      await verifyPassword({ hash, password: `${TEST_ADMIN_PASSWORD}-wrong` }),
    ).toBe(false);
  });

  it("skips the privileged identities and warns once for each when no credential is supplied", async () => {
    const warnings: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map(String).join(" "));
    };

    let hasAdminRow: boolean;
    let hasProducerRow: boolean;
    try {
      // No option carries a producer credential here, and the seed takes it from nowhere
      // else.
      const db = await createTestDatabase({ seed: true });
      const rows = await db.select().from(user);
      hasAdminRow = rows.some((row) => row.id === ADMIN_USER_ID);
      hasProducerRow = rows.some((row) => row.id === PRODUCER_USER_ID);
    } finally {
      console.warn = originalWarn;
    }

    expect(hasAdminRow).toBe(false);
    expect(hasProducerRow).toBe(false);
    // Exactly one operator-facing warning per skipped identity, each naming the
    // variable to set. A silent skip would leave the role unassignable with no
    // explanation.
    const adminWarnings = warnings.filter((line) =>
      line.includes("ADMIN_USER_PASSWORD"),
    );
    const producerWarnings = warnings.filter((line) =>
      line.includes("PRODUCER_USER_PASSWORD"),
    );
    expect(adminWarnings).toHaveLength(1);
    expect(adminWarnings[0]).toContain("admin");
    expect(producerWarnings).toHaveLength(1);
    expect(producerWarnings[0]).toContain("producer");
    expect(warnings).toHaveLength(2);
  });

  it("takes the credential from the ADMIN_USER_PASSWORD binding through AppConfig", async () => {
    const dir = mkdtempSync(join(tmpdir(), "myself-seed-admin-"));
    const url = `file:${join(dir, "seed.db")}`;
    try {
      // The path the CLI uses: AppConfig.from({...bindings}) -> seedFromConfig.
      const config = AppConfig.from({
        ENVIRONMENT: "test",
        TURSO_DATABASE_URL: url,
        ADMIN_USER_PASSWORD: TEST_ADMIN_PASSWORD,
      });
      await seedFromConfig(config);

      const db = createDb({ url });
      const [adminUser] = await db
        .select()
        .from(user)
        .where(eq(user.id, ADMIN_USER_ID));
      expect(adminUser.role).toBe("admin");

      const [adminAccount] = await db
        .select()
        .from(account)
        .where(eq(account.userId, ADMIN_USER_ID));
      const { verifyPassword } = await import("better-auth/crypto");
      expect(
        await verifyPassword({
          hash: adminAccount.password ?? "",
          password: TEST_ADMIN_PASSWORD,
        }),
      ).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("is the only admin, and the demo identity stays a normal user", async () => {
    const db = await createTestDatabase({
      seed: true,
      adminPassword: TEST_ADMIN_PASSWORD,
      producerPassword: TEST_PRODUCER_PASSWORD,
    });

    const rows = await db.select().from(user);
    const admins = rows.filter((row) =>
      parseRolesOf(row.role).includes("admin"),
    );

    expect(admins.map((row) => row.id)).toEqual([ADMIN_USER_ID]);

    const [demoUser] = await db
      .select()
      .from(user)
      .where(eq(user.id, DEMO_USER_ID));
    expect(demoUser.role).toBe("user");
  });

  it("stores only catalogue roles, never a comma list (S5)", async () => {
    const db = await createTestDatabase({
      seed: true,
      adminPassword: TEST_ADMIN_PASSWORD,
      producerPassword: TEST_PRODUCER_PASSWORD,
    });

    const rows = await db.select().from(user);
    const attributed = rows.filter((row) => row.role !== null);
    expect(attributed.length).toBeGreaterThan(0);

    for (const row of attributed) {
      // A spaced list such as "admin, user" splits into a role nobody holds, so the
      // gate answers 403 with no explanation. Assignment is seed-only, which makes the
      // catalogue the whole vocabulary: anything outside it is a defect, not a feature.
      expect(row.role).not.toContain(",");
      expect(isRole(row.role)).toBe(true);
    }

    // The seeded identities cover the whole catalogue (S3): each role is held by a
    // seeded row, and nothing is stored that the catalogue does not name.
    const stored = [...new Set(attributed.map((row) => row.role))].sort();
    expect(stored).toEqual([...ROLES].sort());
  });

  it("never seeds the admin identity in production", async () => {
    const original = process.env.ENVIRONMENT;
    process.env.ENVIRONMENT = "production";
    try {
      const db = await createTestDatabase({
        seed: true,
        adminPassword: TEST_ADMIN_PASSWORD,
        producerPassword: TEST_PRODUCER_PASSWORD,
      });
      const rows = await db.select().from(user);
      expect(rows.some((row) => row.id === ADMIN_USER_ID)).toBe(false);
      expect(rows.some((row) => parseRolesOf(row.role).includes("admin"))).toBe(
        false,
      );
    } finally {
      process.env.ENVIRONMENT = original;
    }
  });
});

describe("server producer identity seed (S3, R1-001)", () => {
  it("creates exactly one producer identity with a usable credential", async () => {
    const db = await createTestDatabase({
      seed: true,
      adminPassword: TEST_ADMIN_PASSWORD,
      producerPassword: TEST_PRODUCER_PASSWORD,
    });

    const producerRows = await db
      .select()
      .from(user)
      .where(eq(user.id, PRODUCER_USER_ID));

    expect(producerRows).toHaveLength(1);
    const [producerUser] = producerRows;
    expect(producerUser.email).toBe(PRODUCER_USER_EMAIL);
    expect(producerUser.emailVerified).toBe(true);
    expect(producerUser.role).toBe("producer");

    const accounts = await db
      .select()
      .from(account)
      .where(eq(account.userId, PRODUCER_USER_ID));

    expect(accounts).toHaveLength(1);
    expect(accounts[0].providerId).toBe("credential");
    expect(accounts[0].accountId).toBe(PRODUCER_USER_ID);

    // Only Better Auth's own hasher is used, so the real sign-in path verifies it.
    const hash = accounts[0].password ?? "";
    expect(hash).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
    const { verifyPassword } = await import("better-auth/crypto");
    expect(
      await verifyPassword({ hash, password: TEST_PRODUCER_PASSWORD }),
    ).toBe(true);
    expect(
      await verifyPassword({
        hash,
        password: `${TEST_PRODUCER_PASSWORD}-wrong`,
      }),
    ).toBe(false);
    // The operator credential is per identity: the admin value does not open it.
    expect(await verifyPassword({ hash, password: TEST_ADMIN_PASSWORD })).toBe(
      false,
    );
  });

  it("skips the producer identity and warns when no credential is configured", async () => {
    const warnings: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map(String).join(" "));
    };

    let rows: { id: string; role: string | null }[];
    try {
      const db = await createTestDatabase({
        seed: true,
        adminPassword: TEST_ADMIN_PASSWORD,
      });
      rows = await db.select({ id: user.id, role: user.role }).from(user);
    } finally {
      console.warn = originalWarn;
    }

    expect(rows.some((row) => row.id === PRODUCER_USER_ID)).toBe(false);
    expect(
      rows.some((row) => parseRolesOf(row.role).includes("producer")),
    ).toBe(false);
    // No fallback credential: a committed one would publish a producer account in
    // every seeded deploy, so the seed refuses and says which variable to set.
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("PRODUCER_USER_PASSWORD");
    expect(warnings[0]).toContain("producer");
  });

  it("treats a blank credential as absent", async () => {
    const captured: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      captured.push(args.map(String).join(" "));
    };

    let hasProducerRow: boolean;
    try {
      const db = await createTestDatabase({
        seed: true,
        adminPassword: TEST_ADMIN_PASSWORD,
        producerPassword: "   ",
      });
      const rows = await db.select().from(user);
      hasProducerRow = rows.some((row) => row.id === PRODUCER_USER_ID);
    } finally {
      console.warn = originalWarn;
    }

    // Whitespace is not a credential: seeding it would create an account nobody can
    // sign in to and would silently consume the operator's intent.
    expect(hasProducerRow).toBe(false);
    expect(
      captured.some((line) => line.includes("PRODUCER_USER_PASSWORD")),
    ).toBe(true);
  });

  it("takes the credential from the PRODUCER_USER_PASSWORD binding through AppConfig", async () => {
    const dir = mkdtempSync(join(tmpdir(), "myself-seed-producer-"));
    const url = `file:${join(dir, "seed.db")}`;
    try {
      // The path the CLI uses: AppConfig.from({...bindings}) -> seedFromConfig.
      const config = AppConfig.from({
        ENVIRONMENT: "test",
        TURSO_DATABASE_URL: url,
        ADMIN_USER_PASSWORD: TEST_ADMIN_PASSWORD,
        PRODUCER_USER_PASSWORD: TEST_PRODUCER_PASSWORD,
      });
      await seedFromConfig(config);

      const db = createDb({ url });
      const [producerUser] = await db
        .select()
        .from(user)
        .where(eq(user.id, PRODUCER_USER_ID));
      expect(producerUser.role).toBe("producer");

      const [producerAccount] = await db
        .select()
        .from(account)
        .where(eq(account.userId, PRODUCER_USER_ID));
      const { verifyPassword } = await import("better-auth/crypto");
      expect(
        await verifyPassword({
          hash: producerAccount.password ?? "",
          password: TEST_PRODUCER_PASSWORD,
        }),
      ).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("is the only producer, and the other seeded identities keep their roles", async () => {
    const db = await createTestDatabase({
      seed: true,
      adminPassword: TEST_ADMIN_PASSWORD,
      producerPassword: TEST_PRODUCER_PASSWORD,
    });

    const rows = await db.select().from(user);
    const producers = rows.filter((row) =>
      parseRolesOf(row.role).includes("producer"),
    );

    expect(producers.map((row) => row.id)).toEqual([PRODUCER_USER_ID]);

    const [demoUser] = await db
      .select()
      .from(user)
      .where(eq(user.id, DEMO_USER_ID));
    expect(demoUser.role).toBe("user");

    // D4: the producer is not an admin, so the admin row stays the only admin one.
    const [adminUser] = await db
      .select()
      .from(user)
      .where(eq(user.id, ADMIN_USER_ID));
    expect(adminUser.role).toBe("admin");
    expect(parseRolesOf(adminUser.role)).not.toContain("producer");
  });

  it("never seeds the producer identity in production", async () => {
    const original = process.env.ENVIRONMENT;
    process.env.ENVIRONMENT = "production";
    try {
      const db = await createTestDatabase({
        seed: true,
        adminPassword: TEST_ADMIN_PASSWORD,
        producerPassword: TEST_PRODUCER_PASSWORD,
      });
      const rows = await db.select().from(user);
      expect(rows.some((row) => row.id === PRODUCER_USER_ID)).toBe(false);
      expect(
        rows.some((row) => parseRolesOf(row.role).includes("producer")),
      ).toBe(false);
    } finally {
      process.env.ENVIRONMENT = original;
    }
  });

  it("seeds a deployed environment from the database credential alone", async () => {
    const dir = mkdtempSync(join(tmpdir(), "myself-seed-cd-"));
    const url = `file:${join(dir, "seed.db")}`;
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
      // This is exactly what CD hands the seed: ENVIRONMENT and the Turso credential.
      // The seed hashes passwords and writes rows — it signs no session — so it must not
      // demand AUTH_SECRET the way the application's own configuration does. Otherwise a
      // deployed database can never be seeded by CI at all.
      const config = seedConfigFromBindings({
        ENVIRONMENT: "staging",
        TURSO_DATABASE_URL: url,
        TURSO_AUTH_TOKEN: "cd-token",
      });
      await seedFromConfig(config);

      const db = createDb({ url });
      const [demoUser] = await db
        .select()
        .from(user)
        .where(eq(user.id, DEMO_USER_ID));
      expect(demoUser.email).toBe(DEMO_USER_EMAIL);
    } finally {
      console.warn = originalWarn;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

function parseRolesOf(role: string | null | undefined): string[] {
  // The comma-separated `role` convention (S5), restated locally so this seed test
  // does not depend on the HTTP middleware; the middleware unit test pins the
  // production parser against the same table.
  if (typeof role !== "string") return [];
  return role
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}
