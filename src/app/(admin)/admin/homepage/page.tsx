import type { Metadata } from "next";
import Link from "next/link";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { HomepageForm } from "@/components/admin/homepage-form";
import { PageHeader } from "@/components/admin/page-header";
import { buttonVariants } from "@/components/ui/button";
import { authorizeAdminPage } from "@/lib/auth/server";
import { cn } from "@/lib/utils";
import * as collectionService from "@/modules/catalog/services/collection-service";
import * as homepageService from "@/modules/content/services/homepage-service";

export const metadata: Metadata = {
  title: "Homepage Content | Commerce-Core Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AdminHomepagePage() {
  const auth = await authorizeAdminPage("/admin/homepage");
  if (!auth.authorized) {
    return <AdminForbidden />;
  }

  const [homepageContent, allCollections] = await Promise.all([
    homepageService.getHomepageContentAdmin(),
    collectionService.listCollectionsAdmin(),
  ]);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Homepage Content"
        description="Configure the hero banner and featured collections displayed on the storefront."
        actions={
          <Link
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className={cn(buttonVariants({ variant: "outline" }))}
          >
            View homepage
          </Link>
        }
      />

      <HomepageForm
        initialData={homepageContent}
        availableCollections={allCollections}
      />
    </div>
  );
}
