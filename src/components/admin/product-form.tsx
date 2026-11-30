"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { FilePicker } from "@/components/admin/file-picker";
import { FormField } from "@/components/admin/form-field";
import { StatusBadge } from "@/components/admin/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatPrice } from "@/lib/utils";

export type ProductFormCategory = {
  id: string;
  name: string;
};

export type ProductFormProduct = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  status: "draft" | "published";
  isDisabled: boolean;
  categoryIds: string[];
  images: { id: string; url: string; altText: string | null; sortOrder: number }[];
  options: { id: string; name: string; values: { id: string; value: string }[] }[];
  variants: { id: string; sku: string; price: number; optionValueIds: string[] }[];
};

type VariantLabel = { id: string; label: string };

function variantOptionLabels(
  options: ProductFormProduct["options"],
  optionValueIds: string[],
): VariantLabel[] {
  return optionValueIds.flatMap((valueId) => {
    for (const option of options) {
      const value = option.values.find((candidate) => candidate.id === valueId);
      if (value) {
        return [{ id: valueId, label: `${option.name}: ${value.value}` }];
      }
    }
    return [];
  });
}

function VariantOptionChips({ labels }: { labels: VariantLabel[] }) {
  if (labels.length === 0) {
    return <span className="text-sm text-muted-foreground">Default</span>;
  }

  return (
    <div className="flex flex-wrap gap-1">
      {labels.map((entry) => (
        <StatusBadge key={entry.id} tone="neutral">
          {entry.label}
        </StatusBadge>
      ))}
    </div>
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const payload: unknown = await response.json();
    if (isRecord(payload) && isRecord(payload.error)) {
      const message = payload.error.message;
      if (typeof message === "string") {
        return message;
      }
    }
  } catch {
    return "Unable to save product.";
  }
  return "Unable to save product.";
}

function priceHint(value: string): string {
  const parsed = Number(value);
  const isValid = value.trim() !== "" && Number.isInteger(parsed) && parsed >= 0;
  return isValid ? `= ${formatPrice(parsed)}` : "Enter cents: 1999 means $19.99.";
}

function RefreshAfterSuccess() {
  const router = useRouter();

  useEffect(() => {
    router.refresh();
  }, [router]);

  return null;
}

export function ProductForm({
  categories,
  product,
}: {
  categories: ProductFormCategory[];
  product?: ProductFormProduct;
}) {
  const [name, setName] = useState(product?.name ?? "");
  const [slug, setSlug] = useState(product?.slug ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [isDisabled, setIsDisabled] = useState(product?.isDisabled ?? false);
  const [categoryIds, setCategoryIds] = useState<string[]>(
    product?.categoryIds ?? [],
  );
  const [defaultSku, setDefaultSku] = useState("");
  const [defaultPrice, setDefaultPrice] = useState("");
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [imageError, setImageError] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [variantsError, setVariantsError] = useState<string | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [confirmingImageId, setConfirmingImageId] = useState<string | null>(null);
  const [confirmingVariantId, setConfirmingVariantId] = useState<string | null>(null);
  const [optionName, setOptionName] = useState("");
  const [optionValue, setOptionValue] = useState("");
  const [activeOptionId, setActiveOptionId] = useState("");
  const [variantSku, setVariantSku] = useState("");
  const [variantPrice, setVariantPrice] = useState("");
  const [variantValues, setVariantValues] = useState<string[]>([]);
  const deleteDialogRef = useRef<HTMLDialogElement>(null);

  const isNew = product === undefined;

  const defaultPriceHint = priceHint(defaultPrice);

  function closeDeleteDialog() {
    deleteDialogRef.current?.close();
  }

  function handleDeleteDialogClick(event: React.MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) {
      closeDeleteDialog();
    }
  }

  function toggleCategory(categoryId: string) {
    setCategoryIds((selected) =>
      selected.includes(categoryId)
        ? selected.filter((id) => id !== categoryId)
        : [...selected, categoryId],
    );
  }

  async function updateCategories(productId: string) {
    const original = new Set(product?.categoryIds ?? []);
    const selected = new Set(categoryIds);
    const additions: Promise<Response>[] = [];

    // Link newly selected categories BEFORE unlinking removed ones so swapping
    // a published product's sole category never trips DEC-019a's ≥1 guard.
    for (const categoryId of selected) {
      if (!original.has(categoryId)) {
        additions.push(
          fetch(`/api/admin/products/${productId}/categories`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ categoryId }),
          }),
        );
      }
    }

    if (additions.length > 0) {
      const addedResponses = await Promise.all(additions);
      const failedAdd = addedResponses.find((response) => !response.ok);
      if (failedAdd) {
        throw new Error(await readErrorMessage(failedAdd));
      }
    }

    const removals: Promise<Response>[] = [];
    for (const categoryId of original) {
      if (!selected.has(categoryId)) {
        removals.push(
          fetch(`/api/admin/products/${productId}/categories/${categoryId}`, {
            method: "DELETE",
          }),
        );
      }
    }

    if (removals.length > 0) {
      const removedResponses = await Promise.all(removals);
      const failedRemove = removedResponses.find((response) => !response.ok);
      if (failedRemove) {
        throw new Error(await readErrorMessage(failedRemove));
      }
    }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) {
      return;
    }

    const hasSku = defaultSku.trim().length > 0;
    const hasPrice = defaultPrice.trim().length > 0;
    if (isNew && hasSku !== hasPrice) {
      setError("Provide both a default SKU and price, or leave both blank.");
      return;
    }

    const price = Number(defaultPrice);
    if (isNew && hasPrice && (!Number.isInteger(price) || price < 0)) {
      setError("Default price must be a non-negative integer.");
      return;
    }

    setIsPending(true);
    setError(null);
    try {
      if (isNew) {
        const response = await fetch("/api/admin/products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            slug,
            description: description || null,
            categoryIds,
            ...(hasSku
              ? { defaultVariant: { sku: defaultSku, price } }
              : {}),
          }),
        });
        if (!response.ok) {
          setError(await readErrorMessage(response));
          return;
        }

        const created: unknown = await response.json();
        if (!isRecord(created) || typeof created.id !== "string") {
          setError("Unable to open the new product.");
          return;
        }
        window.location.assign(`/admin/products/${created.id}`);
        return;
      }

      const response = await fetch(`/api/admin/products/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          slug,
          description: description || null,
          isDisabled,
        }),
      });
      if (!response.ok) {
        setError(await readErrorMessage(response));
        return;
      }
      await updateCategories(product.id);
      setRefreshKey((key) => key + 1);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to save product.");
    } finally {
      setIsPending(false);
    }
  }

  async function changePublication() {
    if (product === undefined || isPending) {
      return;
    }

    setIsPending(true);
    setStatusError(null);
    try {
      const action = product.status === "published" ? "unpublish" : "publish";
      const response = await fetch(`/api/admin/products/${product.id}/${action}`, {
        method: "POST",
      });
      if (!response.ok) {
        setStatusError(await readErrorMessage(response));
        return;
      }
      setRefreshKey((key) => key + 1);
    } catch {
      setStatusError("Unable to update product publication.");
    } finally {
      setIsPending(false);
    }
  }

  async function remove() {
    if (product === undefined || isPending) {
      return;
    }

    setIsPending(true);
    setStatusError(null);
    try {
      const response = await fetch(`/api/admin/products/${product.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        setStatusError(await readErrorMessage(response));
        return;
      }
      window.location.assign("/admin/products");
    } catch {
      setStatusError("Unable to delete product.");
    } finally {
      setIsPending(false);
    }
  }

  async function uploadImage(event: React.ChangeEvent<HTMLInputElement>) {
    if (!product || !event.target.files?.[0]) return;
    const file = event.target.files[0];
    setImageError(null);
    setIsUploading(true);
    setIsPending(true);
    try {
      const signatureResponse = await fetch("/api/admin/uploads/signature", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: product.id }),
      });
      if (!signatureResponse.ok) throw new Error(await readErrorMessage(signatureResponse));
      const signature: unknown = await signatureResponse.json();
      if (!isRecord(signature) || typeof signature.cloudName !== "string" || typeof signature.apiKey !== "string" || typeof signature.signature !== "string" || typeof signature.folder !== "string" || typeof signature.timestamp !== "number") {
        throw new Error("Unable to prepare image upload.");
      }
      const body = new FormData();
      body.set("file", file);
      body.set("api_key", signature.apiKey);
      body.set("timestamp", String(signature.timestamp));
      body.set("signature", signature.signature);
      body.set("folder", signature.folder);
      const cloudinaryResponse = await fetch(`https://api.cloudinary.com/v1_1/${signature.cloudName}/image/upload`, { method: "POST", body });
      const uploaded: unknown = await cloudinaryResponse.json();
      if (!cloudinaryResponse.ok || !isRecord(uploaded) || typeof uploaded.public_id !== "string" || typeof uploaded.secure_url !== "string") {
        throw new Error("Image upload failed.");
      }
      const saveResponse = await fetch(`/api/admin/products/${product.id}/images/direct`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publicId: uploaded.public_id, url: uploaded.secure_url }),
      });
      if (!saveResponse.ok) throw new Error(await readErrorMessage(saveResponse));
      setRefreshKey((key) => key + 1);
    } catch (caught) {
      setImageError(caught instanceof Error ? caught.message : "Image upload failed.");
    } finally {
      event.target.value = "";
      setIsUploading(false);
      setIsPending(false);
    }
  }

  async function deleteImage(imageId: string) {
    if (!product || isPending) return;
    setIsPending(true);
    setImageError(null);
    try {
      const response = await fetch(`/api/admin/products/${product.id}/images/${imageId}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await readErrorMessage(response));
      setRefreshKey((key) => key + 1);
    } catch (caught) {
      setImageError(caught instanceof Error ? caught.message : "Unable to delete image.");
    } finally {
      setIsPending(false);
    }
  }

  async function moveImage(index: number, direction: -1 | 1) {
    if (!product || isPending) return;
    const images = [...product.images];
    const target = index + direction;
    if (target < 0 || target >= images.length) return;
    [images[index], images[target]] = [images[target], images[index]];
    setIsPending(true);
    setImageError(null);
    try {
      const response = await fetch(`/api/admin/products/${product.id}/images/reorder`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageIds: images.map((image) => image.id) }),
      });
      if (!response.ok) throw new Error(await readErrorMessage(response));
      setRefreshKey((key) => key + 1);
    } catch (caught) {
      setImageError(caught instanceof Error ? caught.message : "Unable to reorder images.");
    } finally {
      setIsPending(false);
    }
  }

  async function createOption(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!product || isPending) return;
    setIsPending(true);
    setOptionsError(null);
    try {
      const response = await fetch(`/api/admin/products/${product.id}/options`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: optionName }),
      });
      if (!response.ok) throw new Error(await readErrorMessage(response));
      setOptionName("");
      setRefreshKey((key) => key + 1);
    } catch (caught) {
      setOptionsError(caught instanceof Error ? caught.message : "Unable to create option.");
    } finally { setIsPending(false); }
  }

  async function createOptionValue(
    event: React.FormEvent<HTMLFormElement>,
    optionId: string,
  ) {
    event.preventDefault();
    if (!product || isPending) return;
    setIsPending(true);
    setOptionsError(null);
    try {
      const response = await fetch(`/api/admin/options/${optionId}/values`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ value: optionValue }),
      });
      if (!response.ok) throw new Error(await readErrorMessage(response));
      setOptionValue("");
      setRefreshKey((key) => key + 1);
    } catch (caught) {
      setOptionsError(caught instanceof Error ? caught.message : "Unable to create option value.");
    } finally { setIsPending(false); }
  }

  async function createVariant(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!product || isPending) return;
    const price = Number(variantPrice);
    if (!Number.isInteger(price) || price < 0) {
      setVariantsError("Variant price must be a non-negative integer.");
      return;
    }
    setIsPending(true);
    setVariantsError(null);
    try {
      const response = await fetch(`/api/admin/products/${product.id}/variants`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sku: variantSku, price, optionValueIds: variantValues }),
      });
      if (!response.ok) throw new Error(await readErrorMessage(response));
      setVariantSku("");
      setVariantPrice("");
      setVariantValues([]);
      setRefreshKey((key) => key + 1);
    } catch (caught) {
      setVariantsError(caught instanceof Error ? caught.message : "Unable to create variant.");
    } finally { setIsPending(false); }
  }

  async function deleteVariant(variantId: string) {
    if (!product || isPending) return;
    setIsPending(true);
    setVariantsError(null);
    try {
      const response = await fetch(`/api/admin/variants/${variantId}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await readErrorMessage(response));
      setRefreshKey((key) => key + 1);
    } catch (caught) {
      setVariantsError(caught instanceof Error ? caught.message : "Unable to delete variant.");
    } finally { setIsPending(false); }
  }

  function variantDeleteControl(variantId: string) {
    if (confirmingVariantId === variantId) {
      return (
        <div className="flex flex-wrap items-center justify-end gap-1">
          <span className="text-xs text-muted-foreground">Delete this variant?</span>
          <Button type="button" size="sm" variant="outline" disabled={isPending} onClick={() => setConfirmingVariantId(null)}>Cancel</Button>
          <Button type="button" size="sm" variant="destructive" disabled={isPending} onClick={() => { setConfirmingVariantId(null); void deleteVariant(variantId); }}>Delete</Button>
        </div>
      );
    }

    return (
      <Button type="button" size="sm" variant="outline" className="text-destructive" disabled={isPending} onClick={() => setConfirmingVariantId(variantId)}>Delete</Button>
    );
  }

  return (
    <div className="space-y-6">
      <form onSubmit={save} className="space-y-6 rounded-lg border bg-card p-5 shadow-sm">
        <FormField label="Name" htmlFor="product-name" required>
          <Input id="product-name" value={name} onChange={(event) => setName(event.target.value)} required disabled={isPending} />
        </FormField>
        <FormField
          label="Slug"
          htmlFor="product-slug"
          required
          hint="Used in the product address, for example /products/your-slug."
        >
          <Input id="product-slug" value={slug} onChange={(event) => setSlug(event.target.value)} required disabled={isPending} />
        </FormField>
        <FormField label="Description" htmlFor="product-description">
          <Textarea id="product-description" className="min-h-32" value={description} onChange={(event) => setDescription(event.target.value)} disabled={isPending} />
        </FormField>
        {!isNew && (
          <div className="flex items-start gap-3">
            <input
              id="product-disabled"
              type="checkbox"
              checked={isDisabled}
              onChange={(event) => setIsDisabled(event.target.checked)}
              disabled={isPending}
              className="mt-1 size-4 rounded border-input accent-primary"
            />
            <div className="grid gap-1">
              <label htmlFor="product-disabled" className="text-sm font-medium">
                Disable this product
              </label>
              <p className="text-sm text-muted-foreground">
                Disabled products are hidden from the storefront.
              </p>
            </div>
          </div>
        )}
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Categories</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {categories.map((category) => (
              <label
                key={category.id}
                className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm hover:bg-muted/50 has-[:checked]:border-primary has-[:checked]:bg-muted/40 has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50"
              >
                <input type="checkbox" checked={categoryIds.includes(category.id)} onChange={() => toggleCategory(category.id)} disabled={isPending} className="mt-1 size-4 rounded border-input accent-primary" />
                {category.name}
              </label>
            ))}
          </div>
        </fieldset>
        {isNew && (
          <fieldset className="grid items-start gap-3 rounded-md border p-4 md:grid-cols-2">
            <legend className="px-1 text-sm font-medium">Default Variant (optional)</legend>
            <FormField label="Default SKU" htmlFor="default-sku">
              <Input id="default-sku" value={defaultSku} onChange={(event) => setDefaultSku(event.target.value)} disabled={isPending} />
            </FormField>
            <FormField label="Default price (cents)" htmlFor="default-price" hint={defaultPriceHint}>
              <Input id="default-price" type="number" min="0" step="1" value={defaultPrice} onChange={(event) => setDefaultPrice(event.target.value)} disabled={isPending} />
            </FormField>
          </fieldset>
        )}
        {error !== null && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={isPending}>{isNew ? "Create Draft Product" : "Save Product"}</Button>
      </form>
      {!isNew && product !== undefined && (
        <section className="rounded-lg border bg-card p-5 shadow-sm space-y-3">
          <h2 className="text-lg font-semibold">Status</h2>
          <StatusBadge
            tone={product.status === "published" ? "success" : "neutral"}
          >
            {product.status === "published" ? "Published" : "Draft"}
          </StatusBadge>
          <p className="text-sm text-muted-foreground">
            {product.status === "published"
              ? "This product is published."
              : "This product is a draft and is not shown in the storefront."}
          </p>
          <Button
            type="button"
            variant={product.status === "published" ? "outline" : "default"}
            disabled={isPending}
            onClick={() => void changePublication()}
          >
            {product.status === "published" ? "Unpublish Product" : "Publish Product"}
          </Button>
          {statusError !== null && (
            <p role="alert" className="text-sm text-destructive">{statusError}</p>
          )}
        </section>
      )}
      {!isNew && product !== undefined && (
        <section className="space-y-4 rounded-lg border bg-card p-5 shadow-sm">
          <div>
            <h2 className="text-lg font-semibold">Images</h2>
            <p className="text-sm text-muted-foreground">Upload images to Cloudinary. The first image is the main image for this product.</p>
          </div>
          {imageError !== null && (
            <p role="alert" className="text-sm text-destructive">{imageError}</p>
          )}
          <FilePicker
            id="product-image-upload"
            accept="image/*"
            label="Upload image"
            busy={isUploading}
            disabled={isPending}
            helperText="JPG, PNG or WebP."
            onChange={(event) => void uploadImage(event)}
          />
          {product.images.length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              No images yet. Add at least one so the product looks right in the storefront.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {product.images.map((image, index) => (
                <div key={image.id} className="overflow-hidden rounded-lg border bg-card">
                  <div className="relative aspect-square bg-muted">
                    <Image
                      src={image.url}
                      alt={image.altText ?? product.name}
                      fill
                      sizes="(min-width: 1024px) 20vw, 45vw"
                      className="object-contain"
                    />
                    {index === 0 && (
                      <span className="absolute left-2 top-2">
                        <StatusBadge tone="info">Main image</StatusBadge>
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-1 p-2">
                    {confirmingImageId === image.id ? (
                      <div className="flex w-full flex-col gap-2">
                        <p className="text-xs font-medium text-foreground">Delete this image?</p>
                        <div className="flex gap-2">
                          <Button type="button" size="sm" variant="outline" className="flex-1" disabled={isPending} onClick={() => setConfirmingImageId(null)}>Cancel</Button>
                          <Button type="button" size="sm" variant="destructive" className="flex-1" disabled={isPending} onClick={() => { setConfirmingImageId(null); void deleteImage(image.id); }}>Delete</Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-1">
                          <Button type="button" size="icon-sm" variant="outline" aria-label={`Move image ${index + 1} earlier`} disabled={isPending || index === 0} onClick={() => void moveImage(index, -1)}>
                            <ChevronLeft aria-hidden="true" className="size-4" />
                          </Button>
                          <Button type="button" size="icon-sm" variant="outline" aria-label={`Move image ${index + 1} later`} disabled={isPending || index === product.images.length - 1} onClick={() => void moveImage(index, 1)}>
                            <ChevronRight aria-hidden="true" className="size-4" />
                          </Button>
                        </div>
                        <Button type="button" size="sm" variant="outline" className="text-destructive" disabled={isPending} onClick={() => setConfirmingImageId(image.id)}>Delete</Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      {!isNew && product !== undefined && (
        <section className="rounded-lg border bg-card p-5 shadow-sm space-y-4">
          <h2 className="text-lg font-semibold">Options</h2>
          {optionsError !== null && (
            <p role="alert" className="text-sm text-destructive">{optionsError}</p>
          )}
          <p className="text-sm text-muted-foreground">Options let customers choose between versions of a product, for example Size or Colour. Add the option, add its values, then create a variant for each combination.</p>
          <form onSubmit={createOption} className="flex flex-col gap-2 sm:flex-row">
            <Input value={optionName} onChange={(event) => setOptionName(event.target.value)} placeholder="Option name, for example Size" aria-label="Option name" required disabled={isPending} />
            <Button type="submit" disabled={isPending}>Add option</Button>
          </form>
          {product.options.length === 0 && (
            <p className="text-sm text-muted-foreground">No options. This product has a single default version.</p>
          )}
          {product.options.map((option) => (
            <div key={option.id} className="rounded-lg border p-4 space-y-3">
              <h3 className="font-medium">{option.name}</h3>
              <div className="flex flex-wrap gap-2">
                {option.values.length === 0 ? (
                  <span className="text-sm text-muted-foreground">No values yet.</span>
                ) : (
                  option.values.map((value) => (
                    <StatusBadge key={value.id} tone="neutral">{value.value}</StatusBadge>
                  ))
                )}
              </div>
              <form onSubmit={(event) => { setActiveOptionId(option.id); void createOptionValue(event, option.id); }} className="flex flex-col gap-2 sm:flex-row">
                <Input value={activeOptionId === option.id ? optionValue : ""} onFocus={() => setActiveOptionId(option.id)} onChange={(event) => { setActiveOptionId(option.id); setOptionValue(event.target.value); }} aria-label={`New ${option.name} value`} placeholder={`Add a ${option.name} value`} required disabled={isPending} />
                <Button type="submit" variant="outline" disabled={isPending}>Add value</Button>
              </form>
            </div>
          ))}
        </section>
      )}
      {!isNew && product !== undefined && (
        <section className="rounded-lg border bg-card p-5 shadow-sm space-y-4">
          <h2 className="text-lg font-semibold">Variants</h2>
          {variantsError !== null && (
            <p role="alert" className="text-sm text-destructive">{variantsError}</p>
          )}
          <p className="text-sm text-muted-foreground">Each variant has its own SKU and price.</p>
          <div className="rounded-lg border p-4 space-y-4">
            <h3 className="font-medium">Add variant</h3>
            <form onSubmit={createVariant} className="space-y-4">
              <div className="grid items-start gap-3 sm:grid-cols-2">
                <FormField label="SKU" htmlFor="variant-sku">
                  <Input id="variant-sku" value={variantSku} onChange={(event) => setVariantSku(event.target.value)} required disabled={isPending} />
                </FormField>
                <FormField label="Price (cents)" htmlFor="variant-price" hint={priceHint(variantPrice)}>
                  <Input id="variant-price" type="number" min="0" step="1" value={variantPrice} onChange={(event) => setVariantPrice(event.target.value)} required disabled={isPending} />
                </FormField>
              </div>
              {product.options
                .filter((option) => option.values.length > 0)
                .map((option) => {
                  const groupIds = new Set(option.values.map((v) => v.id));
                  return (
                    <fieldset key={option.id} className="space-y-2">
                      <legend className="text-sm font-medium">{option.name}</legend>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {option.values.map((value) => (
                          <label
                            key={value.id}
                            className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm hover:bg-muted/50 has-[:checked]:border-primary has-[:checked]:bg-muted/40 has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50"
                          >
                            <input
                              type="radio"
                              name={`variant-option-${option.id}`}
                              checked={variantValues.includes(value.id)}
                              onChange={() =>
                                setVariantValues((selected) => [
                                  ...selected.filter((id) => !groupIds.has(id)),
                                  value.id,
                                ])
                              }
                              disabled={isPending}
                              className="mt-1 size-4 border-input accent-primary"
                            />
                            {value.value}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  );
                })}
              <Button type="submit" disabled={isPending}>Add variant</Button>
            </form>
          </div>
          {product.variants.length === 0 ? (
            <p className="text-sm text-muted-foreground">No variants yet. Add a variant to give this product a price.</p>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b text-muted-foreground">
                      <th className="px-3 py-2">SKU</th>
                      <th className="px-3 py-2">Options</th>
                      <th className="px-3 py-2 text-right">Price</th>
                      <th className="px-3 py-2"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {product.variants.map((variant) => (
                      <tr key={variant.id}>
                        <td className="px-3 py-2 font-mono text-xs">{variant.sku}</td>
                        <td className="px-3 py-2">
                          <VariantOptionChips labels={variantOptionLabels(product.options, variant.optionValueIds)} />
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatPrice(variant.price)}</td>
                        <td className="px-3 py-2 text-right">{variantDeleteControl(variant.id)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="md:hidden divide-y rounded-lg border">
                {product.variants.map((variant) => (
                  <li key={variant.id} className="space-y-2 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs">{variant.sku}</span>
                      <span className="tabular-nums text-sm">{formatPrice(variant.price)}</span>
                    </div>
                    <div>
                      <VariantOptionChips labels={variantOptionLabels(product.options, variant.optionValueIds)} />
                    </div>
                    <div>{variantDeleteControl(variant.id)}</div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      {!isNew && product !== undefined && (
        <section className="rounded-lg border border-destructive/40 bg-card p-5 shadow-sm space-y-3">
          <h2 className="text-lg font-semibold">Delete product</h2>
          <p className="text-sm text-muted-foreground">
            Deleting removes this product and cannot be undone.
          </p>
          <Button
            type="button"
            variant="outline"
            className="text-destructive"
            disabled={isPending}
            onClick={() => deleteDialogRef.current?.showModal()}
          >
            Delete product
          </Button>
          <dialog
            ref={deleteDialogRef}
            aria-labelledby="delete-product-title"
            className="m-auto w-full max-w-md rounded-xl border bg-background p-6 backdrop:bg-black/40"
            onClick={handleDeleteDialogClick}
          >
            <div className="space-y-2">
              <h2 id="delete-product-title" className="text-lg font-semibold">
                Delete {product.name}?
              </h2>
              <p className="text-sm text-muted-foreground">
                This cannot be undone.
              </p>
            </div>
            {statusError !== null && (
              <p role="alert" className="text-sm text-destructive">{statusError}</p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={isPending}
                onClick={closeDeleteDialog}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={isPending}
                onClick={() => void remove()}
              >
                Delete
              </Button>
            </div>
          </dialog>
        </section>
      )}
      {refreshKey > 0 && <RefreshAfterSuccess key={refreshKey} />}
    </div>
  );
}
