export type Environment = "development" | "staging" | "production" | "test";

export interface MobileConfigProps {
  apiUrl: string;
  environment: Environment;
  version: string;
  apiTimeoutMs: number;
  meditationGongVolume: number;
}

const DEFAULT_API_URL = "http://localhost:8787";
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_GONG_VOLUME = 0.9;
const VALID_ENVIRONMENTS: readonly Environment[] = [
  "development",
  "staging",
  "production",
  "test",
];

export class MobileConfig {
  readonly apiUrl: string;
  readonly environment: Environment;
  readonly version: string;
  readonly apiTimeoutMs: number;
  readonly meditationGongVolume: number;

  constructor(props: Partial<MobileConfigProps> = {}) {
    const rawApiUrl = props.apiUrl?.trim();
    this.apiUrl =
      rawApiUrl && rawApiUrl.length > 0
        ? rawApiUrl.replace(/\/+$/, "")
        : DEFAULT_API_URL;
    this.environment =
      props.environment && VALID_ENVIRONMENTS.includes(props.environment)
        ? props.environment
        : "development";
    this.version = props.version?.trim() || "1.0.0";
    this.apiTimeoutMs = props.apiTimeoutMs ?? DEFAULT_TIMEOUT_MS;

    const parsedVolume = props.meditationGongVolume;
    if (typeof parsedVolume === "number" && Number.isFinite(parsedVolume)) {
      this.meditationGongVolume = Math.max(0, Math.min(1, parsedVolume));
    } else {
      this.meditationGongVolume = DEFAULT_GONG_VOLUME;
    }
  }

  static fromEnv(
    env: Record<string, string | undefined> = typeof process !== "undefined" &&
    process.env
      ? process.env
      : {},
  ): MobileConfig {
    const rawEnv = (env.APP_ENV || env.NODE_ENV || "development").toLowerCase();
    const environment: Environment = VALID_ENVIRONMENTS.includes(
      rawEnv as Environment,
    )
      ? (rawEnv as Environment)
      : "development";

    const rawVolume = env.EXPO_PUBLIC_MEDITATION_GONG_VOLUME?.trim();
    const parsed = rawVolume ? Number(rawVolume) : NaN;
    const envVolume = Number.isFinite(parsed) ? parsed : undefined;

    return new MobileConfig({
      apiUrl: env.EXPO_PUBLIC_API_URL,
      environment,
      version: env.APP_VERSION_NAME,
      meditationGongVolume: envVolume ?? DEFAULT_GONG_VOLUME,
    });
  }
}

/**
 * Alias for MobileConfig to align with AppConfig convention.
 */
export const AppConfig = MobileConfig;

/**
 * Singleton configuration instance initialized from current runtime environment.
 */
/**
 * The values Expo replaces at build time.
 *
 * `EXPO_PUBLIC_*` variables are substituted in the bundle only where the source names them
 * **literally** (`process.env.EXPO_PUBLIC_API_URL`). Read through a parameter — which is
 * what `fromEnv(env = process.env)` does — nothing is substituted: the browser gets the
 * default, every deployed build silently talks to `http://localhost:8787`, and the sign-in
 * fails with a cross-origin error that names a server the person never chose. That is
 * exactly what reached staging.
 *
 * So the literals live here, once, and `fromEnv` keeps its parameter for tests.
 * `APP_ENV` and `APP_VERSION_NAME` are not `EXPO_PUBLIC_*`, and Expo does not substitute
 * them either: a web build reports the development environment unless they are exposed
 * through `extra` or renamed.
 */
export const appConfig = MobileConfig.fromEnv({
  EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL,
  EXPO_PUBLIC_MEDITATION_GONG_VOLUME:
    process.env.EXPO_PUBLIC_MEDITATION_GONG_VOLUME,
  APP_ENV: process.env.APP_ENV,
  APP_VERSION_NAME: process.env.APP_VERSION_NAME,
});
