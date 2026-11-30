import { describe, expect, it } from "bun:test";
import { AppConfig } from "../../../config";
import type { Environment, SendEmailBinding } from "../../../types";
import { DevelopmentEmailSender } from "../development-email-sender";
import { CloudflareEmailSender } from "../cloudflare-email-sender";
import { resetPasswordMessage, type EmailMessage } from "../email-sender";
import { createEmailSender, noEmailSenderWarning } from "../index";
import {
  RESEND_SEND_TIMEOUT_MS,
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

  it("gives every send an abort signal and a bound that is seconds, not forever (S4)", async () => {
    let signal: AbortSignal | null | undefined;
    const sender = new ResendEmailSender({
      apiKey: "re_test_key",
      transport: async (_url, init) => {
        signal = init.signal;
        return new Response(null, { status: 200 });
      },
    });

    await sender.send(resetMessage());

    // A send the vendor never answers must be abandonable, so the transport is always
    // handed a signal; on the success path it is never aborted.
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal!.aborted).toBe(false);
    expect(RESEND_SEND_TIMEOUT_MS).toBe(10_000);
  });

  it("abandons a send the vendor never answers and says nothing was delivered (S4)", async () => {
    // A black-holed endpoint: the promise never settles on its own, so only the adapter's
    // own bound can end it. No clock is waited on — the bound is a seam.
    const transport: ResendTransport = (_url, init) => {
      const signal = init.signal;
      if (!signal) {
        return Promise.reject(
          new Error(
            "the transport was given no abort signal, so the send has no bound",
          ),
        );
      }
      return new Promise<Response>((_resolve, reject) => {
        signal.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });
    };

    const sender = new ResendEmailSender({
      apiKey: "re_test_key",
      transport,
      timeoutMs: 20,
    });

    let error: Error | undefined;
    try {
      await sender.send(resetMessage());
    } catch (thrown) {
      error = thrown as Error;
    }

    expect(error).toBeInstanceOf(Error);
    expect(error!.message).toContain("Resend did not answer within 20 ms");
    expect(error!.message).toContain("Nothing was delivered");
    // The abandoned request still must not echo the link, which carries a live token.
    expect(error!.message).not.toContain("token-abc123");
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
    // A vendor is only coherent with a real sender address, so every case that names one
    // names the address too (`resolveEmailConfig` refuses the development placeholder).
    EMAIL_FROM: "readings@myself.example",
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
        EMAIL_FROM: "readings@myself.example",
        EMAIL_PROVIDER: "resend",
        EMAIL_RESEND_API_KEY: "re_test_key",
      });
      expect(createEmailSender(config)).toBeInstanceOf(DevelopmentEmailSender);
    }
  });
});
