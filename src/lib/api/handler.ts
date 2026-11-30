import { ZodError } from "zod";

import { siteConfig } from "@/lib/config/site";
import { ApiError, ForbiddenError, TooManyRequestsError } from "./errors";
import { errorResponse } from "./responses";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Defense-in-depth CSRF check (SEC-007): browsers attach an `Origin` header on
 * cross-site state-changing requests. When `Origin` is present on a non-webhook
 * mutation, require it to match either the request's own origin or the
 * configured `siteConfig.url` origin. Headerless server/CLI/test requests pass
 * through untouched while `SameSite=Lax` cookies remain the primary browser gate.
 */
function assertSameOriginIfPresent(request: Request): void {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) {
    return;
  }

  const originHeader = request.headers.get("origin");
  if (originHeader === null) {
    return;
  }

  let requestUrl: URL;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return;
  }

  if (requestUrl.pathname.startsWith("/api/webhooks/")) {
    return;
  }

  const allowedOrigins = new Set<string>([requestUrl.origin]);
  try {
    allowedOrigins.add(new URL(siteConfig.url).origin);
  } catch {
    // Ignore malformed siteConfig.url fallback in isolated tests.
  }

  if (!allowedOrigins.has(originHeader)) {
    throw new ForbiddenError("Cross-origin request rejected.");
  }
}

/**
 * Wraps every Route Handler so domain errors map to HTTP in exactly one
 * place. Handlers call services and auth guards, which throw typed errors;
 * they never build error responses themselves. See
 * `docs/architecture/backend.md`.
 */
export function handle<Ctx = unknown>(
  handler: (request: Request, context: Ctx) => Promise<Response> | Response,
): (request: Request, context: Ctx) => Promise<Response> {
  return async (request, context) => {
    try {
      assertSameOriginIfPresent(request);
      return await handler(request, context);
    } catch (error) {
      if (error instanceof TooManyRequestsError) {
        return errorResponse(
          error.status,
          error.code,
          error.message,
          error.details,
          {
            "Retry-After": String(error.retryAfterSeconds),
            "Cache-Control": "no-store",
          },
        );
      }

      if (error instanceof ApiError) {
        return errorResponse(
          error.status,
          error.code,
          error.message,
          error.details,
        );
      }

      if (error instanceof ZodError) {
        return errorResponse(400, "BAD_REQUEST", "Validation failed.", error.issues);
      }

      console.error("Unhandled route error:", error);
      return errorResponse(500, "INTERNAL", "Something went wrong.");
    }
  };
}
