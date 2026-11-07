import type { Metadata } from "next";
import Link from "next/link";

import * as collectionService from "@/modules/catalog/services/collection-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Collections | Commerce-Core",
  description: "Browse our curated product collections.",
  alternates: { canonical: "/collections" },
};

export default async function CollectionsPage() {
  const collections = await collectionService.listPublishedCollections();

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-10 sm:px-6">
      <div className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">Collections</h1>
        <p className="text-muted-foreground">
          Curated groups of featured products.
        </p>
      </div>

      {collections.length === 0 ? (
        <p className="text-muted-foreground">No collections available yet.</p>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {collections.map((col) => (
            <Link
              key={col.id}
              href={`/collections/${col.slug}`}
              className="group block rounded-lg border bg-card p-6 shadow-sm transition-colors hover:border-foreground/20 hover:bg-muted/10"
            >
              <h2 className="text-xl font-medium tracking-tight group-hover:underline">
                {col.name}
              </h2>
              {col.description && (
                <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">
                  {col.description}
                </p>
              )}
              <span className="mt-4 inline-block text-xs font-medium text-primary">
                View collection →
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
