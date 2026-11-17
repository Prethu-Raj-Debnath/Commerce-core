import { User } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";

import { AccountMenu } from "./account-menu";
import { buttonVariants } from "@/components/ui/button";
import { getSession } from "@/lib/auth/server";
import { cn } from "@/lib/utils";

// Matches the Cart icon link in SiteHeader.
const ICON_LINK_CLASS =
  "inline-flex size-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * Account controls for the storefront header. Reads the session on every
 * render so signed-in and signed-out visitors always see the right controls.
 *
 * Signed in: a single account menu (icon trigger with the account links and
 * sign out inside the popup). Signed out: a single User icon to /sign-in on
 * mobile, and "Sign in" plus "Sign up" from md up. Never renders the user's
 * name, email, or id in the initial markup.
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

  return (
    <AccountMenu
      name={session.user.name || null}
      email={session.user.email}
      isAdmin={session.user.role === "admin"}
    />
  );
}
