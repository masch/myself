import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEmailVerificationToken } from "better-auth/api";
import { eq } from "drizzle-orm";
import {
  ADMIN_ROLE,
  ADMIN_USER_EMAIL,
  ADMIN_USER_ID,
  session,
  user,
} from "@myself/shared";
import { createApp } from "../../app";
import { createAuth } from "../../auth";
import {
  AppConfig,
  RESET_PASSWORD_DEEP_LINK,
  VERIFY_EMAIL_DEEP_LINK,
} from "../../config";
import {
  createDb,
  type DbClient,
} from "../../infrastructure/persistence/client";
import { seedFromConfig } from "../../infrastructure/persistence/seed";
import type { SendEmailBinding } from "../../types";

const AUTH_SECRET = "dGhpcy1pcy1hLXRlc3Qtc2VjcmV0LWZvci1lbWFpbC1mbG93cw==";

/** Deployment configuration (R1-001), so this suite supplies its own admin value. */
const ADMIN_TEST_PASSWORD = "email-suite-admin-password";
const OLD_PASSWORD = "old-password-before-reset";
const NEW_PASSWORD = "new-password-after-reset";

function jsonRequest(path: string, body: unknown, token?: string): Request {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

/** The link the development sender put on its own line of the message (S16). */
function linkFrom(message: string): string {
  const line = message.split("\n").find((entry) => entry.startsWith("http"));
  if (!line) {
    throw new Error(`No link in the message: ${message}`);
  }
  return line.trim();
}

function tokenFrom(message: string, pattern: RegExp): string {
  const match = message.match(pattern);
  if (!match?.[1]) {
    throw new Error(`No token in the message: ${message}`);
  }
  return match[1];
}

/** Captures `console.warn` around a factory call, for the production wiring case. */
function warningsWhile<T>(fn: () => T): { result: T; warnings: string[] } {
  const original = console.warn;
  const warnings: string[] = [];
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map((arg) => String(arg)).join(" "));
  };
  try {
    return { result: fn(), warnings };
  } finally {
    console.warn = original;
  }
}

/**
 * Captures every console stream for the duration of one flow.
 *
 * No token may reach a log line in a deployed environment (S16, R1-002), and the boot
 * warning, Hono's request logger and the background dispatcher's failure line all print
 * through these three streams, so a deployed flow is observed with all of them off the
 * terminal.
 */
function captureConsole(): { lines: string[]; restore: () => void } {
  const originals = {
    log: console.log,
    warn: console.warn,
    error: console.error,
  };
  const lines: string[] = [];
  for (const stream of ["log", "warn", "error"] as const) {
    console[stream] = (...args: unknown[]) => {
      lines.push(args.map((arg) => String(arg)).join(" "));
    };
  }
  return {
    lines,
    restore: () => {
      console.log = originals.log;
      console.warn = originals.warn;
      console.error = originals.error;
    },
  };
}

/** Polls a predicate: background dispatch settles after the response (S14). */
async function waitUntil(
  predicate: () => boolean,
  what: string,
): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

describe("email flows over HTTP (S2, S16)", () => {
  let app: ReturnType<typeof createApp>;
  let db: DbClient;
  let cleanup: () => void;
  let outbox: string;

  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), "myself-email-flows-"));
    cleanup = () => rmSync(dir, { recursive: true, force: true });
    outbox = join(dir, "outbox");
    // The sender creates its outbox on the first send; creating it here keeps the poll
    // below from racing that first `mkdir`.
    mkdirSync(outbox, { recursive: true });

    const config = AppConfig.from({
      ENVIRONMENT: "test",
      TURSO_DATABASE_URL: `file:${join(dir, "email.db")}`,
      AUTH_SECRET,
      AUTH_URL: "http://localhost:8787",
      ADMIN_USER_PASSWORD: ADMIN_TEST_PASSWORD,
      EMAIL_OUTBOX_DIR: outbox,
    });
    await seedFromConfig(config);
    db = createDb({ url: config.database.url });
    app = createApp(config);
  });

  afterAll(() => {
    cleanup();
  });

  /**
   * Reads the development outbox until a message matches. Both sends are handed to
   * Better Auth's background dispatcher (`advanced.backgroundTasks`, S14), so they
   * settle after the response; polling is how the deferral is observed, not assumed.
   */
  async function waitForEmail(
    predicate: (text: string) => boolean,
  ): Promise<string> {
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline) {
      for (const file of readdirSync(outbox).sort()) {
        const text = readFileSync(join(outbox, file), "utf8");
        if (predicate(text)) {
          return text;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error("No matching message reached the development outbox");
  }

  function post(path: string, body: unknown, token?: string) {
    return app.request(jsonRequest(path, body, token));
  }

  async function signIn(email: string, password: string) {
    return post("/api/auth/sign-in/email", { email, password });
  }

  async function sessionsOf(userId: string) {
    return db.select().from(session).where(eq(session.userId, userId));
  }

  it("wires both callbacks and the reset revocation, and none of them in a deployment (S2, S16, R1-002)", () => {
    const local = createAuth(
      AppConfig.from({
        ENVIRONMENT: "test",
        TURSO_DATABASE_URL: ":memory:",
        AUTH_SECRET,
      }),
    ).options;

    expect(typeof local.emailVerification?.sendVerificationEmail).toBe(
      "function",
    );
    // `requireEmailVerification` stays off (S23); `sendOnSignUp` is what still sends the
    // message, because the library defaults it to the enforcement flag.
    expect(local.emailVerification?.sendOnSignUp).toBe(true);
    expect(
      (local.emailAndPassword as { requireEmailVerification?: boolean })
        .requireEmailVerification,
    ).toBeUndefined();
    expect(typeof local.emailAndPassword?.sendResetPassword).toBe("function");
    expect(local.emailAndPassword?.revokeSessionsOnPasswordReset).toBe(true);

    const production = warningsWhile(() =>
      createAuth(
        AppConfig.from({
          ENVIRONMENT: "production",
          TURSO_DATABASE_URL: ":memory:",
          AUTH_SECRET,
        }),
      ),
    );
    expect(production.result.options.emailVerification).toBeUndefined();
    expect(
      production.result.options.emailAndPassword?.sendResetPassword,
    ).toBeUndefined();
    // Revocation is a property of the reset flow, not of the sender: it stays on.
    expect(
      production.result.options.emailAndPassword?.revokeSessionsOnPasswordReset,
    ).toBe(true);
    expect(
      production.warnings.filter((line) => line.includes("[email]")),
    ).toHaveLength(1);
  });

  it("sends a verification message on sign-up whose token the endpoint accepts (S2)", async () => {
    const signUp = await post("/api/auth/sign-up/email", {
      email: "verify.me@example.com",
      password: "a-long-enough-password",
      name: "Verify Me",
    });
    expect(signUp.status).toBe(200);
    const created = (await signUp.json()) as { user: { id: string } };
    // S23: a message is sent, but a verified address is not required to sign in, so the
    // response still carries a live session.
    expect(typeof signUp.headers.get("set-auth-token")).toBe("string");

    const message = await waitForEmail(
      (text) =>
        text.includes("To: verify.me@example.com") &&
        text.includes("/verify-email?token="),
    );
    expect(message).toContain("Subject: Verify your email address");

    const token = tokenFrom(message, /verify-email\?token=([^&\s]+)/);
    const verified = await app.request(
      `/api/auth/verify-email?token=${encodeURIComponent(token)}`,
    );
    expect(verified.status).toBe(200);

    const [row] = await db
      .select()
      .from(user)
      .where(eq(user.id, created.user.id));
    expect(row.emailVerified).toBe(true);
  });

  it("completes a reset, revokes every session and rejects the old password (S2)", async () => {
    const email = "reset.me@example.com";
    const signUp = await post("/api/auth/sign-up/email", {
      email,
      password: OLD_PASSWORD,
      name: "Reset Me",
    });
    expect(signUp.status).toBe(200);
    const created = (await signUp.json()) as { user: { id: string } };

    // A second session, so "every session" is more than the one that asked.
    expect((await signIn(email, OLD_PASSWORD)).status).toBe(200);
    expect(await sessionsOf(created.user.id)).toHaveLength(2);

    expect(
      (
        await app.request(
          jsonRequest("/api/auth/request-password-reset", { email }),
        )
      ).status,
    ).toBe(200);

    const message = await waitForEmail(
      (text) =>
        text.includes("To: reset.me@example.com") &&
        text.includes("Subject: Reset your password"),
    );
    const reset = await post("/api/auth/reset-password", {
      newPassword: NEW_PASSWORD,
      token: tokenFrom(message, /\/reset-password\/([^?\s]+)/),
    });
    expect(reset.status).toBe(200);

    expect(await sessionsOf(created.user.id)).toHaveLength(0);
    // The bearer token the client stored no longer resolves a session either.
    const stale = await app.request(
      new Request("http://localhost/api/auth/get-session", {
        headers: {
          authorization: `Bearer ${signUp.headers.get("set-auth-token")}`,
        },
      }),
    );
    expect(await stale.json()).toBeNull();

    expect((await signIn(email, OLD_PASSWORD)).status).toBe(401);
    expect((await signIn(email, NEW_PASSWORD)).status).toBe(200);
  });

  /**
   * The reset link of T6b (S2, S13).
   *
   * The message carries the server's endpoint, which is what a mail client can open, and
   * that endpoint is what hands the token to the app: the app's own deep link receives
   * `?token=`, which is the only way a native client can complete the reset.
   */
  it("aims the reset link at the app deep link and refuses any other target (S2, S13)", async () => {
    const email = "deep.link.reset@example.com";
    expect(
      (
        await post("/api/auth/sign-up/email", {
          email,
          password: OLD_PASSWORD,
          name: "Deep Link Reset",
        })
      ).status,
    ).toBe(200);

    // The allowlist is load-bearing: Better Auth validates `redirectTo` against
    // `trustedOrigins`, and an unconfigured target is refused there (the both-directions
    // decision is asserted in `apps/api/src/__tests__/auth.test.ts`, because the library
    // skips its origin check when `NODE_ENV=test`). What this suite can observe is that the
    // app's own deep link is an allowed target end to end.
    const accepted = await post("/api/auth/request-password-reset", {
      email,
      redirectTo: RESET_PASSWORD_DEEP_LINK,
    });
    expect(accepted.status).toBe(200);

    const message = await waitForEmail(
      (text) =>
        text.includes(`To: ${email}`) &&
        text.includes("Subject: Reset your password"),
    );
    const link = linkFrom(message);
    expect(link).toContain("/api/auth/reset-password/");
    expect(new URL(link).searchParams.get("callbackURL")).toBe(
      RESET_PASSWORD_DEEP_LINK,
    );

    const callback = await app.request(link);
    expect(callback.status).toBe(302);
    const location = callback.headers.get("location") ?? "";
    expect(location.startsWith(`${RESET_PASSWORD_DEEP_LINK}?token=`)).toBe(
      true,
    );
    const token = new URL(location).searchParams.get("token") ?? "";

    expect(
      (
        await post("/api/auth/reset-password", {
          newPassword: NEW_PASSWORD,
          token,
        })
      ).status,
    ).toBe(200);
    expect((await signIn(email, OLD_PASSWORD)).status).toBe(401);
    expect((await signIn(email, NEW_PASSWORD)).status).toBe(200);
  });

  /**
   * The verification landing of T6b (S2, S13, S17).
   *
   * Verification is consumed by the endpoint the email points at, so the app's landing
   * surface has exactly one thing to read: the `error` parameter, or its absence. An
   * expired token must arrive as `TOKEN_EXPIRED`, never as silence the app would show as
   * success.
   */
  it("lands verification on the app deep link and reports an expired token (S2, S13, S17)", async () => {
    const email = "deep.link.verify@example.com";
    const signUp = await post("/api/auth/sign-up/email", {
      email,
      password: OLD_PASSWORD,
      name: "Deep Link Verify",
      callbackURL: VERIFY_EMAIL_DEEP_LINK,
    });
    expect(signUp.status).toBe(200);
    const created = (await signUp.json()) as { user: { id: string } };

    const message = await waitForEmail(
      (text) =>
        text.includes(`To: ${email}`) && text.includes("/verify-email?token="),
    );
    const link = linkFrom(message);
    expect(new URL(link).searchParams.get("callbackURL")).toBe(
      VERIFY_EMAIL_DEEP_LINK,
    );

    const verified = await app.request(link);
    expect(verified.status).toBe(302);
    // No parameters on the success redirect: the token was consumed by the request above,
    // so the app reports success by the absence of an `error`.
    expect(verified.headers.get("location")).toBe(VERIFY_EMAIL_DEEP_LINK);

    const [row] = await db
      .select()
      .from(user)
      .where(eq(user.id, created.user.id));
    expect(row.emailVerified).toBe(true);

    const expiredToken = await createEmailVerificationToken(
      AUTH_SECRET,
      email,
      undefined,
      -60,
    );
    const expired = await app.request(
      `/api/auth/verify-email?token=${encodeURIComponent(expiredToken)}&callbackURL=${encodeURIComponent(VERIFY_EMAIL_DEEP_LINK)}`,
    );
    expect(expired.status).toBe(302);
    expect(expired.headers.get("location")).toBe(
      `${VERIFY_EMAIL_DEEP_LINK}?error=TOKEN_EXPIRED`,
    );
  });

  /**
   * The deployed-environment answer T6b's forgot-password form has to render honestly
   * (T4, S16, R1-002): the reset is disabled, not sent and not accepted.
   */
  it("answers that reset is disabled where no sender exists, with nothing written (T4)", async () => {
    const config = AppConfig.from({
      ENVIRONMENT: "production",
      TURSO_DATABASE_URL: `file:${join(outbox, "..", "production.db")}`,
      AUTH_SECRET,
      EMAIL_OUTBOX_DIR: join(outbox, "..", "production-outbox"),
    });
    const production = createApp(config);
    const before = readdirSync(outbox).length;

    const answer = await production.request(
      jsonRequest("/api/auth/request-password-reset", {
        email: "anyone@example.com",
        redirectTo: RESET_PASSWORD_DEEP_LINK,
      }),
    );

    expect(answer.status).toBe(400);
    expect(((await answer.json()) as { code?: string }).code).toBe(
      "RESET_PASSWORD_DISABLED",
    );
    expect(readdirSync(outbox).length).toBe(before);
  });

  /**
   * A deployed environment with a vendor configured (#171, S2, S16).
   *
   * The `send_email` binding is taken as a port, so the whole deployed flow is observed
   * without a Worker: what the vendor was asked to send is the assertion, and no token is
   * allowed to appear in any log line on the way.
   */
  it("delivers verification and reset mail through the configured vendor in a deployment (#171)", async () => {
    const sent: { to: string; subject: string; text: string; from: string }[] =
      [];
    const binding: SendEmailBinding = {
      send: async (message) => {
        sent.push(message);
        return { messageId: `cf_${sent.length}` };
      },
    };
    const config = AppConfig.from({
      ENVIRONMENT: "production",
      TURSO_DATABASE_URL: `file:${join(outbox, "..", "vendor.db")}`,
      AUTH_SECRET,
      EMAIL_FROM: "readings@myself.example",
      EMAIL_PROVIDER: "cloudflare",
      SEND_EMAIL: binding,
    });
    // The production database needs its schema: sign-up writes the auth tables, where
    // the existing production case only ever reached the disabled reset endpoint.
    await seedFromConfig(config);
    const deployment = createApp(config);
    const email = "vendor.mail@example.com";

    const captured = captureConsole();
    try {
      const signUp = await deployment.request(
        jsonRequest("/api/auth/sign-up/email", {
          email,
          password: OLD_PASSWORD,
          name: "Vendor Mail",
        }),
      );
      expect(signUp.status).toBe(200);

      // The request T4 answered `400 RESET_PASSWORD_DISABLED` for: with a vendor it is
      // answered `200`, and the message it schedules is what reaches the vendor.
      const reset = await deployment.request(
        jsonRequest("/api/auth/request-password-reset", {
          email,
          redirectTo: RESET_PASSWORD_DEEP_LINK,
        }),
      );
      expect(reset.status).toBe(200);

      await waitUntil(
        () => sent.length === 2,
        "both messages to reach the vendor",
      );
    } finally {
      captured.restore();
    }

    const verification = sent.find((message) =>
      message.subject.startsWith("Verify"),
    );
    expect(verification).toBeDefined();
    // The envelope comes from configuration, the recipient from the account, and the
    // link is the one the endpoint accepts — the same message the development sender
    // writes to its outbox.
    expect(verification!.from).toBe("readings@myself.example");
    expect(verification!.to).toBe(email);
    expect(verification!.text).toContain("/verify-email?token=");

    const resetMessage = sent.find(
      (message) => message.subject === "Reset your password",
    );
    expect(resetMessage).toBeDefined();
    expect(resetMessage!.to).toBe(email);
    expect(resetMessage!.text).toContain("/api/auth/reset-password/");

    // No token reaches a log line in a deployed environment (R1-002).
    const logged = captured.lines.join("\n");
    expect(logged).not.toContain("token=");
    expect(logged).not.toContain("/reset-password/");

    // S23 is unchanged by a delivered sender: enforcement stays off, and the message is
    // still requested through `sendOnSignUp`.
    const options = createAuth(config).options;
    expect(options.emailVerification?.sendOnSignUp).toBe(true);
    expect(
      (options.emailAndPassword as { requireEmailVerification?: boolean })
        .requireEmailVerification,
    ).toBeUndefined();
  });

  /**
   * The failure mode that must not regress (S2, S16, #171): a vendor outage may never
   * fail the request that scheduled the message.
   *
   * Better Auth hands the send to `advanced.backgroundTasks` (`waitUntil`), so the auth
   * response is already written when the vendor refuses. Asserted for the two requests
   * that send, with a binding that rejects like a network failure or a 500 would.
   */
  it("answers sign-up and reset even when the configured vendor fails (S2, S16)", async () => {
    let attempts = 0;
    const binding: SendEmailBinding = {
      send: async () => {
        attempts += 1;
        throw new Error("Email Service returned 500");
      },
    };
    const config = AppConfig.from({
      ENVIRONMENT: "production",
      TURSO_DATABASE_URL: `file:${join(outbox, "..", "failing-vendor.db")}`,
      AUTH_SECRET,
      EMAIL_PROVIDER: "cloudflare",
      SEND_EMAIL: binding,
      // A vendor without a sender address is refused when the configuration resolves, so
      // this deployment names one: the failure under test is the vendor's, not the config's.
      EMAIL_FROM: "readings@myself.example",
    });
    await seedFromConfig(config);
    const deployment = createApp(config);
    const email = "vendor.down@example.com";

    const captured = captureConsole();
    let signUpStatus: number;
    let resetStatus: number;
    try {
      const signUp = await deployment.request(
        jsonRequest("/api/auth/sign-up/email", {
          email,
          password: OLD_PASSWORD,
          name: "Vendor Down",
        }),
      );
      signUpStatus = signUp.status;

      const reset = await deployment.request(
        jsonRequest("/api/auth/request-password-reset", { email }),
      );
      resetStatus = reset.status;

      // The send is really attempted, so the two answers above are not 200 because
      // nothing was tried.
      await waitUntil(() => attempts === 2, "both sends to reach the vendor");
      await waitUntil(
        () =>
          captured.lines.some((line) =>
            line.includes("Email Service returned 500"),
          ),
        "the dispatcher to log the failure",
      );
    } finally {
      captured.restore();
    }

    expect(signUpStatus).toBe(200);
    expect(resetStatus).toBe(200);
    // The failure is visible to the operator, and it carries no link: the error the
    // adapter raises names the vendor and the status, never the message body.
    const logged = captured.lines.join("\n");
    expect(logged).toContain("Failed to run background task");
    expect(logged).toContain("Email Service returned 500");
    expect(logged).toContain("500");
    expect(logged).not.toContain("token=");
  });

  it("rotates the seeded admin credential through the reset flow (L21, T4)", async () => {
    const rotated = "rotated-admin-password";

    // An existing admin session is exactly what a rotation must invalidate.
    expect((await signIn(ADMIN_USER_EMAIL, ADMIN_TEST_PASSWORD)).status).toBe(
      200,
    );
    expect((await sessionsOf(ADMIN_USER_ID)).length).toBeGreaterThan(0);

    expect(
      (
        await app.request(
          jsonRequest("/api/auth/request-password-reset", {
            email: ADMIN_USER_EMAIL,
          }),
        )
      ).status,
    ).toBe(200);

    const message = await waitForEmail(
      (text) =>
        text.includes(`To: ${ADMIN_USER_EMAIL}`) &&
        text.includes("Subject: Reset your password"),
    );
    expect(
      (
        await app.request(
          jsonRequest("/api/auth/reset-password", {
            newPassword: rotated,
            token: tokenFrom(message, /\/reset-password\/([^?\s]+)/),
          }),
        )
      ).status,
    ).toBe(200);

    // The seed does not overwrite a credential (L21); rotation is this flow's job. The
    // new password works, the old one is rejected, and the admin keeps its role.
    expect(await sessionsOf(ADMIN_USER_ID)).toHaveLength(0);
    expect((await signIn(ADMIN_USER_EMAIL, ADMIN_TEST_PASSWORD)).status).toBe(
      401,
    );
    const rotatedSignIn = await signIn(ADMIN_USER_EMAIL, rotated);
    expect(rotatedSignIn.status).toBe(200);
    const body = (await rotatedSignIn.json()) as {
      user: { id: string; role?: string };
    };
    expect(body.user.id).toBe(ADMIN_USER_ID);
    expect(body.user.role).toBe(ADMIN_ROLE);
  });
});
