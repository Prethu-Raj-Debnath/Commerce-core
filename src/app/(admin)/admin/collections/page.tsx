import type { Metadata } from "next";
import Link from "next/link";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { authorizeAdminPage } from "@/lib/auth/server";
import * as collectionService from "@/modules/catalog/services/collection-service";

export const metadata: Metadata = {
  title: "Collections | Commerce-Core Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AdminCollectionsPage() {
  const auth = await authorizeAdminPage("/admin/collections");
  if (!auth.authorized) return <AdminForbidden />;

  const collections = await collectionService.listCollectionsAdmin();

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Collections
          </h1>
          <p className="text-sm text-muted-foreground">
            Curate and manage product collections.
          </p>
        </div>
        <Link
          href="/admin/collections/new"
          className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
        >
          New Collection
        </Link>
      </header>

      <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Name</th>
              <th scope="col" className="px-4 py-3 font-medium">Slug</th>
              <th scope="col" className="px-4 py-3 font-medium">Status</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Products</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {collections.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                  No collections yet.{" "}
                  <Link
                    href="/admin/collections/new"
                    className="underline hover:text-foreground"
                  >
                    Create one
                  </Link>
                  .
                </td>
              </tr>
            ) : (
              collections.map((col) => (
                <tr key={col.id}>
                  <td className="px-4 py-3 font-medium text-foreground">
                    <Link
                      href={`/admin/collections/${col.id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {col.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                    {col.slug}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                        col.is_published
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {col.is_published ? "Published" : "Draft"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-foreground">
                    {col.productCount}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={`/admin/collections/${col.id}`}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Edit
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
