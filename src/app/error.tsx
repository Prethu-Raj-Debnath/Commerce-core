"use client";

import Link from "next/link";
import { TriangleAlert } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { StatusPage } from "@/components/ui/status-page";
import { siteConfig } from "@/lib/config/site";

/**
 * Root error boundary. Catches failures thrown by the route-group layouts
 * (storefront chrome, admin authorization) that the group-level boundaries
 * sit below. Renders inside the root layout, so it has no site chrome of its
 * own — just the minimal top bar.
 */
export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <>
      <header className="border-b">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center px-4 sm:px-6">
          <Link href="/" className="font-semibold">
            {siteConfig.name}
          </Link>
        </div>
      </header>
      <main id="main-content" className="flex-1">
        <StatusPage
          icon={TriangleAlert}
          title="Something went wrong"
          description="An unexpected error occurred. Please try again."
          note={error.digest ? `Reference: ${error.digest}` : undefined}
        >
          <Button onClick={() => reset()}>Try again</Button>
          <Link href="/" className={buttonVariants({ variant: "outline" })}>
            Back to home
          </Link>
        </StatusPage>
      </main>
    </>
  );
}
