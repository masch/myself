import type { ApiBindings, Environment, SendEmailBinding } from "./types";
import {
  Environments,
  isSendEmailBinding,
  isValidEnvironment,
  VALID_ENVIRONMENTS,
} from "./types";

export interface DatabaseConfig {
  url: string;
  authToken?: string;
}

/**
 * The browser origins this API may be called from (S15, S22, S26).
 *
 * An explicit allowlist is what makes the cookie transport sound: `Access-Control-Allow-
 * Credentials` and a wildcard origin cannot coexist, so the origin has to be named. The
 * list is also handed to Better Auth as `trustedOrigins`, because the library rejects a
 * request whose `Origin` it does not trust (it answered `Invalid origin` before this).
 */
export interface CorsConfig {
  allowedOrigins: string[];
}

const WILDCARD_ORIGIN = "*";

function parseOrigin(entry: string): string {
  if (entry === WILDCARD_ORIGIN) {
    throw new Error(
      'Invalid CORS_ALLOWED_ORIGINS configuration: "*" is not allowed, because credentialed CORS cannot use a wildcard. Name each origin explicitly',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(entry);
  } catch {
    throw new Error(
      `Invalid CORS_ALLOWED_ORIGINS entry: "${entry}". Expected an origin such as https://app.example.com`,
    );
  }

  // An origin is scheme + host + port, and nothing else: a path, a query or a
  // trailing slash in the configuration would silently never match a request.
  if (parsed.origin !== entry) {
    throw new Error(
      `Invalid CORS_ALLOWED_ORIGINS entry: "${entry}". Expected a bare origin with no path or trailing slash, such as https://app.example.com`,
    );
  }

  return parsed.origin;
}

/**
 * Reads the allowlist. An absent or blank value means "no browser origin is allowed",
 * which is the fail-closed default: native clients send no `Origin` and are unaffected.
 */
export function resolveCorsConfig(
  raw?: string,
  environment: Environment = Environments.DEVELOPMENT,
): CorsConfig {
  const entries = (raw ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  const allowedOrigins = entries.map(parseOrigin);

  if (allowedOrigins.length === 0) {
    // Not fatal (an API with no browser client is legitimate), but a deployment that
    // forgot it would refuse every browser request, and that must not be a surprise
    // discovered by a user. One line per boot, not per request.
    if (SECRET_REQUIRED_ENVIRONMENTS.includes(environment)) {
      console.warn(
        "[cors] CORS_ALLOWED_ORIGINS is empty: no browser origin may call this API. Set it (comma-separated origins) for the web target.",
      );
    }
  }

  return { allowedOrigins };
}

export interface GoogleProviderConfig {
  clientId: string;
  clientSecret: string;
}

/**
 * The `SameSite` values a session cookie may carry (S2).
 *
 * Lower case on purpose: it is the exact token Better Auth's own cookie builder
 * writes (`better-auth/dist/cookies/index.mjs:35`).
 */
export const COOKIE_SAME_SITE_VALUES = ["lax", "strict", "none"] as const;

export type CookieSameSite = (typeof COOKIE_SAME_SITE_VALUES)[number];

/** Nothing weakens unless it is asked for (S2): the default is the same everywhere. */
export const DEFAULT_COOKIE_SAME_SITE: CookieSameSite = "lax";

/**
 * The session cookie's attributes, resolved from the environment (S2, S22).
 *
 * `httpOnly` and `path` are part of the resolved shape rather than inherited: a cookie
 * a script can read is the thing S22 forbids, so it is stated here and handed to the
 * library as `advanced.defaultCookieAttributes`, where Better Auth spreads it over its
 * own defaults (`better-auth/dist/cookies/index.mjs:34-40`).
 */
export interface CookieConfig {
  sameSite: CookieSameSite;
  secure: boolean;
  httpOnly: true;
  path: "/";
}

/**
 * Resolves the cookie posture (S2).
 *
 * Two rules, and both are startup errors rather than something the browser will quietly
 * undo:
 *
 * - `SameSite=None` requires `Secure`, because a browser drops `None` without `Secure`
 *   (Chromium and Safari both do), which is a web session that silently stops working.
 *   No local environment can choose `none`: only the deployed environments are served
 *   over https, so only they are ever `Secure`.
 * - A value outside `lax|strict|none` is refused. It is matched exactly, because a typo
 *   that fell back to a default would be a posture nobody chose.
 *
 * Absent or blank means the default, which is what keeps `lax` in every environment a
 * deployment has not explicitly widened.
 */
export function resolveCookieConfig(
  environment: Environment,
  bindings: Partial<ApiBindings> = {},
): CookieConfig {
  // Re-resolved here for the same reason as `resolveAuthConfig`: a caller that escapes
  // the type system must not reach the `None`/`Secure` rule with an environment nobody
  // chose.
  const resolvedEnvironment = resolveEnvironment(environment);
  const requested = bindings.AUTH_COOKIE_SAME_SITE?.trim();
  const sameSite: string = requested || DEFAULT_COOKIE_SAME_SITE;

  if (!(COOKIE_SAME_SITE_VALUES as readonly string[]).includes(sameSite)) {
    throw new Error(
      `Invalid AUTH_COOKIE_SAME_SITE configuration: "${sameSite}". Expected one of: ${COOKIE_SAME_SITE_VALUES.join(", ")}`,
    );
  }

  // A deployed Worker is https-only, so its cookie is always `Secure`; a local one is
  // plain http, so it is not.
  const secure = DEPLOYED_ENVIRONMENTS.includes(resolvedEnvironment);

  if (sameSite === "none" && !secure) {
    throw new Error(
      `Invalid AUTH_COOKIE_SAME_SITE configuration: "none" requires a Secure cookie. ENVIRONMENT="${resolvedEnvironment}" is not a deployed environment, so the session cookie is not Secure there, and a browser drops SameSite=None without Secure — the web session would silently stop working. Use "lax" or "strict" here, or set "none" in staging or production`,
    );
  }

  return {
    sameSite: sameSite as CookieSameSite,
    secure,
    httpOnly: true,
    path: "/",
  };
}

/**
 * Everything the Better Auth instance needs from the environment (S1).
 *
 * Google is optional as a whole: a checkout without Google credentials must still
 * boot, so the provider is only described when both of its values are present.
 */
export interface AuthConfig {
  secret?: string;
  baseUrl: string;
  google?: GoogleProviderConfig;
  rateLimit: AuthRateLimitConfig;
  /** Session cookie posture (S2, S22), handed to the instance as-is. */
  cookies: CookieConfig;
}

/**
 * The auth rate limiter's rule, expressed in the library's own terms.
 *
 * `window` is in seconds and `max` is the number of requests allowed within it;
 * both match Better Auth 1.7.28's defaults.
 */
export interface AuthRateLimitConfig {
  enabled: boolean;
  window: number;
  max: number;
}

/**
 * Environments where the auth rate limiter must run (S14, L22).
 *
 * Both are deployed and reachable from the internet, and better-auth's built-in rule
 * (3 sign-in/sign-up attempts per 10 seconds per address) is the brute-force guard
 * for the password endpoints. `development` and `test` are local, not internet-facing,
 * and the library itself keeps its limiter off there; enabling it locally would only
 * punish rapid manual sign-ins and throttle the test suite.
 */
export const RATE_LIMIT_ENVIRONMENTS: readonly Environment[] = [
  Environments.STAGING,
  Environments.PRODUCTION,
];

/** Better Auth 1.7.28 default window, in seconds. */
export const RATE_LIMIT_WINDOW_SECONDS = 10;

/** Better Auth 1.7.28 default request budget per window. */
export const RATE_LIMIT_MAX_REQUESTS = 100;

/**
 * The limiter state for an environment, set explicitly.
 *
 * Better Auth enables its limiter only when `isProduction` (its `NODE_ENV` read) is
 * true. This app sets `ENVIRONMENT`, not `NODE_ENV`, and Wrangler's build-time
 * replacement does not reach the library's proxied read, so the library's default
 * left sign-in throttling off everywhere. The decision is made here instead, from the
 * environment the app actually resolves.
 */
export function resolveRateLimitConfig(
  environment: Environment,
): AuthRateLimitConfig {
  return {
    enabled: RATE_LIMIT_ENVIRONMENTS.includes(environment),
    window: RATE_LIMIT_WINDOW_SECONDS,
    max: RATE_LIMIT_MAX_REQUESTS,
  };
}

export const DEFAULT_ENVIRONMENT: Environment = "development";

export function resolveEnvironment(raw?: string): Environment {
  if (!raw) {
    throw new Error(
      `Missing required ENVIRONMENT configuration. Expected one of: ${VALID_ENVIRONMENTS.join(", ")}`,
    );
  }

  if (!isValidEnvironment(raw)) {
    throw new Error(
      `Invalid ENVIRONMENT configuration: "${raw}". Expected one of: ${VALID_ENVIRONMENTS.join(", ")}`,
    );
  }

  return raw;
}

export const DEFAULT_PORT = 8787;

export function resolvePort(raw?: string): number {
  if (!raw) {
    return DEFAULT_PORT;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) {
    throw new Error(
      `Invalid PORT configuration: "${raw}". Expected a valid TCP port number between 1 and 65535`,
    );
  }
  return parsed;
}

export const DEFAULT_AUTH_BASE_URL = "http://localhost:8787";

/**
 * Deep link a reset link is allowed to hand its token to (S2, S13).
 *
 * Better Auth validates a `redirectTo` against `trustedOrigins`, and it supports custom
 * schemes (`matchesOriginPattern` parses `myapp://host` explicitly), so the app's own
 * scheme can be named without loosening anything: `myself://reset-password` is one exact
 * origin, not `myself://*`.
 */
export const RESET_PASSWORD_DEEP_LINK = "myself://reset-password";

/** Deep link the verification endpoint lands on, with or without `?error=` (S2, S13). */
export const VERIFY_EMAIL_DEEP_LINK = "myself://verify-email";

/**
 * The redirect targets the app clients can be sent to (S2, S13).
 *
 * Separate from the CORS allowlist on purpose: a deep link is not a browser origin, and
 * it must never widen what a browser may call. `apps/mobile/src/infrastructure/auth/`
 * sends these same two values, and `apps/api/src/__tests__/auth.test.ts` pins them to the
 * scheme declared in `apps/mobile/app.json`.
 */
export const APP_DEEP_LINK_ORIGINS: readonly string[] = [
  RESET_PASSWORD_DEEP_LINK,
  VERIFY_EMAIL_DEEP_LINK,
];

/**
 * Environments where a missing Better Auth secret is fatal.
 *
 * Better Auth's own default-secret guard keys off `NODE_ENV === "production"`,
 * which this app never sets — it uses `ENVIRONMENT`. Without this check,
 * `ENVIRONMENT=staging` with no secret would silently sign sessions with Better
 * Auth's public default secret, so every session token would be forgeable.
 */
export const SECRET_REQUIRED_ENVIRONMENTS: readonly Environment[] = [
  Environments.STAGING,
  Environments.PRODUCTION,
];

/**
 * Environments that run as a deployed Worker (S16).
 *
 * The development email sender refuses to be constructed in any of them (R1-002): it
 * writes verification and reset links to a file and to the log, and both links carry a
 * live single-use token. Staging is included because it is a deployed Worker with a
 * publicly reachable URL and no local filesystem, so its "written message" would be
 * lost while the logged token would be exposed — the same leak, with a worse outcome.
 */
export const DEPLOYED_ENVIRONMENTS: readonly Environment[] = [
  Environments.STAGING,
  Environments.PRODUCTION,
];

/**
 * The vendors a deployed environment can send through (S16, #171).
 *
 * Two implementations exist and neither is more "supported" than the other, so which one
 * is used is configuration: `EMAIL_PROVIDER` names it. Matched exactly, like
 * `AUTH_COOKIE_SAME_SITE`, because a typo that fell back to "no vendor" would leave a
 * deployment silently unable to deliver a reset link.
 */
export const EMAIL_VENDORS = ["resend", "cloudflare"] as const;

export type EmailVendorName = (typeof EMAIL_VENDORS)[number];

/**
 * A vendor and what only it needs (#171).
 *
 * The credentials live next to the vendor rather than on `EmailConfig`: a Resend key
 * means nothing to Cloudflare Email Service and vice versa, so the resolved shape cannot
 * describe a half-configured vendor.
 */
export type EmailVendorConfig =
  | { provider: "resend"; apiKey: string }
  | { provider: "cloudflare"; binding: SendEmailBinding };

/**
 * The email sender's configuration (S16).
 *
 * `from` is configuration and not a template literal because every real vendor sends
 * only from an address whose domain is verified on the account, so the value belongs
 * to the deployment. `outboxDir` is a development detail: where the development sender
 * writes the message a developer opens instead of using a mail client. `vendor` is
 * absent when no vendor is configured, which is the previous behaviour a deployed
 * environment kept until now.
 */
export interface EmailConfig {
  from: string;
  outboxDir?: string;
  vendor?: EmailVendorConfig;
}

/** Placeholder sender the development implementation records; no vendor accepts it. */
export const DEFAULT_EMAIL_FROM = "no-reply@myself.local";

/**
 * Refuses a vendor while the sender address is still the development placeholder.
 *
 * `EMAIL_FROM` defaults to a value only the development sender records, and every vendor
 * sends only from a domain verified on the account. A deployment that set
 * `EMAIL_PROVIDER` and forgot `EMAIL_FROM` would therefore boot with a sender that rejects
 * every message for an unverified envelope domain, and the only trace would be a
 * background-task log line on the first sign-up or password reset. That is the same class
 * of silent misconfiguration the credential refusals above prevent, so it is refused in
 * the same place, naming the value and what to set.
 *
 * It fires only for the placeholder: any other address is the deployment's own choice,
 * and only a verified domain there can be checked by the vendor, not by us.
 */
function refusePlaceholderSenderAddress(
  from: string,
  vendor: EmailVendorConfig | undefined,
): void {
  if (!vendor || from !== DEFAULT_EMAIL_FROM) return;

  throw new Error(
    `Missing required configuration: EMAIL_FROM. EMAIL_PROVIDER="${vendor.provider}" is configured, but the sender address is still the development placeholder "${DEFAULT_EMAIL_FROM}", which no vendor accepts, because a message is sent only from a domain verified on the account. Set EMAIL_FROM to an address on that verified domain`,
  );
}

/**
 * Resolves the vendor, refusing a value this app cannot honour (#171).
 *
 * Fail-closed, in the same posture `AUTH_COOKIE_SAME_SITE` already has: an unknown name is
 * refused rather than ignored, and a name without its credentials is refused rather than
 * resolved into a sender that would fail on the first password reset. Both messages name
 * the value and what is missing, and both are startup errors — the factory runs once, at
 * boot, so this is where a configuration mistake belongs.
 *
 * Resolution is environment-independent: the same values mean the same thing locally and
 * in a deployment, and whether a vendor is actually used is the factory's decision
 * (`createEmailSender` keeps the development sender in development and test).
 */
function resolveEmailVendor(
  bindings: Partial<ApiBindings>,
): EmailVendorConfig | undefined {
  const requested = bindings.EMAIL_PROVIDER?.trim();
  if (!requested) return undefined;

  if (!(EMAIL_VENDORS as readonly string[]).includes(requested)) {
    throw new Error(
      `Invalid EMAIL_PROVIDER configuration: "${requested}". Expected one of: ${EMAIL_VENDORS.join(", ")}`,
    );
  }

  if (requested === "resend") {
    const apiKey = bindings.EMAIL_RESEND_API_KEY?.trim();
    if (!apiKey) {
      throw new Error(
        `Missing required configuration: EMAIL_RESEND_API_KEY. EMAIL_PROVIDER="resend" requires it, because Resend authenticates every send with that key`,
      );
    }
    return { provider: "resend", apiKey };
  }

  const binding = bindings.SEND_EMAIL;
  if (!isSendEmailBinding(binding)) {
    throw new Error(
      `Missing required configuration: SEND_EMAIL. EMAIL_PROVIDER="cloudflare" requires the Worker's send_email binding named SEND_EMAIL, which must expose a send function`,
    );
  }
  return { provider: "cloudflare", binding };
}

export function resolveEmailConfig(
  bindings: Partial<ApiBindings> = {},
): EmailConfig {
  // The vendor first, so a vendor named without its credential is still answered with the
  // missing credential rather than with the sender address.
  const vendor = resolveEmailVendor(bindings);
  const from = bindings.EMAIL_FROM?.trim() || DEFAULT_EMAIL_FROM;
  refusePlaceholderSenderAddress(from, vendor);

  return {
    from,
    // Absent means "the sender picks its own default" (the system temp directory),
    // which is the right place for a file that must never be committed.
    outboxDir: bindings.EMAIL_OUTBOX_DIR?.trim() || undefined,
    vendor,
  };
}

export function resolveAuthConfig(
  environment: Environment,
  bindings: Partial<ApiBindings> = {},
): AuthConfig {
  // Required positionally, and re-resolved here so a caller that escapes the type
  // system (plain JS, `as any`) cannot reach the staging/production secret guard
  // with an environment nobody chose.
  const resolvedEnvironment = resolveEnvironment(environment);
  const clientId = bindings.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = bindings.GOOGLE_CLIENT_SECRET?.trim();
  const secret = bindings.AUTH_SECRET?.trim() || undefined;

  // Google stays independent of this check: a deployment without Google still
  // needs the secret, and a Google deployment without it is just as fatal.
  if (!secret && SECRET_REQUIRED_ENVIRONMENTS.includes(resolvedEnvironment)) {
    throw new Error(
      `Missing required configuration: AUTH_SECRET. ENVIRONMENT="${resolvedEnvironment}" requires an explicit secret, because Better Auth otherwise signs sessions with its public default secret`,
    );
  }

  return {
    secret,
    baseUrl: bindings.AUTH_URL?.trim() || DEFAULT_AUTH_BASE_URL,
    google: clientId && clientSecret ? { clientId, clientSecret } : undefined,
    rateLimit: resolveRateLimitConfig(resolvedEnvironment),
    cookies: resolveCookieConfig(resolvedEnvironment, bindings),
  };
}

export function getProcessEnv(): Partial<ApiBindings> {
  if (typeof process === "undefined" || !process.env) {
    return {};
  }
  return {
    ENVIRONMENT: process.env.ENVIRONMENT,
    TURSO_DATABASE_URL: process.env.TURSO_DATABASE_URL,
    TURSO_AUTH_TOKEN: process.env.TURSO_AUTH_TOKEN,
    PORT: process.env.PORT,
    AUTH_SECRET: process.env.AUTH_SECRET,
    AUTH_URL: process.env.AUTH_URL,
    AUTH_COOKIE_SAME_SITE: process.env.AUTH_COOKIE_SAME_SITE,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    CORS_ALLOWED_ORIGINS: process.env.CORS_ALLOWED_ORIGINS,
    ADMIN_USER_PASSWORD: process.env.ADMIN_USER_PASSWORD,
    PRODUCER_USER_PASSWORD: process.env.PRODUCER_USER_PASSWORD,
    EMAIL_FROM: process.env.EMAIL_FROM,
    EMAIL_OUTBOX_DIR: process.env.EMAIL_OUTBOX_DIR,
    EMAIL_PROVIDER: process.env.EMAIL_PROVIDER,
    EMAIL_RESEND_API_KEY: process.env.EMAIL_RESEND_API_KEY,
    // `SEND_EMAIL` is a Worker binding, not an environment variable: it arrives through
    // the environment object `AppConfig.from` is handed, never through `process.env`.
  };
}

/**
 * Password of the single admin identity the seed creates (S20, R1-001).
 *
 * Deliberately not part of `AuthConfig`: it is not an option of the Better Auth
 * instance, it is the value the seed hashes into the admin account. Absent (or blank)
 * means "seed no admin" and the seed warns — there is no fallback credential, because
 * a committed one would hand every deploy that runs the seed a published admin account.
 */
export function resolveAdminUserPassword(
  bindings: Partial<ApiBindings> = {},
): string | undefined {
  return bindings.ADMIN_USER_PASSWORD?.trim() || undefined;
}

/**
 * Password of the single producer identity the seed creates (S3, R1-001).
 *
 * The same shape as {@link resolveAdminUserPassword} on purpose: not part of
 * `AuthConfig`, not read anywhere but the seed, absent (or blank) means "seed no
 * producer" and the seed warns. There is no fallback credential, because a committed one
 * would hand every deploy that runs the seed a published producer account.
 */
export function resolveProducerUserPassword(
  bindings: Partial<ApiBindings> = {},
): string | undefined {
  return bindings.PRODUCER_USER_PASSWORD?.trim() || undefined;
}

export function resolveDatabaseConfig(
  url?: string,
  authToken?: string,
): DatabaseConfig {
  if (!url) {
    throw new Error("Missing required configuration: TURSO_DATABASE_URL");
  }
  return {
    url,
    authToken,
  };
}

export class AppConfig {
  readonly database: DatabaseConfig;
  readonly environment: Environment;
  readonly port: number;
  readonly auth: AuthConfig;
  /** Browser origin allowlist (S15, S22, S26); empty means no browser origin. */
  readonly cors: CorsConfig;
  /** Admin seed credential (S20, R1-001); `undefined` means "seed no admin". */
  readonly adminUserPassword?: string;
  /** Producer seed credential (S3, R1-001); `undefined` means "seed no producer". */
  readonly producerUserPassword?: string;
  /** Email sender configuration (S16). */
  readonly email: EmailConfig;

  constructor(bindings: Partial<ApiBindings> = {}) {
    this.environment = resolveEnvironment(bindings.ENVIRONMENT);
    this.port = resolvePort(bindings.PORT);
    this.auth = resolveAuthConfig(this.environment, bindings);
    this.cors = resolveCorsConfig(
      bindings.CORS_ALLOWED_ORIGINS,
      this.environment,
    );
    this.database = resolveDatabaseConfig(
      bindings.TURSO_DATABASE_URL,
      bindings.TURSO_AUTH_TOKEN,
    );
    this.adminUserPassword = resolveAdminUserPassword(bindings);
    this.producerUserPassword = resolveProducerUserPassword(bindings);
    this.email = resolveEmailConfig(bindings);
  }

  static from(env?: Partial<ApiBindings>): AppConfig {
    const processBindings = getProcessEnv();
    return new AppConfig({
      ...processBindings,
      ...env,
    });
  }
}
