import { DEPLOYED_ENVIRONMENTS, type AppConfig } from "../../config";
import { CloudflareEmailSender } from "./cloudflare-email-sender";
import { DevelopmentEmailSender } from "./development-email-sender";
import type { EmailSender } from "./email-sender";
import { ResendEmailSender } from "./resend-email-sender";

export * from "./email-sender";
export * from "./development-email-sender";
export * from "./resend-email-sender";
export * from "./cloudflare-email-sender";

/**
 * What a deployment without a configured vendor prints once at boot (S16, R1-002).
 *
 * One line, not one per request, and it never carries a link or a token: the whole
 * point of the refusal is that a deployed environment must not see reset tokens it
 * cannot deliver.
 */
export function noEmailSenderWarning(environment: string): string {
  return (
    `[email] No email sender is configured for ENVIRONMENT="${environment}": ` +
    "EMAIL_PROVIDER is unset, and the development sender refuses to run in a deployed " +
    "environment because it writes verification and reset links to a file and to the " +
    "log (S16, R1-002). Set EMAIL_PROVIDER=resend with EMAIL_RESEND_API_KEY, or " +
    "EMAIL_PROVIDER=cloudflare with the SEND_EMAIL binding. Verification and " +
    "password-reset email are disabled until one of them is configured."
  );
}

/**
 * The one place the sender is chosen (S16, #171).
 *
 * The vendor is configuration, not a code decision, so swapping it never touches this
 * file's callers:
 *
 * - development and test get the development sender, whatever is configured. A local run
 *   must never post a live verification or reset token to an external vendor (R1-002), so
 *   `EMAIL_PROVIDER` there only records what a deployment will use.
 * - a deployed environment (staging, production) with a vendor returns that vendor: Resend
 *   over HTTPS with its API key, or Cloudflare Email Service through the Worker's
 *   `send_email` binding.
 * - a deployed environment with no vendor keeps the previous behaviour exactly: no sender
 *   and one boot warning, because the development sender refuses to run there.
 *
 * A vendor named without what it needs is refused earlier, at configuration resolution
 * (`resolveEmailConfig`), so it fails at boot with the variable named rather than on the
 * first password reset.
 *
 * `revokeSessionsOnPasswordReset` stays on regardless, because it is a property of the
 * reset flow and not of the sender.
 */
export function createEmailSender(config: AppConfig): EmailSender | undefined {
  if (DEPLOYED_ENVIRONMENTS.includes(config.environment)) {
    const vendor = config.email.vendor;

    if (!vendor) {
      console.warn(noEmailSenderWarning(config.environment));
      return undefined;
    }

    return vendor.provider === "resend"
      ? new ResendEmailSender({ apiKey: vendor.apiKey })
      : new CloudflareEmailSender({ binding: vendor.binding });
  }

  return new DevelopmentEmailSender({
    environment: config.environment,
    outboxDir: config.email.outboxDir,
  });
}
