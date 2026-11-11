import { User } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";

import { SignOutButton } from "@/components/auth/sign-out-button";
import { buttonVariants } from "@/components/ui/button";
import { getSession } from "@/lib/auth/server";
import { cn } from "@/lib/utils";

// Matches the Cart icon link in SiteHeader.
const ICON_LINK_CLASS =
  "inline-flex size-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const TEXT_LINK_CLASS =
  "text-sm font-medium text-muted-foreground transition-colors hover:text-foreground";

/**
 * Account links for the storefront header. Reads the session on every
 * render so signed-in and signed-out visitors always see the right links.
 *
 * Mobile shows a single User icon (to /sign-in when signed out, /account when
 * signed in). From md up, signed-out visitors get "Sign in" and "Sign up", and
 * signed-in visitors get Orders, Admin (admins only), and Sign out alongside
 * the icon. Never renders the user's name, email, or id.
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
        <Link
          href="/sign-in"
          aria-label="Sign in"
          className={cn(ICON_LINK_CLASS, "md:hidden")}
        >
          <User aria-hidden="true" className="size-5" />
        </Link>
        <Link
          href="/sign-in"
          className={cn(
            buttonVariants({ variant: "ghost" }),
            "hidden md:inline-flex",
          )}
        >
          Sign in
        </Link>
        <Link
          href="/sign-up"
          className={cn(buttonVariants(), "hidden md:inline-flex")}
        >
          Sign up
        </Link>
      </>
    );
  }

  const isAdmin = session.user.role === "admin";

  return (
    <>
      <Link href="/account" aria-label="Account" className={ICON_LINK_CLASS}>
        <User aria-hidden="true" className="size-5" />
      </Link>
      <Link
        href="/orders"
        className={cn(TEXT_LINK_CLASS, "hidden md:inline")}
      >
        Orders
      </Link>
      {isAdmin ? (
        <Link
          href="/admin"
          className={cn(TEXT_LINK_CLASS, "hidden md:inline")}
        >
          Admin
        </Link>
      ) : null}
      <div className="hidden md:block">
        <SignOutButton />
      </div>
    </>
  );
}
