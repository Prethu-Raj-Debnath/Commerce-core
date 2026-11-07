import type { Metadata } from "next";
import Link from "next/link";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { CollectionForm } from "@/components/admin/collection-form";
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
      <header className="space-y-2">
        <Link
          href="/admin/collections"
          className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          ← Back to collections
        </Link>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          New Collection
        </h1>
        <p className="text-sm text-muted-foreground">
          Create a collection, then curate products from its detail page.
        </p>
      </header>
      <CollectionForm />
    </div>
  );
}
