import type { EmailMessage, EmailSender } from "./email-sender";

/**
 * Resend's send endpoint (S16, #171).
 *
 * One HTTPS POST per message, authenticated with an API key from configuration. Named
 * here so a test can assert the URL instead of repeating a literal.
 */
export const RESEND_SEND_URL = "https://api.resend.com/emails";

/**
 * How long one send may hold the invocation (S4).
 *
 * The send runs on Better Auth's `waitUntil` background path, where nothing bounds it:
 * a vendor endpoint that black-holes the connection would hold the invocation until the
 * runtime's own limit and delay the only operator-visible failure line. Ten seconds is
 * two orders of magnitude above Resend's normal answer and well inside a Worker's
 * request budget, so a healthy send never sees it, and a dead one is abandoned with the
 * caller told that nothing was delivered.
 */
export const RESEND_SEND_TIMEOUT_MS = 10_000;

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
  /**
   * Test seam: the bound of one send, in milliseconds.
   *
   * Defaults to `RESEND_SEND_TIMEOUT_MS`. It exists so a test proves the bound with a
   * transport that never settles instead of holding a real ten-second clock.
   */
  timeoutMs?: number;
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
 *
 * Every send is bounded (`RESEND_SEND_TIMEOUT_MS`): the request carries an `AbortSignal`
 * the adapter aborts when the bound expires, so a vendor that never answers is abandoned
 * instead of holding the invocation, and the failure says nothing was delivered.
 */
export class ResendEmailSender implements EmailSender {
  private readonly apiKey: string;
  private readonly transport: ResendTransport;
  private readonly timeoutMs: number;

  constructor(options: ResendEmailSenderOptions) {
    this.apiKey = options.apiKey;
    this.transport = options.transport ?? ((url, init) => fetch(url, init));
    this.timeoutMs = options.timeoutMs ?? RESEND_SEND_TIMEOUT_MS;
  }

  async send(message: EmailMessage): Promise<void> {
    // A local controller rather than `AbortSignal.timeout`, so the refusal can say what
    // happened instead of echoing whatever the runtime calls its own timeout.
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);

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
        signal: controller.signal,
      });
    } catch (error) {
      if (timedOut) {
        throw new Error(
          `Resend did not answer within ${this.timeoutMs} ms and the request was aborted. Nothing was delivered.`,
        );
      }
      throw new Error(
        `Resend could not be reached: ${reasonOf(error)}. Nothing was delivered.`,
      );
    } finally {
      // A send that answered leaves no timer behind to hold the invocation.
      clearTimeout(timer);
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
