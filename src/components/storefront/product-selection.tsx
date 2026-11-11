"use client";

import {
  createContext,
  useContext,
  useState,
  type ReactNode,
} from "react";

import type { StorefrontImage } from "@/modules/catalog/services/storefront-service";

export type ProductSelectionVariant = {
  id: string;
  label: string;
  price: number;
  inStock: boolean;
  lowStock: boolean;
  imageId: string | null;
  imageUrl: string | null;
};

type ProductSelectionValue = {
  variants: ProductSelectionVariant[];
  images: StorefrontImage[];
  selectedVariant: ProductSelectionVariant | null;
  selectedImage: StorefrontImage | null;
  selectVariant: (id: string) => void;
  selectImage: (id: string) => void;
};

const ProductSelectionContext = createContext<ProductSelectionValue | null>(
  null,
);

type ProductSelectionProviderProps = {
  variants: ProductSelectionVariant[];
  images: StorefrontImage[];
  children: ReactNode;
};

export function ProductSelectionProvider({
  variants,
  images,
  children,
}: ProductSelectionProviderProps) {
  const initialVariant =
    variants.find((variant) => variant.inStock) ?? variants[0] ?? null;

  const [variantId, setVariantId] = useState<string | null>(
    initialVariant?.id ?? null,
  );
  const [imageId, setImageId] = useState<string | null>(() => {
    if (initialVariant?.imageId) {
      const match = images.find((image) => image.id === initialVariant.imageId);
      if (match) {
        return match.id;
      }
    }
    return images[0]?.id ?? null;
  });

  const selectedVariant =
    variants.find((variant) => variant.id === variantId) ?? null;
  const selectedImage =
    images.find((image) => image.id === imageId) ?? images[0] ?? null;

  function selectVariant(id: string) {
    const variant = variants.find((entry) => entry.id === id);
    if (!variant) {
      return;
    }

    setVariantId(id);
    if (variant.imageId) {
      const match = images.find((image) => image.id === variant.imageId);
      if (match) {
        setImageId(match.id);
      }
    }
  }

  function selectImage(id: string) {
    setImageId(id);
  }

  return (
    <ProductSelectionContext.Provider
      value={{
        variants,
        images,
        selectedVariant,
        selectedImage,
        selectVariant,
        selectImage,
      }}
    >
      {children}
    </ProductSelectionContext.Provider>
  );
}

export function useProductSelection(): ProductSelectionValue {
  const context = useContext(ProductSelectionContext);
  if (!context) {
    throw new Error(
      "useProductSelection must be used within a ProductSelectionProvider.",
    );
  }
  return context;
}
