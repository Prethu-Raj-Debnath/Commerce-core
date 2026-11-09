import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getSession } from "@/lib/auth/server";
import { auth } from "@/lib/auth";

import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { SignOutButton } from "@/components/auth/sign-out-button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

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
    <div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight">Your account</h1>

      <Card>
        <CardHeader>
          <CardTitle>Your account</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">Name</p>
            <p className="text-sm">{session.user.name}</p>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">Email</p>
            <p className="text-sm">{session.user.email}</p>
          </div>
        </CardContent>
      </Card>

      <p className="text-sm text-muted-foreground">
        <Link href="/orders" className="underline hover:text-foreground">
          View your orders
        </Link>
      </p>

      <SignOutButton />

      {hasPassword ? (
        <ChangePasswordForm />
      ) : (
        <div className="rounded-lg bg-muted p-4 text-sm text-muted-foreground">
          You signed in with Google, so your password is managed by Google.
          There is no password to change on this site.
        </div>
      )}
    </div>
  );
}
