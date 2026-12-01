import {
  ApiClientError,
  ApiHttpError,
  ApiNetworkError,
  ApiTimeoutError,
} from "./errors";
import { REQUEST_CREDENTIALS } from "./request-credentials";

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE" | "PATCH";
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
}

export interface HttpClientConfig {
  baseUrl: string;
  timeoutMs?: number;
  defaultHeaders?: Record<string, string>;
  getAuthToken?: () => Promise<string | null> | string | null;
  /**
   * The fetch credential mode, defaulting to this platform's (S8, S22).
   *
   * Native presents its session as the bearer header and sends no cookie; web presents the
   * `HttpOnly` session cookie and must ask for it, or a write after a page reload goes out
   * with no credential at all. The platform module is what decides, so no caller has to
   * know which client class it is running as.
   */
  credentials?: RequestCredentials;
}

const DEFAULT_TIMEOUT_MS = 10_000;

export class HttpClient {
  readonly baseUrl: string;
  readonly defaultTimeoutMs: number;
  readonly defaultHeaders: Record<string, string>;
  readonly credentials: RequestCredentials | undefined;
  private readonly getAuthToken?: () => Promise<string | null> | string | null;

  constructor(config: HttpClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.defaultTimeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.defaultHeaders = {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...config.defaultHeaders,
    };
    this.getAuthToken = config.getAuthToken;
    this.credentials = config.credentials ?? REQUEST_CREDENTIALS;
  }

  request(path: string, options?: RequestOptions): Promise<void>;
  request<T>(path: string, options?: RequestOptions): Promise<T>;
  async request<T>(
    path: string,
    options: RequestOptions = {},
  ): Promise<T | void> {
    const url = `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    const method = options.method ?? "GET";
    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;

    let serializedBody: string | undefined;
    if (options.body !== undefined) {
      try {
        serializedBody = JSON.stringify(options.body);
      } catch (err: unknown) {
        throw new ApiClientError(
          `Failed to serialize request body: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    const headers: Record<string, string> = {
      ...this.defaultHeaders,
      ...options.headers,
    };

    if (this.getAuthToken) {
      try {
        const token = await this.getAuthToken();
        if (token) {
          headers["Authorization"] = `Bearer ${token}`;
        }
      } catch (err) {
        throw new ApiClientError(
          `Failed to acquire authorization token: ${String(err)}`,
        );
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, timeoutMs);

    try {
      let res: Response;
      try {
        res = await fetch(url, {
          method,
          headers,
          body: serializedBody,
          signal: controller.signal,
          // Always stated, never left to the transport's default: native resolves it to
          // `"omit"` (no cookie is wanted, and SDK 57's fetch inherits a runtime default
          // otherwise) and web to `"include"` (the browser's session is the cookie). The
          // key is omitted only for a caller that passed no mode at all.
          ...(this.credentials ? { credentials: this.credentials } : {}),
        });
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") {
          throw new ApiTimeoutError(timeoutMs);
        }
        throw new ApiNetworkError(
          `Network request to ${url} failed: ${err instanceof Error ? err.message : String(err)}`,
          err,
        );
      }

      if (!res.ok) {
        let errorData: unknown;
        try {
          errorData = await res.json();
        } catch (err: unknown) {
          if (err instanceof Error && err.name === "AbortError") {
            throw new ApiTimeoutError(timeoutMs);
          }
          // Response wasn't json, ignore parsing error
        }
        throw new ApiHttpError(res.status, res.statusText, errorData);
      }

      // Handle 204 No Content
      if (res.status === 204) {
        return;
      }

      try {
        return (await res.json()) as T;
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") {
          throw new ApiTimeoutError(timeoutMs);
        }
        throw new ApiClientError(
          `Failed to parse response JSON from ${url}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    } finally {
      clearTimeout(timer);
    }
  }

  get<T>(
    path: string,
    options?: Omit<RequestOptions, "method" | "body">,
  ): Promise<T> {
    return this.request<T>(path, { ...options, method: "GET" });
  }

  post<T = void>(
    path: string,
    body?: unknown,
    options?: Omit<RequestOptions, "method" | "body">,
  ): Promise<T> {
    return this.request<T>(path, { ...options, method: "POST", body });
  }

  put<T = void>(
    path: string,
    body?: unknown,
    options?: Omit<RequestOptions, "method" | "body">,
  ): Promise<T> {
    return this.request<T>(path, { ...options, method: "PUT", body });
  }

  delete<T = void>(
    path: string,
    options?: Omit<RequestOptions, "method" | "body">,
  ): Promise<T> {
    return this.request<T>(path, { ...options, method: "DELETE" });
  }
}
