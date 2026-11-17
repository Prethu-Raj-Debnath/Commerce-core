import type { Metadata } from "next";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { CollectionForm } from "@/components/admin/collection-form";
import { PageHeader } from "@/components/admin/page-header";
import { authorizeAdminPage } from "@/lib/auth/server";

export const metadata: Metadata = {
  title: "New Collection | Commerce-Core Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function NewAdminCollectionPage() {
  const auth = await authorizeAdminPage("/admin/collections/new");
  if (!auth.authorized) return <AdminForbidden />;

  return (
    <div className="space-y-8">
      <PageHeader
        title="New Collection"
        description="Create a collection, then curate products from its detail page."
        backHref="/admin/collections"
        backLabel="Back to collections"
      />
      <CollectionForm />
    </div>
  );
}
