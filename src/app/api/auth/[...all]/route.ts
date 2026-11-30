import { toNextJsHandler } from "better-auth/next-js";

import { errorResponse } from "@/lib/api/responses";
import { auth } from "@/lib/auth/index";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const authHandler = toNextJsHandler(auth);

export const GET = authHandler.GET;

export async function POST(request: Request): Promise<Response> {
  const limit = await checkRateLimit("authWrite", getClientIp(request));
  if (!limit.allowed) {
    return errorResponse(
      429,
      "RATE_LIMITED",
      "Too many authentication attempts. Please try again shortly.",
      undefined,
      {
        "Retry-After": String(limit.retryAfterSeconds),
        "Cache-Control": "no-store",
      },
    );
  }
  return authHandler.POST(request);
}
