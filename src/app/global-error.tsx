"use client";

import "./globals.css";

import { TriangleAlert } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { StatusPage } from "@/components/ui/status-page";
import { siteConfig } from "@/lib/config/site";

/**
 * Last-resort boundary: replaces the root layout, so it must render its own
 * <html> and <body> and import the global stylesheet itself.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en" data-theme={siteConfig.theme}>
      <body className="min-h-svh bg-background text-foreground antialiased">
        <StatusPage
          icon={TriangleAlert}
          title="Something went wrong"
          description="The site hit an unexpected error. Please try again."
        >
          <Button onClick={() => reset()}>Try again</Button>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" className={buttonVariants({ variant: "outline" })}>
            Back to home
          </a>
        </StatusPage>
        {error.digest && (
          <p className="mt-6 text-center text-xs text-muted-foreground">
            Reference: {error.digest}
          </p>
        )}
      </body>
    </html>
  );
}
