import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { CollectionForm } from "@/components/admin/collection-form";
import { PageHeader } from "@/components/admin/page-header";
import { StatusBadge } from "@/components/admin/status-badge";
import { NotFoundError } from "@/lib/api/errors";
import { authorizeAdminPage } from "@/lib/auth/server";
import * as collectionService from "@/modules/catalog/services/collection-service";

export const metadata: Metadata = {
  title: "Edit Collection | Commerce-Core Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type CollectionDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function AdminCollectionDetailPage({
  params,
}: CollectionDetailPageProps) {
  const { id } = await params;
  const auth = await authorizeAdminPage(`/admin/collections/${id}`);
  if (!auth.authorized) return <AdminForbidden />;
  if (!UUID_PATTERN.test(id)) notFound();

  let collection: collectionService.CollectionAdminDetail;
  try {
    collection = await collectionService.getCollectionAdmin(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  return (
    <div className="space-y-8">
      <PageHeader
        title={`Edit Collection: ${collection.name}`}
        description="Manage collection metadata and curated products."
        backHref="/admin/collections"
        backLabel="Back to collections"
        actions={
          <StatusBadge tone={collection.isPublished ? "success" : "neutral"}>
            {collection.isPublished ? "Published" : "Draft"}
          </StatusBadge>
        }
      />
      <CollectionForm
        initialCollection={{
          id: collection.id,
          name: collection.name,
          slug: collection.slug,
          description: collection.description,
          isPublished: collection.isPublished,
          products: collection.products.map((p) => ({
            id: p.id,
            name: p.name,
            slug: p.slug,
            status: p.status,
            isDisabled: p.isDisabled,
          })),
        }}
      />
    </div>
  );
}
