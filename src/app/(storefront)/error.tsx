"use client";

import Link from "next/link";
import { TriangleAlert } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { StatusPage } from "@/components/ui/status-page";

/**
 * Storefront error boundary. Shows a retry affordance; the underlying failure
 * is still logged by Next.js and surfaces as a real error (nothing is
 * swallowed — this only replaces the raw error overlay with usable UI).
 */
export default function StorefrontError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <StatusPage
      icon={TriangleAlert}
      title="Something went wrong"
      description="An unexpected error occurred while loading this page. Please try again."
      note={error.digest ? `Reference: ${error.digest}` : undefined}
    >
      <Button onClick={() => reset()}>Try again</Button>
      <Link href="/" className={buttonVariants({ variant: "outline" })}>
        Back to home
      </Link>
    </StatusPage>
  );
}
