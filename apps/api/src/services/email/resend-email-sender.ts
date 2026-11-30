import type { EmailMessage, EmailSender } from "./email-sender";

/**
 * Resend's send endpoint (S16, #171).
 *
 * One HTTPS POST per message, authenticated with an API key from configuration. Named
 * here so a test can assert the URL instead of repeating a literal.
 */
export const RESEND_SEND_URL = "https://api.resend.com/emails";

/**
 * The transport, as a seam.
 *
 * The adapter needs exactly one thing from the platform — a `fetch` that takes a URL and
 * an init and resolves a `Response` — so a test asserts the request Resend would receive
 * without the network, and the Worker keeps using its own `fetch`.
 */
export type ResendTransport = (
  url: string,
  init: RequestInit,
) => Promise<Response>;

export interface ResendEmailSenderOptions {
  /** Resend API key of the account whose domain is verified (`EMAIL_RESEND_API_KEY`). */
  apiKey: string;
  /** Test seam: the transport. Defaults to the runtime's global `fetch`. */
  transport?: ResendTransport;
}

/**
 * The Resend implementation of `EmailSender` (S16, #171).
 *
 * The message is the interface's five fields and nothing else: `from` because Resend
 * sends only from a domain verified on the account, and both bodies because a client may
 * render either. Configuration (the key) is held by the sender, not by the message, so a
 * template never sees a credential.
 *
 * Failures are reported as a thrown `Error` and never resolved silently: the caller is
 * Better Auth's background task, which turns a rejection into one operator-visible log
 * line without failing the request that scheduled it. The error deliberately carries
 * neither the vendor's response text nor the message body — both can echo the link, and
 * the link carries a live single-use token (R1-002).
 */
export class ResendEmailSender implements EmailSender {
  private readonly apiKey: string;
  private readonly transport: ResendTransport;

  constructor(options: ResendEmailSenderOptions) {
    this.apiKey = options.apiKey;
    this.transport = options.transport ?? ((url, init) => fetch(url, init));
  }

  async send(message: EmailMessage): Promise<void> {
    let response: Response;
    try {
      response = await this.transport(RESEND_SEND_URL, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          from: message.from,
          to: message.to,
          subject: message.subject,
          text: message.text,
          html: message.html,
        }),
      });
    } catch (error) {
      throw new Error(
        `Resend could not be reached: ${reasonOf(error)}. Nothing was delivered.`,
      );
    }

    if (!response.ok) {
      throw new Error(
        `Resend rejected the message: HTTP ${response.status}. Nothing was delivered.`,
      );
    }
  }
}

/** The sentence of a failure, without a stack: this ends up on one log line. */
function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
