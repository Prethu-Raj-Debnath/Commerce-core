import type { Metadata } from "next";
import Link from "next/link";
import { SearchX } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { StatusPage } from "@/components/ui/status-page";

export const metadata: Metadata = {
  title: "Page not found",
};

export default function StorefrontNotFound() {
  return (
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
  );
}
