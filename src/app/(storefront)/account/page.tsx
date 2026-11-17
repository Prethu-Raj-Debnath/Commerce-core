import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { auth } from "@/lib/auth";
import { getSession } from "@/lib/auth/server";

export const metadata: Metadata = {
  title: "Your account",
  robots: { index: false, follow: false },
};

// Reads the session and linked accounts per visitor; never cache or share
// this output.
export const dynamic = "force-dynamic";

// The sign-in page validates this with `safeRedirectTarget` (src/lib/utils.ts),
// the same callbackUrl convention the proxy uses when it redirects /admin.
const SIGN_IN_HREF = `/sign-in?${new URLSearchParams({
  callbackUrl: "/account",
}).toString()}`;

/**
 * Customer account page (DEC-050). Shows the signed-in user's name and
 * email (read-only), a link to their orders, and sign-out. Credential
 * accounts (providerId "credential" from
 * `auth.api.listUserAccounts({ headers })`) also get a password change form;
 * Google-only accounts get a note that
 * their password is managed by Google instead. The user id and role are
 * never rendered.
 */
export default async function AccountPage() {
  const session = await getSession();
  if (!session) {
    redirect(SIGN_IN_HREF);
  }

  const accounts = await auth.api.listUserAccounts({
    headers: await headers(),
  });
  const hasPassword = accounts.some(
    (account) => account.providerId === "credential",
  );

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-10 sm:px-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Your account</h1>
        <p className="text-sm text-muted-foreground">
          Manage your profile, orders and sign-in settings.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-muted-foreground">Name</dt>
              <dd className="font-medium break-words">{session.user.name}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Email</dt>
              <dd className="font-medium break-words">{session.user.email}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Orders</CardTitle>
          <CardDescription>
            Track your purchases and see past orders.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            href="/orders"
            className={buttonVariants({ variant: "outline" })}
          >
            View your orders
          </Link>
        </CardContent>
      </Card>

      {hasPassword ? (
        <ChangePasswordForm />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Password</CardTitle>
            <CardDescription>
              You signed in with Google, so your password is managed by Google.
              There is no password to change on this site.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Sign out</CardTitle>
          <CardDescription>
            Sign out of Commerce-Core on this device.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SignOutButton variant="outline" />
        </CardContent>
      </Card>
    </div>
  );
}
