import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { eq } from "drizzle-orm";
import { DEMO_USER_EMAIL, session } from "@myself/shared";
import { createApp } from "@myself/api/src/app";
import { AppConfig } from "@myself/api/src/config";
import {
  createTestDatabase,
  DEMO_USER_PASSWORD,
} from "@myself/api/src/infrastructure/persistence/test-db";

import { createAuthApi } from "../auth-client";
import { createSessionService } from "../session-service";
import type { SessionTokenStorage } from "../session-token-storage.contract";

const AUTH_SECRET = "dGhpcy1pcy1hLXRlc3Qtc2VjcmV0LWZvci10aGUtYXV0aC1jbGllbnQ=";
const BASE_URL = "http://localhost:8787";

let backendApp: ReturnType<typeof createApp>;
let backendDb: Awaited<ReturnType<typeof createTestDatabase>>;
let scratchDir: string;
let seen: { url: string; auth: string | null }[] = [];

function recordingFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  seen.push({
    url: String(input),
    auth: new Headers(init?.headers).get("authorization"),
  });
  return Promise.resolve(backendApp.fetch(new Request(String(input), init)));
}

function createStorage() {
  const state = { token: null as string | null, writes: [] as string[] };
  const storage: SessionTokenStorage = {
    async get() {
      return state.token;
    },
    async set(token: string) {
      state.token = token;
      state.writes.push(token);
    },
    async clear() {
      state.token = null;
    },
  };
  return { storage, state };
}

function apiFor(storage: SessionTokenStorage) {
  return createAuthApi({
    baseUrl: BASE_URL,
    storage,
    fetchImpl: recordingFetch,
  });
}

describe("the sign-out revoke carries the cleared credential (S3, S8)", () => {
  beforeAll(async () => {
    scratchDir = mkdtempSync(join(tmpdir(), "sign-out-revoke-"));
    const url = `file:${join(scratchDir, "backend.db")}`;
    const config = AppConfig.from({
      ENVIRONMENT: "test",
      TURSO_DATABASE_URL: url,
      AUTH_SECRET,
      AUTH_URL: BASE_URL,
    });
    backendDb = await createTestDatabase({ seed: true, url });
    backendApp = createApp(config);
  });

  afterAll(() => {
    if (scratchDir) rmSync(scratchDir, { recursive: true, force: true });
  });

  it("ends the server session row and sends the bearer on that request only", async () => {
    const { storage, state } = createStorage();
    const api = apiFor(storage);
    const service = createSessionService({ api, storage });

    const user = await service.signIn({
      email: DEMO_USER_EMAIL,
      password: DEMO_USER_PASSWORD,
    });
    const token = state.token as string;
    expect(token).toBeTruthy();
    expect(
      await backendDb
        .select({ id: session.id })
        .from(session)
        .where(eq(session.userId, user.id)),
    ).not.toEqual([]);

    seen = [];
    const outcome = (await service.signOut()) as { revoke?: string };

    expect(
      await backendDb
        .select({ id: session.id })
        .from(session)
        .where(eq(session.userId, user.id)),
    ).toEqual([]);
    expect(outcome.revoke).toBe("revoked");

    const signOutRequests = seen.filter((r) => r.url.includes("/sign-out"));
    expect(signOutRequests).toHaveLength(1);
    expect(signOutRequests[0].auth).toBe(`Bearer ${token}`);
    expect(seen.filter((r) => r.auth !== null)).toHaveLength(1);

    seen = [];
    expect((await api.getSession()).user).toBeNull();
    expect(seen.map((r) => r.auth)).toEqual([null]);

    expect(state.token).toBeNull();
    expect(state.writes).toEqual([token]);
  });

  it("keeps the old credential unusable and never logs it", async () => {
    const { storage, state } = createStorage();
    const service = createSessionService({ api: apiFor(storage), storage });
    await service.signIn({
      email: DEMO_USER_EMAIL,
      password: DEMO_USER_PASSWORD,
    });
    const oldToken = state.token as string;

    const lines: string[] = [];
    const originals = {
      log: console.log,
      error: console.error,
      warn: console.warn,
      info: console.info,
      debug: console.debug,
    };
    const record = (...args: unknown[]) => {
      lines.push(args.map(String).join(" "));
    };
    Object.assign(console, {
      log: record,
      error: record,
      warn: record,
      info: record,
      debug: record,
    });
    try {
      await service.signOut();
    } finally {
      Object.assign(console, originals);
    }

    expect(lines.filter((line) => line.includes(oldToken))).toEqual([]);

    const replay = createAuthApi({
      baseUrl: BASE_URL,
      storage: {
        async get() {
          return oldToken;
        },
        async set() {},
        async clear() {},
      },
      fetchImpl: recordingFetch,
    });
    expect((await replay.getSession()).user).toBeNull();
  });

  it("sends no Authorization header at all when the store was empty", async () => {
    const { storage } = createStorage();
    const service = createSessionService({ api: apiFor(storage), storage });

    seen = [];
    await service.signOut();

    const signOutRequests = seen.filter((r) => r.url.includes("/sign-out"));
    expect(signOutRequests).toHaveLength(1);
    expect(signOutRequests[0].auth).toBeNull();
  });
});
