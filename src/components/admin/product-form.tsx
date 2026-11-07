"use client";

import { useRouter } from "next/navigation";
import Image from "next/image";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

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
  const [optionName, setOptionName] = useState("");
  const [optionValue, setOptionValue] = useState("");
  const [activeOptionId, setActiveOptionId] = useState("");
  const [variantSku, setVariantSku] = useState("");
  const [variantPrice, setVariantPrice] = useState("");
  const [variantValues, setVariantValues] = useState<string[]>([]);

  const isNew = product === undefined;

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
    const changes: Promise<Response>[] = [];

    for (const categoryId of selected) {
      if (!original.has(categoryId)) {
        changes.push(
          fetch(`/api/admin/products/${productId}/categories`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ categoryId }),
          }),
        );
      }
    }
    for (const categoryId of original) {
      if (!selected.has(categoryId)) {
        changes.push(
          fetch(`/api/admin/products/${productId}/categories/${categoryId}`, {
            method: "DELETE",
          }),
        );
      }
    }

    const responses = await Promise.all(changes);
    const failed = responses.find((response) => !response.ok);
    if (failed) {
      throw new Error(await readErrorMessage(failed));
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
    setError(null);
    try {
      const action = product.status === "published" ? "unpublish" : "publish";
      const response = await fetch(`/api/admin/products/${product.id}/${action}`, {
        method: "POST",
      });
      if (!response.ok) {
        setError(await readErrorMessage(response));
        return;
      }
      setRefreshKey((key) => key + 1);
    } catch {
      setError("Unable to update product publication.");
    } finally {
      setIsPending(false);
    }
  }

  async function remove() {
    if (product === undefined || isPending) {
      return;
    }

    setIsPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/products/${product.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        setError(await readErrorMessage(response));
        return;
      }
      window.location.assign("/admin/products");
    } catch {
      setError("Unable to delete product.");
    } finally {
      setIsPending(false);
    }
  }

  async function uploadImage(event: React.ChangeEvent<HTMLInputElement>) {
    if (!product || !event.target.files?.[0]) return;
    const file = event.target.files[0];
    setImageError(null);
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
    setError(null);
    try {
      const response = await fetch(`/api/admin/products/${product.id}/options`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: optionName }),
      });
      if (!response.ok) throw new Error(await readErrorMessage(response));
      setOptionName("");
      setRefreshKey((key) => key + 1);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to create option.");
    } finally { setIsPending(false); }
  }

  async function createOptionValue(
    event: React.FormEvent<HTMLFormElement>,
    optionId: string,
  ) {
    event.preventDefault();
    if (!product || isPending) return;
    setIsPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/options/${optionId}/values`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ value: optionValue }),
      });
      if (!response.ok) throw new Error(await readErrorMessage(response));
      setOptionValue("");
      setRefreshKey((key) => key + 1);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to create option value.");
    } finally { setIsPending(false); }
  }

  async function createVariant(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!product || isPending) return;
    const price = Number(variantPrice);
    if (!Number.isInteger(price) || price < 0) {
      setError("Variant price must be a non-negative integer.");
      return;
    }
    setIsPending(true);
    setError(null);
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
      setError(caught instanceof Error ? caught.message : "Unable to create variant.");
    } finally { setIsPending(false); }
  }

  async function deleteVariant(variantId: string) {
    if (!product || isPending) return;
    setIsPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/variants/${variantId}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await readErrorMessage(response));
      setRefreshKey((key) => key + 1);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to delete variant.");
    } finally { setIsPending(false); }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={save} className="space-y-6 rounded-lg border bg-card p-5 shadow-sm">
        <div className="space-y-2">
          <label htmlFor="product-name" className="text-sm font-medium">Name</label>
          <input id="product-name" value={name} onChange={(event) => setName(event.target.value)} required disabled={isPending} className="h-9 w-full rounded-md border bg-background px-3 text-sm" />
        </div>
        <div className="space-y-2">
          <label htmlFor="product-slug" className="text-sm font-medium">Slug</label>
          <input id="product-slug" value={slug} onChange={(event) => setSlug(event.target.value)} required disabled={isPending} className="h-9 w-full rounded-md border bg-background px-3 text-sm" />
        </div>
        <div className="space-y-2">
          <label htmlFor="product-description" className="text-sm font-medium">Description</label>
          <textarea id="product-description" value={description} onChange={(event) => setDescription(event.target.value)} disabled={isPending} className="min-h-28 w-full rounded-md border bg-background px-3 py-2 text-sm" />
        </div>
        {!isNew && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={isDisabled} onChange={(event) => setIsDisabled(event.target.checked)} disabled={isPending} />
            Disable this product
          </label>
        )}
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Categories</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {categories.map((category) => (
              <label key={category.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={categoryIds.includes(category.id)} onChange={() => toggleCategory(category.id)} disabled={isPending} />
                {category.name}
              </label>
            ))}
          </div>
        </fieldset>
        {isNew && (
          <fieldset className="grid gap-3 rounded-md border p-4 md:grid-cols-2">
            <legend className="px-1 text-sm font-medium">Default Variant (optional)</legend>
            <div className="space-y-2">
              <label htmlFor="default-sku" className="text-sm font-medium">Default SKU</label>
              <input id="default-sku" value={defaultSku} onChange={(event) => setDefaultSku(event.target.value)} disabled={isPending} className="h-9 w-full rounded-md border bg-background px-3 text-sm" />
            </div>
            <div className="space-y-2">
              <label htmlFor="default-price" className="text-sm font-medium">Default Price (minor units)</label>
              <input id="default-price" type="number" min="0" step="1" value={defaultPrice} onChange={(event) => setDefaultPrice(event.target.value)} disabled={isPending} className="h-9 w-full rounded-md border bg-background px-3 text-sm" />
            </div>
          </fieldset>
        )}
        <Button type="submit" disabled={isPending}>{isNew ? "Create Draft Product" : "Save Product"}</Button>
      </form>
      {!isNew && product !== undefined && (
        <section className="flex flex-wrap gap-3 rounded-lg border bg-card p-5 shadow-sm">
          <Button type="button" disabled={isPending} onClick={() => void changePublication()}>{product.status === "published" ? "Unpublish Product" : "Publish Product"}</Button>
          <Button type="button" variant="destructive" disabled={isPending} onClick={() => void remove()}>Delete Product</Button>
        </section>
      )}
      {!isNew && product !== undefined && (
        <section className="space-y-4 rounded-lg border bg-card p-5 shadow-sm">
          <div>
            <h2 className="text-lg font-semibold">Product Images</h2>
            <p className="text-sm text-muted-foreground">Upload images directly to Cloudinary.</p>
          </div>
          <label className="block text-sm font-medium">
            Add image
            <input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif" disabled={isPending} onChange={(event) => void uploadImage(event)} className="mt-2 block w-full text-sm" />
          </label>
          {product.images.map((image, index) => (
            <div key={image.id} className="flex flex-wrap items-center gap-3 border-t pt-3">
              <Image src={image.url} alt={image.altText ?? "Product image"} width={64} height={64} unoptimized className="h-16 w-16 rounded object-cover" />
              <span className="min-w-0 flex-1 break-all text-xs text-muted-foreground">{image.url}</span>
              <Button type="button" size="sm" variant="outline" disabled={isPending || index === 0} onClick={() => void moveImage(index, -1)}>Move up</Button>
              <Button type="button" size="sm" variant="outline" disabled={isPending || index === product.images.length - 1} onClick={() => void moveImage(index, 1)}>Move down</Button>
              <Button type="button" size="sm" variant="destructive" disabled={isPending} onClick={() => void deleteImage(image.id)}>Delete</Button>
            </div>
          ))}
          {imageError !== null && <p role="alert" className="text-sm text-destructive">{imageError}</p>}
        </section>
      )}
      {!isNew && product !== undefined && (
        <section className="space-y-5 rounded-lg border bg-card p-5 shadow-sm">
          <h2 className="text-lg font-semibold">Options and Variants</h2>
          <form onSubmit={createOption} className="flex flex-wrap gap-2">
            <label className="sr-only" htmlFor="new-option-name">Option name</label>
            <input id="new-option-name" value={optionName} onChange={(event) => setOptionName(event.target.value)} placeholder="Option name (e.g. Size)" required disabled={isPending} className="h-9 rounded-md border bg-background px-3 text-sm" />
            <Button type="submit" disabled={isPending}>Add Option</Button>
          </form>
          {product.options.map((option) => (
            <div key={option.id} className="space-y-2 rounded-md border p-3">
              <h3 className="font-medium">{option.name}</h3>
              <p className="text-sm text-muted-foreground">Values: {option.values.map((value) => value.value).join(", ") || "None"}</p>
              <form onSubmit={(event) => { setActiveOptionId(option.id); void createOptionValue(event, option.id); }} className="flex flex-wrap gap-2">
                <label className="sr-only" htmlFor={"value-" + option.id}>New {option.name} value</label>
                <input id={"value-" + option.id} value={activeOptionId === option.id ? optionValue : ""} onFocus={() => setActiveOptionId(option.id)} onChange={(event) => { setActiveOptionId(option.id); setOptionValue(event.target.value); }} placeholder={"Add " + option.name + " value"} required disabled={isPending} className="h-9 rounded-md border bg-background px-3 text-sm" />
                <Button type="submit" disabled={isPending}>Add Value</Button>
              </form>
            </div>
          ))}
          <form onSubmit={createVariant} className="space-y-3 rounded-md border p-4">
            <h3 className="font-medium">Add Variant</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm">SKU<input value={variantSku} onChange={(event) => setVariantSku(event.target.value)} required disabled={isPending} className="h-9 w-full rounded-md border bg-background px-3" /></label>
              <label className="space-y-1 text-sm">Price (minor units)<input type="number" min="0" step="1" value={variantPrice} onChange={(event) => setVariantPrice(event.target.value)} required disabled={isPending} className="h-9 w-full rounded-md border bg-background px-3" /></label>
            </div>
            {product.options.flatMap((option) => option.values).length > 0 && (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Option values</legend>
                <div className="flex flex-wrap gap-3">
                  {product.options.flatMap((option) => option.values.map((value) => (
                    <label key={value.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={variantValues.includes(value.id)} onChange={() => setVariantValues((selected) => selected.includes(value.id) ? selected.filter((id) => id !== value.id) : [...selected, value.id])} disabled={isPending} />
                      {option.name}: {value.value}
                    </label>
                  )))}
                </div>
              </fieldset>
            )}
            <Button type="submit" disabled={isPending}>Add Variant</Button>
          </form>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr className="border-b text-muted-foreground"><th className="py-2">SKU</th><th className="py-2">Options</th><th className="py-2 text-right">Price</th><th className="py-2">Actions</th></tr></thead>
              <tbody className="divide-y">
                {product.variants.map((variant) => {
                  const labels = variant.optionValueIds.map((valueId) => {
                    for (const option of product.options) {
                      const value = option.values.find((candidate) => candidate.id === valueId);
                      if (value) return option.name + ": " + value.value;
                    }
                    return null;
                  }).filter((label) => label !== null);
                  return <tr key={variant.id}><td className="py-2 font-mono text-xs">{variant.sku}</td><td className="py-2 text-muted-foreground">{labels.join(", ") || "Default"}</td><td className="py-2 text-right tabular-nums">{variant.price}</td><td className="py-2"><Button type="button" size="sm" variant="destructive" disabled={isPending} onClick={() => void deleteVariant(variant.id)}>Delete</Button></td></tr>;
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {error !== null && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      {refreshKey > 0 && <RefreshAfterSuccess key={refreshKey} />}
    </div>
  );
}
