import type { Metadata } from "next";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { HomepageForm } from "@/components/admin/homepage-form";
import { authorizeAdminPage } from "@/lib/auth/server";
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
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Homepage Content
        </h1>
        <p className="text-sm text-muted-foreground">
          Configure the hero banner and featured collections displayed on the storefront.
        </p>
      </header>

      <HomepageForm
        initialData={homepageContent}
        availableCollections={allCollections}
      />
    </div>
  );
}
