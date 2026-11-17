import type { Metadata } from "next";
import Link from "next/link";
import { SearchX } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { StatusPage } from "@/components/ui/status-page";
import { siteConfig } from "@/lib/config/site";

export const metadata: Metadata = {
  title: "Page not found",
};

export default function RootNotFound() {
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
          icon={SearchX}
          title="Page not found"
          description="The page you are looking for does not exist or may have moved."
        >
          <Link href="/" className={buttonVariants()}>
            Back to home
          </Link>
          <Link
            href="/products"
            className={buttonVariants({ variant: "outline" })}
          >
            Shop all
          </Link>
        </StatusPage>
      </main>
    </>
  );
}
