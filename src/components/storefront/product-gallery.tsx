"use client";

import Image from "next/image";

import { useProductSelection } from "./product-selection";

type ProductGalleryProps = {
  productName: string;
};

export function ProductGallery({ productName }: ProductGalleryProps) {
  const { images, selectedImage, selectImage } = useProductSelection();

  if (!selectedImage) {
    return (
      <div
        aria-hidden="true"
        className="relative aspect-square overflow-hidden rounded-xl bg-muted"
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="relative aspect-square overflow-hidden rounded-xl bg-muted">
        <Image
          src={selectedImage.url}
          alt={selectedImage.altText ?? productName}
          width={720}
          height={720}
          priority={selectedImage.id === images[0]?.id}
          className="h-full w-full object-contain p-4"
        />
      </div>

      {images.length > 1 && (
        <ul className="flex flex-wrap gap-2">
          {images.map((image, index) => {
            const selected = image.id === selectedImage.id;

            return (
              <li key={image.id}>
                <button
                  type="button"
                  aria-label={`Show image ${index + 1} of ${images.length}`}
                  aria-pressed={selected}
                  onClick={() => selectImage(image.id)}
                  className={`rounded-lg focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${
                    selected
                      ? "ring-2 ring-primary"
                      : "ring-1 ring-border hover:ring-foreground/40"
                  }`}
                >
                  <Image
                    src={image.url}
                    alt=""
                    width={80}
                    height={80}
                    className="h-20 w-20 rounded-lg bg-muted object-contain p-1"
                  />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
