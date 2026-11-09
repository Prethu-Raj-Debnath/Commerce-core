import Link from "next/link";
import { unstable_rethrow } from "next/navigation";

import { SignOutButton } from "@/components/auth/sign-out-button";
import { getSession } from "@/lib/auth/server";

// Same styling as the Cart link in SiteHeader.
const ACCOUNT_LINK_CLASS =
  "text-sm text-muted-foreground transition-colors hover:text-foreground";

/**
 * Account links for the storefront header. Reads the session on every
 * render so signed-in and signed-out visitors always see the right links.
 *
 * Signed out shows "Sign in" and "Sign up". Signed in shows Account, Orders,
 * and Sign out; only admins additionally see an Admin link. Never renders the
 * user's name, email, or id.
 *
 * The header's auth links stay plain (no callbackUrl) because a Server
 * Component has no supported, cheap way to read the current path; the proxy
 * remains the only place that appends callbackUrl (for /admin redirects).
 *
 * If the session cannot be read at all (for example outside a Next request
 * scope) it is treated as signed out, so the header never fails a page render
 * because of the session. Next.js uses thrown errors to signal dynamic
 * rendering (and redirects/not-found), so those are rethrown before that
 * fallback is allowed to swallow them.
 */
export async function AccountNav() {
  let session;
  try {
    session = await getSession();
  } catch (error) {
    unstable_rethrow(error);
    session = null;
  }

  if (!session) {
    return (
      <>
        <Link href="/sign-in" className={ACCOUNT_LINK_CLASS}>
          Sign in
        </Link>
        <Link href="/sign-up" className={ACCOUNT_LINK_CLASS}>
          Sign up
        </Link>
      </>
    );
  }

  const isAdmin = session.user.role === "admin";

  return (
    <>
      <Link href="/account" className={ACCOUNT_LINK_CLASS}>
        Account
      </Link>
      <Link href="/orders" className={ACCOUNT_LINK_CLASS}>
        Orders
      </Link>
      {isAdmin ? (
        <Link href="/admin" className={ACCOUNT_LINK_CLASS}>
          Admin
        </Link>
      ) : null}
      <SignOutButton />
    </>
  );
}
