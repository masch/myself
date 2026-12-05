import type { AuthorRepository, ReadingRepository } from "./ports";

export const Environments = {
  PRODUCTION: "production",
  STAGING: "staging",
  DEVELOPMENT: "development",
  TEST: "test",
} as const;

export type Environment = (typeof Environments)[keyof typeof Environments];

export const VALID_ENVIRONMENTS = Object.values(Environments);

export function isValidEnvironment(env: string): env is Environment {
  return (VALID_ENVIRONMENTS as readonly string[]).includes(env);
}

export type ApiBindings = {
  TURSO_DATABASE_URL?: string;
  TURSO_AUTH_TOKEN?: string;
  ENVIRONMENT?: string;
  PORT?: string;
  AUTH_SECRET?: string;
  AUTH_URL?: string;
  /**
   * The `SameSite` policy of the session cookie (S2): `lax` (default), `strict`, or
   * `none`. `none` is only accepted in an environment whose cookie is `Secure`
   * (staging, production) and is refused at startup anywhere else.
   */
  AUTH_COOKIE_SAME_SITE?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /**
   * Comma-separated list of origins allowed to call this API from a browser (S15,
   * S22, S26). Never a wildcard: the web target authenticates with a cookie, and a
   * credential-bearing response is only readable when the origin is named.
   */
  CORS_ALLOWED_ORIGINS?: string;
  /**
   * Password of the single admin identity the seed creates (S20, R1-001). A secret:
   * the repository carries no admin credential, and an absent value means the seed
   * creates no admin at all.
   */
  ADMIN_USER_PASSWORD?: string;
  /**
   * Password of the single producer identity the seed creates (S3, R1-001). A secret:
   * the repository carries no producer credential, and an absent value means the seed
   * creates no producer at all.
   */
  PRODUCER_USER_PASSWORD?: string;
  /**
   * Envelope sender of every verification and reset message (S16). A real vendor only
   * sends from a verified domain, so this is deployment configuration; it defaults to a
   * placeholder the development sender merely records.
   */
  EMAIL_FROM?: string;
  /**
   * Directory the development email sender writes messages to (S16), so a developer can
   * open the link without a mail client. Absent means the sender's own default (the
   * system temp directory).
   */
  EMAIL_OUTBOX_DIR?: string;
  /**
   * The vendor a deployed environment sends through (#171, S16): `resend` or
   * `cloudflare`, matched exactly. Absent means no vendor, which keeps the previous
   * behaviour there (no sender plus one boot warning); an unknown or incomplete value is
   * refused at configuration resolution instead of falling back to that warning.
   */
  EMAIL_PROVIDER?: string;
  /**
   * Resend API key of the account whose sending domain is verified (#171). Required when
   * `EMAIL_PROVIDER` is `resend`, and a secret: it is set with `wrangler secret put`, never
   * in `wrangler.jsonc`.
   */
  EMAIL_RESEND_API_KEY?: string;
  /**
   * The Worker's `send_email` binding (#171), declared in `wrangler.jsonc` and injected
   * through the environment like any other binding. Required when `EMAIL_PROVIDER` is
   * `cloudflare`; a local runtime has no such binding.
   *
   * `unknown` on purpose: the value arrives from an environment record that is typed as
   * strings, and only the runtime value is trustworthy — `isSendEmailBinding` is what
   * narrows it.
   */
  SEND_EMAIL?: unknown;
};

/**
 * One message as a Cloudflare `send_email` binding takes it (#171, S16).
 *
 * The binding's own `send` accepts exactly these five fields (plus optional extras such as
 * `replyTo`), so the adapter hands the interface's fields straight through.
 */
export interface SendEmailMessage {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * The Cloudflare Email Service binding, as a port (#171, S16).
 *
 * Declared structurally rather than imported from `cloudflare:workers`, for the same
 * reason the execution context is (`auth.ts`): that specifier cannot be loaded by the Bun
 * test runner, and a fake binding is all a test needs to assert what was sent.
 */
export interface SendEmailBinding {
  send(message: SendEmailMessage): Promise<unknown>;
}

/** Whether an environment value is a usable `send_email` binding. */
export function isSendEmailBinding(value: unknown): value is SendEmailBinding {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { send?: unknown }).send === "function"
  );
}

export type ApiVariables = {
  authorRepo: AuthorRepository;
  readingRepo: ReadingRepository;
  environment: Environment;
};

export type AppEnv = {
  Bindings: ApiBindings;
  Variables: ApiVariables;
};
