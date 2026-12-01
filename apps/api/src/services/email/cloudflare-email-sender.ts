import type { SendEmailBinding } from "../../types";
import type { EmailMessage, EmailSender } from "./email-sender";

export interface CloudflareEmailSenderOptions {
  /**
   * The Worker's `send_email` binding, named `SEND_EMAIL` in `wrangler.jsonc`.
   *
   * Taken as a port rather than read off `cloudflare:workers`: the binding is injected
   * through the environment like any other, so handing it in is what lets this sender run
   * where there is no Worker, and what lets a test assert what it was asked to send
   * without an email account.
   */
  binding: SendEmailBinding;
}

/**
 * The Cloudflare Email Service implementation of `EmailSender` (S16, #171).
 *
 * The binding takes the same five fields the interface carries, so the send is one call
 * and no reshaping: the vendor's own client validates the envelope and the verified
 * domain. A rejection from the binding propagates unchanged — it already describes what
 * Cloudflare refused, and the caller is Better Auth's background task, which logs it
 * without failing the request that scheduled the message.
 */
export class CloudflareEmailSender implements EmailSender {
  private readonly binding: SendEmailBinding;

  constructor(options: CloudflareEmailSenderOptions) {
    this.binding = options.binding;
  }

  async send(message: EmailMessage): Promise<void> {
    await this.binding.send({
      from: message.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  }
}
