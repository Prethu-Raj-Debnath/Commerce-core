import { ZodError } from "zod";

import { ApiError } from "./errors";
import { errorResponse } from "./responses";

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
      return await handler(request, context);
    } catch (error) {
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
