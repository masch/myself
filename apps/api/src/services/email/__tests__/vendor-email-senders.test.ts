import { describe, expect, it } from "bun:test";
import { AppConfig } from "../../../config";
import type { Environment, SendEmailBinding } from "../../../types";
import { DevelopmentEmailSender } from "../development-email-sender";
import { CloudflareEmailSender } from "../cloudflare-email-sender";
import { resetPasswordMessage, type EmailMessage } from "../email-sender";
import { createEmailSender, noEmailSenderWarning } from "../index";
import {
  RESEND_SEND_URL,
  ResendEmailSender,
  type ResendTransport,
} from "../resend-email-sender";

/** The one message both vendor adapters are asserted against. */
function resetMessage(): EmailMessage {
  return resetPasswordMessage({
    from: "readings@myself.example",
    user: { email: "ada@example.com", name: "Ada Lovelace" },
    url: "https://api.myself.example/api/auth/reset-password/token-abc123?callbackURL=myself%3A%2F%2Freset-password",
  });
}

function configFor(
  environment: Environment,
  bindings: Record<string, unknown> = {},
): AppConfig {
  return AppConfig.from({
    ENVIRONMENT: environment,
    TURSO_DATABASE_URL: ":memory:",
    ...bindings,
  });
}

/** Captures `console.warn` around a factory call, for the boot-warning cases. */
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

describe("Resend adapter (S16)", () => {
  it("POSTs the message to Resend with the key and exactly the interface's fields", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const transport: ResendTransport = async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ id: "msg_123" }), { status: 200 });
    };

    const message = resetMessage();
    await new ResendEmailSender({
      apiKey: "re_test_key",
      transport,
    }).send(message);

    // One request, to the vendor's documented send endpoint.
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call!.url).toBe("https://api.resend.com/emails");
    expect(RESEND_SEND_URL).toBe("https://api.resend.com/emails");
    expect(call!.init.method).toBe("POST");

    const headers = new Headers(call!.init.headers);
    expect(headers.get("authorization")).toBe("Bearer re_test_key");
    expect(headers.get("content-type")).toBe("application/json");

    // The body is the interface's five fields and nothing invented by the adapter.
    expect(JSON.parse(String(call!.init.body))).toEqual({
      from: "readings@myself.example",
      to: "ada@example.com",
      subject: "Reset your password",
      text: message.text,
      html: message.html,
    });
  });

  it("surfaces an HTTP refusal without the body that carries the token (S16, R1-002)", async () => {
    const sender = new ResendEmailSender({
      apiKey: "re_test_key",
      // A vendor error can echo the request, and the request carries a live token.
      transport: async () =>
        new Response('{"message":"The domain is not verified"}', {
          status: 500,
        }),
    });

    let error: Error | undefined;
    try {
      await sender.send(resetMessage());
    } catch (thrown) {
      error = thrown as Error;
    }

    expect(error).toBeInstanceOf(Error);
    expect(error!.message).toContain("Resend rejected the message");
    expect(error!.message).toContain("500");
    expect(error!.message).not.toContain("token-abc123");
    expect(error!.message).not.toContain("not verified");
  });

  it("surfaces an unreachable transport as a failure that names no token (S2)", async () => {
    const sender = new ResendEmailSender({
      apiKey: "re_test_key",
      transport: async () => {
        throw new TypeError("fetch failed");
      },
    });

    let error: Error | undefined;
    try {
      await sender.send(resetMessage());
    } catch (thrown) {
      error = thrown as Error;
    }

    expect(error!.message).toContain("Resend could not be reached");
    expect(error!.message).toContain("fetch failed");
    expect(error!.message).not.toContain("token-abc123");
  });
});

describe("Cloudflare Email Service adapter (S16)", () => {
  it("sends the message through the send_email binding as the interface states it", async () => {
    const received: unknown[] = [];
    const binding: SendEmailBinding = {
      send: async (message) => {
        received.push(message);
        return { messageId: "cf_123" };
      },
    };

    const message = resetMessage();
    await new CloudflareEmailSender({ binding }).send(message);

    expect(received).toEqual([
      {
        from: "readings@myself.example",
        to: "ada@example.com",
        subject: "Reset your password",
        text: message.text,
        html: message.html,
      },
    ]);
  });

  it("propagates a binding failure so the background dispatcher decides (S2)", async () => {
    const binding: SendEmailBinding = {
      send: async () => {
        throw new Error("Email Service returned 500");
      },
    };

    let error: Error | undefined;
    try {
      await new CloudflareEmailSender({ binding }).send(resetMessage());
    } catch (thrown) {
      error = thrown as Error;
    }

    expect(error!.message).toContain("500");
    expect(error!.message).not.toContain("token-abc123");
  });
});

describe("the sender factory matrix (S16)", () => {
  const deployed = {
    AUTH_SECRET: "unit-test-secret",
  } as const;

  it("returns the configured vendor in a deployed environment, with no warning", () => {
    const resend = configFor("production", {
      ...deployed,
      EMAIL_PROVIDER: "resend",
      EMAIL_RESEND_API_KEY: "re_test_key",
    });
    const resendCall = warningsWhile(() => createEmailSender(resend));
    expect(resendCall.result).toBeInstanceOf(ResendEmailSender);
    expect(resendCall.warnings).toEqual([]);

    const binding: SendEmailBinding = {
      send: async () => ({ messageId: "cf_123" }),
    };
    const cloudflare = configFor("staging", {
      ...deployed,
      EMAIL_PROVIDER: "cloudflare",
      SEND_EMAIL: binding,
    });
    const cloudflareCall = warningsWhile(() => createEmailSender(cloudflare));
    expect(cloudflareCall.result).toBeInstanceOf(CloudflareEmailSender);
    expect(cloudflareCall.warnings).toEqual([]);
  });

  it("keeps today's answer where no vendor is configured: no sender and one warning", () => {
    // Built first: a deployed config also warns about its empty CORS allowlist, and this
    // case is about the sender's single warning.
    const config = configFor("production", deployed);
    const { result, warnings } = warningsWhile(() => createEmailSender(config));

    expect(result).toBeUndefined();
    expect(warnings).toEqual([noEmailSenderWarning("production")]);
  });

  it("keeps the development sender in development and test even with a vendor configured", () => {
    // A vendor that is configured but not used locally is the point: a verification or
    // reset token must not leave the machine from a local run (R1-002).
    for (const environment of ["development", "test"] as const) {
      const config = configFor(environment, {
        EMAIL_PROVIDER: "resend",
        EMAIL_RESEND_API_KEY: "re_test_key",
      });
      expect(createEmailSender(config)).toBeInstanceOf(DevelopmentEmailSender);
    }
  });
});
