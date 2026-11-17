"use client";

import Link from "next/link";
import { TriangleAlert } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { StatusPage } from "@/components/ui/status-page";

/**
 * Admin error boundary. Scoped to admin routes; the storefront and auth
 * sections keep their own boundaries.
 */
export default function AdminError({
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
      description="This admin page failed to load. Try again, or go back to the dashboard."
      note={error.digest ? `Reference: ${error.digest}` : undefined}
    >
      <Button onClick={() => reset()}>Try again</Button>
      <Link href="/admin" className={buttonVariants({ variant: "outline" })}>
        Back to dashboard
      </Link>
    </StatusPage>
  );
}
