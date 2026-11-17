import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ChevronRight, Layers } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import {
  listPublishedCollectionsWithPreview,
  type CollectionPreviewImage,
} from "@/modules/catalog/services/collection-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Collections | Commerce-Core",
  description: "Browse our curated product collections.",
  alternates: { canonical: "/collections" },
};

const PREVIEW_SLOTS = 4;

const IMAGE_SIZES = "(min-width: 1024px) 20vw, (min-width: 640px) 40vw, 45vw";

const IMAGE_CLASSES =
  "h-full w-full object-contain p-2 transition-transform duration-300 group-hover:scale-105";

function CollectionCover({
  name,
  previewImages,
}: {
  name: string;
  previewImages: CollectionPreviewImage[];
}) {
  if (previewImages.length === 0) {
    return (
      <div className="aspect-[4/3] overflow-hidden bg-muted">
        <div className="flex h-full items-center justify-center">
          <Layers
            aria-hidden="true"
            className="size-10 text-muted-foreground"
          />
        </div>
      </div>
    );
  }

  if (previewImages.length === 1) {
    const image = previewImages[0];
    return (
      <div className="aspect-[4/3] overflow-hidden bg-muted">
        <div className="relative h-full overflow-hidden bg-muted">
          <Image
            src={image.url}
            alt={image.altText ?? name}
            width={480}
            height={480}
            sizes={IMAGE_SIZES}
            className={IMAGE_CLASSES}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="aspect-[4/3] overflow-hidden bg-muted">
      <div className="grid h-full grid-cols-2 gap-px bg-border">
        {Array.from({ length: PREVIEW_SLOTS }, (_, index) => {
          const image = previewImages[index];

          return image ? (
            <div key={index} className="relative overflow-hidden bg-muted">
              <Image
                src={image.url}
                alt={image.altText ?? name}
                width={480}
                height={480}
                sizes={IMAGE_SIZES}
                className={IMAGE_CLASSES}
              />
            </div>
          ) : (
            <div key={index} className="bg-muted" />
          );
        })}
      </div>
    </div>
  );
}

export default async function CollectionsPage() {
  const collections = await listPublishedCollectionsWithPreview();
  const visible = collections.filter((collection) => collection.productCount > 0);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-10 sm:px-6">
      <div className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">Collections</h1>
        <p className="text-muted-foreground">
          Curated groups of featured products.
        </p>
      </div>

      {visible.length === 0 ? (
        <div className="space-y-3 rounded-xl border bg-card p-8 text-center">
          <Layers
            aria-hidden="true"
            className="mx-auto size-8 text-muted-foreground"
          />
          <p className="font-medium">No collections available yet.</p>
          <p className="text-sm text-muted-foreground">Check back soon.</p>
          <Link href="/products" className={buttonVariants()}>
            Shop all
          </Link>
        </div>
      ) : (
        <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((collection) => (
            <li key={collection.id}>
              <Link
                href={`/collections/${collection.slug}`}
                className="group block overflow-hidden rounded-xl border bg-card transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <CollectionCover
                  name={collection.name}
                  previewImages={collection.previewImages}
                />
                <div className="space-y-2 p-5">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-lg font-semibold tracking-tight">
                      {collection.name}
                    </h2>
                    <ChevronRight
                      aria-hidden="true"
                      className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                    />
                  </div>
                  {collection.description && (
                    <p className="line-clamp-2 text-sm text-muted-foreground">
                      {collection.description}
                    </p>
                  )}
                  <p className="text-sm text-muted-foreground">
                    {collection.productCount}{" "}
                    {collection.productCount === 1 ? "product" : "products"}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
