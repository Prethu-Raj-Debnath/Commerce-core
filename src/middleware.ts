import { NextRequest, NextResponse } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

/**
 * Middleware — Phase A scope only.
 *
 * Current responsibility: protect /admin/* routes.
 * Everything else is public — storefront, API, auth routes pass through
 * untouched. Guest access is a PRD requirement (guest browsing, guest
 * checkout); middleware must never block it.
 *
 * Role enforcement (customer vs admin) happens inside the admin route
 * handlers themselves — middleware only checks that a session exists.
 * A logged-in customer hitting /admin gets a 401 from the handler, not
 * a redirect loop from here.
 *
 * What this does NOT do yet (added in later phases as routes exist):
 * - Protect /account/* (Phase C — customer-only pages)
 * - Enforce inventory or checkout rules (Phase C)
 * - Rate limiting (post-Core, when Redis is introduced per DEC-013)
 */

const ADMIN_PREFIX = "/admin";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Admin route protection
  if (pathname.startsWith(ADMIN_PREFIX)) {
    const sessionCookie = getSessionCookie(request);

    if (!sessionCookie) {
      // No session — redirect to sign-in, preserving the intended destination
      const signInUrl = new URL("/sign-in", request.url);
      signInUrl.searchParams.set("callbackUrl", pathname);
      return NextResponse.redirect(signInUrl);
    }

    // Session exists — let the request through.
    // The admin route handler is responsible for verifying the role is
    // actually "admin" (not just any authenticated user) via auth.api.getSession().
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match /admin/* only. Explicitly exclude:
     * - /api/auth/* — Better Auth's own route handler must never be intercepted
     * - /_next/* — Next.js internals
     * - /favicon.ico, static assets
     *
     * Extend this matcher in Phase C when /account/* routes exist.
     */
    "/admin/:path*",
  ],
};