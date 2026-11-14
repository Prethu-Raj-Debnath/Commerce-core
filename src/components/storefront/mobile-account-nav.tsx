import Link from "next/link";
import { unstable_rethrow } from "next/navigation";

import { buttonVariants } from "@/components/ui/button";
import { getSession } from "@/lib/auth/server";
import { cn } from "@/lib/utils";

/**
 * Signed-out account actions for the mobile drawer. Signed-in visitors get
 * their account links from the header menu instead, so the drawer holds only
 * the Shop links for them.
 *
 * If the session cannot be read at all (for example outside a Next request
 * scope) it is treated as signed out, so the header never fails a page render
 * because of the session.
 */
export async function MobileAccountNav() {
  let session;
  try {
    session = await getSession();
  } catch (error) {
    unstable_rethrow(error);
    session = null;
  }

  if (session) {
    return null;
  }

  return (
    <>
      <Link
        href="/sign-in"
        className={cn(buttonVariants({ variant: "outline" }), "w-full")}
      >
        Sign in
      </Link>
      <Link href="/sign-up" className={cn(buttonVariants(), "w-full")}>
        Sign up
      </Link>
    </>
  );
}
