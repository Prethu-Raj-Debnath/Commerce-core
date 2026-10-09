import { headers } from "next/headers";

import { ForbiddenError, UnauthorizedError } from "@/lib/api/errors";
import { auth } from "@/lib/auth";

export type Role = "customer" | "admin";

export type Session = NonNullable<
  Awaited<ReturnType<typeof auth.api.getSession>>
>;

/**
 * Server-side session access. Route Handlers and Server Components use these
 * helpers rather than touching `auth.api` directly, so the guard behaviour
 * (401 vs 403) stays consistent across the app.
 */
export async function getSession(): Promise<Session | null> {
  return auth.api.getSession({ headers: await headers() });
}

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
