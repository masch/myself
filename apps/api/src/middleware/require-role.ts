import { createMiddleware } from "hono/factory";
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../types";
import type { Auth } from "../auth";
import { AppError, ForbiddenError, UnauthorizedError } from "../errors";
import { can, type Capability } from "@myself/shared";

/**
 * The role a session carries, as read from the session user (S5).
 *
 * `role` is nullable in the auth schema and is a comma-separated convention rather
 * than a single value, so it is carried here unparsed and decided by `can`, which reads
 * the capability table against every role the value holds.
 */
export interface SessionRole {
  role: string | null;
}

/**
 * Resolves the session behind a request's headers.
 *
 * `null` means "no session", which is a 401; a resolved session with no usable role
 * is a 403. Keeping that difference here is what lets the middleware distinguish the
 * two codes without re-reading the request.
 */
export type SessionRoleResolver = (
  headers: Headers,
) => Promise<SessionRole | null>;

/**
 * The production resolver: Better Auth's own session lookup (S5).
 *
 * The role is read from the session, never from the request body, query or a header.
 * Better Auth resolves the session from the `Authorization: Bearer` header (native)
 * or the session cookie (web), so both transports are covered by one lookup.
 */
export function createSessionRoleResolver(auth: Auth): SessionRoleResolver {
  return async (headers) => {
    const session = await auth.api.getSession({ headers });
    if (!session) {
      return null;
    }
    return { role: session.user.role ?? null };
  };
}

/**
 * The role convention lives in `@myself/shared` because the app reads the same column:
 * one parser, one behaviour, two callers. Re-exported here so this module keeps owning
 * the middleware's vocabulary for the routes that import them from it.
 */
export { hasRole, parseRoles } from "@myself/shared";

/**
 * Answers one question: which role, if any, does this request's session carry?
 *
 * A rejected lookup is a dependency failure, not "no session" (R3-001). Letting the
 * rejection escape would make the answer depend on what the resolver rejected with:
 * Hono hands an `Error` to `handleApiError`, which renders the 500 envelope, but any
 * other value is re-thrown as-is and never reaches the error handler at all — an
 * uncontrolled failure with no envelope, which is exactly what a malformed bearer token
 * or a database outage must not produce. Wrapping it in an `Error` (keeping the original
 * as `cause`, so the log still shows it) guarantees the controlled 500. An `AppError`
 * thrown by a resolver is already a decided response and is re-thrown unchanged.
 */
async function resolveSessionRole(
  resolveRole: SessionRoleResolver,
  headers: Headers,
): Promise<SessionRole | null> {
  try {
    return await resolveRole(headers);
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw new Error("Session lookup failed", { cause: error });
  }
}

/**
 * Gate for the curated-content writes (S5, S6).
 *
 * The file keeps its name because it also owns the session-role vocabulary
 * (`SessionRole`, `SessionRoleResolver`, `resolveSessionRole`) that the gate is built on.
 * 401 when there is no session and 403 when the session does not hold `capability`.
 * Both are thrown as the project's `AppError` subclasses so `handleApiError` renders
 * the usual `{ error, code }` envelope every `/v1` route uses. A resolver rejection is
 * a 500 in that same envelope (see `resolveSessionRole`).
 *
 * The gate names a capability, never a role: which roles hold it is decided by the table
 * in `@myself/shared`, so a route cannot drift from the app's idea of who may write.
 * `capability` is a closed union, so a misspelled gate is a compile error instead of a
 * route that answers 403 to everybody and looks like a permissions bug. Whatever the
 * *session* carries stays a plain `string` — the column may hold anything, and that is
 * what `can` must judge.
 */
export function requireCapability(
  capability: Capability,
  resolveRole: SessionRoleResolver,
): MiddlewareHandler<AppEnv> {
  return createMiddleware<AppEnv>(async (c, next) => {
    const session = await resolveSessionRole(resolveRole, c.req.raw.headers);

    if (!session) {
      throw new UnauthorizedError("Authentication required");
    }

    if (!can(session.role, capability)) {
      throw new ForbiddenError(`The "${capability}" capability is required`);
    }

    await next();
  });
}
