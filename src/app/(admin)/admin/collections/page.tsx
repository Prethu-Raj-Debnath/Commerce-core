import type { Metadata } from "next";
import Link from "next/link";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { PageHeader } from "@/components/admin/page-header";
import { StatusBadge } from "@/components/admin/status-badge";
import { buttonVariants } from "@/components/ui/button";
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
      <PageHeader
        title="Collections"
        description="Curate and manage product collections."
        actions={
          <Link href="/admin/collections/new" className={buttonVariants()}>
            New Collection
          </Link>
        }
      />

      {collections.length === 0 ? (
        <div className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
          No collections yet.{" "}
          <Link
            href="/admin/collections/new"
            className="underline hover:text-foreground"
          >
            Create one
          </Link>
          .
        </div>
      ) : (
        <>
          <div className="hidden md:block overflow-x-auto rounded-lg border bg-card shadow-sm">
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
                {collections.map((col) => (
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
                      <StatusBadge tone={col.is_published ? "success" : "neutral"}>
                        {col.is_published ? "Published" : "Draft"}
                      </StatusBadge>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-foreground">
                      {col.productCount}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/admin/collections/${col.id}`}
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                      >
                        Edit
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="md:hidden divide-y rounded-lg border bg-card shadow-sm">
            {collections.map((col) => (
              <li key={col.id}>
                <Link
                  href={`/admin/collections/${col.id}`}
                  className="flex items-center gap-3 p-3 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-foreground">{col.name}</p>
                    <p className="font-mono text-xs text-muted-foreground">
                      {col.slug}
                    </p>
                    <div className="mt-1">
                      <StatusBadge tone={col.is_published ? "success" : "neutral"}>
                        {col.is_published ? "Published" : "Draft"}
                      </StatusBadge>
                    </div>
                  </div>
                  <p className="shrink-0 text-sm text-muted-foreground">
                    {col.productCount}{" "}
                    {col.productCount === 1 ? "product" : "products"}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
