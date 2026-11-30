import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { ForbiddenError, UnauthorizedError } from "@/lib/api/errors";
import { auth } from "@/lib/auth";

export type Role = "customer" | "admin";

export type Session = NonNullable<
  Awaited<ReturnType<typeof auth.api.getSession>>
>;

export type AdminPageAuthResult =
  | { authorized: true; session: Session }
  | { authorized: false; session: Session };

/**
 * Server-side session access. Route Handlers and Server Components use these
 * helpers rather than touching `auth.api` directly, so the guard behaviour
 * (401 vs 403) stays consistent across the app.
 *
 * Wrapped in React `cache()` (PERF-001) so multiple Server Components within a
 * single request (e.g. SiteHeader, AccountNav, Cart count, and Page) share one
 * session lookup; outside a React Server render (Route Handlers / tests), each
 * call runs fresh.
 */
export const getSession = cache(async (): Promise<Session | null> => {
  return auth.api.getSession({ headers: await headers() });
});

export async function getCurrentUser(): Promise<Session["user"] | null> {
  const session = await getSession();
  return session?.user ?? null;
}

export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) {
    throw new UnauthorizedError();
  }
  return session;
}

export async function requireRole(role: Role): Promise<Session> {
  const session = await requireSession();
  if (session.user.role !== role) {
    throw new ForbiddenError();
  }
  return session;
}

export async function requireAdmin(): Promise<Session> {
  return requireRole("admin");
}

/**
 * Server-side authorization check for Admin Server Components (DEC-040).
 *
 * App Router renders layouts and child pages concurrently. To prevent child
 * pages from executing admin queries when an unauthorized user visits an admin
 * route, both the layout and every admin page independently call this helper.
 *
 * - Unauthenticated: redirects to /sign-in?callbackUrl=<callbackPath>
 * - Authenticated non-admin: returns { authorized: false, session } so callers
 *   can immediately render <AdminForbidden /> without querying admin services
 * - Authenticated admin: returns { authorized: true, session }
 */
export async function authorizeAdminPage(
  callbackPath: string = "/admin",
): Promise<AdminPageAuthResult> {
  const session = await getSession();
  if (!session) {
    redirect(`/sign-in?callbackUrl=${encodeURIComponent(callbackPath)}`);
  }

  if (session.user.role !== "admin") {
    return { authorized: false, session };
  }

  return { authorized: true, session };
}
