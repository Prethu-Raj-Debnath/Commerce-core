"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { FormField } from "@/components/admin/form-field";
import { StatusBadge } from "@/components/admin/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export type CollectionMember = {
  id: string;
  name: string;
  slug: string;
  status: "draft" | "published";
  isDisabled: boolean;
};

type CollectionFormProps = {
  initialCollection?: {
    id: string;
    name: string;
    slug: string;
    description: string | null;
    isPublished: boolean;
    products?: CollectionMember[];
  };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function readErrorMessage(response: Response, defaultMessage: string): Promise<string> {
  try {
    const payload: unknown = await response.json();
    if (isRecord(payload) && isRecord(payload.error)) {
      const message = payload.error.message;
      if (typeof message === "string") {
        return message;
      }
    }
  } catch {
    return defaultMessage;
  }
  return defaultMessage;
}

export function CollectionForm({ initialCollection }: CollectionFormProps) {
  const router = useRouter();
  const isEditing = Boolean(initialCollection);

  // Metadata form state
  const [name, setName] = useState(initialCollection?.name ?? "");
  const [slug, setSlug] = useState(initialCollection?.slug ?? "");
  const [description, setDescription] = useState(initialCollection?.description ?? "");
  const [isPublished, setIsPublished] = useState(initialCollection?.isPublished ?? false);
  const [isPending, setIsPending] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [metaSuccess, setMetaSuccess] = useState<string | null>(null);
  const deleteDialogRef = useRef<HTMLDialogElement>(null);

  // Product membership state
  const [members, setMembers] = useState<CollectionMember[]>(
    initialCollection?.products ?? [],
  );
  const [isSavingProducts, setIsSavingProducts] = useState(false);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [productsSuccess, setProductsSuccess] = useState<string | null>(null);

  // Search / Picker state
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<CollectionMember[]>([]);
  const [searchDone, setSearchDone] = useState(false);

  function closeDeleteDialog() {
    deleteDialogRef.current?.close();
  }

  function handleDeleteDialogClick(event: React.MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) {
      closeDeleteDialog();
    }
  }

  async function handleMetaSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) return;

    setIsPending(true);
    setMetaError(null);
    setMetaSuccess(null);

    const payload = {
      name,
      slug,
      description: description.trim() === "" ? null : description.trim(),
      isPublished,
    };

    try {
      const url = isEditing
        ? `/api/admin/collections/${initialCollection?.id}`
        : "/api/admin/collections";
      const method = isEditing ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errorMsg = await readErrorMessage(
          res,
          isEditing ? "Unable to update collection." : "Unable to create collection.",
        );
        setMetaError(errorMsg);
        return;
      }

      const saved = await res.json();
      if (!isEditing) {
        router.push(`/admin/collections/${saved.id}`);
        router.refresh();
      } else {
        setMetaSuccess("Collection metadata saved successfully.");
        router.refresh();
      }
    } catch {
      setMetaError("Network or server error occurred.");
    } finally {
      setIsPending(false);
    }
  }

  async function handleDelete() {
    if (!initialCollection?.id || isPending) return;

    setIsPending(true);
    setMetaError(null);

    try {
      const res = await fetch(`/api/admin/collections/${initialCollection.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const errorMsg = await readErrorMessage(res, "Unable to delete collection.");
        setMetaError(errorMsg);
        return;
      }
      router.push("/admin/collections");
      router.refresh();
    } catch {
      setMetaError("Network error while deleting collection.");
    } finally {
      setIsPending(false);
    }
  }

  function moveMember(index: number, direction: "up" | "down") {
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= members.length) return;

    const updated = [...members];
    const item = updated[index];
    updated[index] = updated[targetIndex];
    updated[targetIndex] = item;
    setMembers(updated);
    setProductsSuccess(null);
  }

  function removeMember(productId: string) {
    setMembers((current) => current.filter((item) => item.id !== productId));
    setProductsSuccess(null);
  }

  function addMember(product: CollectionMember) {
    if (members.length >= 200) {
      setProductsError("A collection cannot contain more than 200 products.");
      return;
    }
    if (members.some((m) => m.id === product.id)) return;

    setMembers((current) => [...current, product]);
    setProductsError(null);
    setProductsSuccess(null);
  }

  async function handleSearch(event: React.FormEvent) {
    event.preventDefault();
    if (isSearching) return;

    setIsSearching(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim() !== "") {
        params.set("q", searchQuery.trim());
      }
      const res = await fetch(`/api/admin/products?${params.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as Array<{
          id: string;
          name: string;
          slug: string;
          status: "draft" | "published";
          is_disabled: boolean;
        }>;
        const candidateMembers: CollectionMember[] = data.map((p) => ({
          id: p.id,
          name: p.name,
          slug: p.slug,
          status: p.status,
          isDisabled: p.is_disabled,
        }));
        setSearchResults(candidateMembers);
        setSearchDone(true);
      }
    } catch {
      // Keep existing results
    } finally {
      setIsSearching(false);
    }
  }

  async function handleSaveProducts() {
    if (!initialCollection?.id || isSavingProducts) return;

    if (members.length > 200) {
      setProductsError("A collection cannot contain more than 200 products.");
      return;
    }

    setIsSavingProducts(true);
    setProductsError(null);
    setProductsSuccess(null);

    try {
      const res = await fetch(`/api/admin/collections/${initialCollection.id}/products`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productIds: members.map((p) => p.id) }),
      });

      if (!res.ok) {
        const errorMsg = await readErrorMessage(res, "Unable to save collection products.");
        setProductsError(errorMsg);
        return;
      }

      setProductsSuccess("Collection products saved successfully.");
      router.refresh();
    } catch {
      setProductsError("Network error while saving products.");
    } finally {
      setIsSavingProducts(false);
    }
  }

  return (
    <div className="space-y-12">
      {/* Section 1: Details & Metadata */}
      <section className="rounded-lg border bg-card p-6 shadow-sm">
        <form onSubmit={handleMetaSubmit} className="space-y-6">
          <div className="border-b pb-4">
            <h2 className="text-lg font-medium text-foreground">
              {isEditing ? "Collection Details" : "New Collection"}
            </h2>
          </div>

          <div className="grid items-start gap-4 sm:grid-cols-2">
            <FormField label="Name" htmlFor="col-name" required>
              <Input
                id="col-name"
                required
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (!isEditing && slug === "") {
                    setSlug(
                      e.target.value
                        .toLowerCase()
                        .trim()
                        .replace(/[^\w\s-]/g, "")
                        .replace(/[\s_-]+/g, "-")
                        .replace(/^-+|-+$/g, ""),
                    );
                  }
                }}
                disabled={isPending}
              />
            </FormField>

            <FormField
              label="Slug"
              htmlFor="col-slug"
              required
              hint="Used in the collection address."
            >
              <Input
                id="col-slug"
                required
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                disabled={isPending}
                className="font-mono"
              />
            </FormField>
          </div>

          <FormField label="Description" htmlFor="col-desc">
            <Textarea
              id="col-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={isPending}
            />
          </FormField>

          <div className="flex items-start gap-3">
            <input
              type="checkbox"
              id="col-published"
              checked={isPublished}
              onChange={(e) => setIsPublished(e.target.checked)}
              disabled={isPending}
              className="mt-1 size-4 rounded border-input accent-primary"
            />
            <div className="grid gap-1">
              <label htmlFor="col-published" className="text-sm font-medium">
                Published
              </label>
              <p className="text-sm text-muted-foreground">
                Published collections are visible in the storefront.
              </p>
            </div>
          </div>

          {metaError && (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              {metaError}
            </div>
          )}
          {metaSuccess && (
            <div className="rounded-md border border-success-soft-foreground/30 bg-success-soft p-3 text-sm text-success-soft-foreground">
              {metaSuccess}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <Button type="submit" disabled={isPending}>
              {isPending
                ? "Saving..."
                : isEditing
                  ? "Save Details"
                  : "Create Collection"}
            </Button>
          </div>
        </form>
      </section>

      {/* Section 2: Product Membership Editor (Only in Edit mode) */}
      {isEditing && (
        <section className="rounded-lg border bg-card p-6 shadow-sm">
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
              <div>
                <h2 className="text-lg font-medium text-foreground">
                  Collection Products
                </h2>
                <p className="text-sm text-muted-foreground">
                  Order products manually using Up/Down buttons. Changes apply when you click Save Products.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <StatusBadge tone={members.length >= 200 ? "danger" : "neutral"}>
                  {members.length} / 200 products
                </StatusBadge>
                <Button
                  type="button"
                  onClick={handleSaveProducts}
                  disabled={isSavingProducts}
                >
                  {isSavingProducts ? "Saving..." : "Save Products"}
                </Button>
              </div>
            </div>

            {productsError && (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                {productsError}
              </div>
            )}
            {productsSuccess && (
              <div className="rounded-md border border-success-soft-foreground/30 bg-success-soft p-3 text-sm text-success-soft-foreground">
                {productsSuccess}
              </div>
            )}

            {/* Current Members List */}
            {members.length === 0 ? (
              <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                No products in this collection yet.
              </p>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto rounded-lg border">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th scope="col" className="w-16 px-3 py-2 text-center">
                          Order
                        </th>
                        <th scope="col" className="px-4 py-2">
                          Product
                        </th>
                        <th scope="col" className="px-4 py-2">
                          Status
                        </th>
                        <th scope="col" className="w-28 px-4 py-2 text-center">
                          Reorder
                        </th>
                        <th scope="col" className="w-24 px-4 py-2 text-right">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {members.map((member, index) => (
                        <tr key={member.id} className="hover:bg-muted/20">
                          <td className="px-3 py-2 text-center font-mono text-xs text-muted-foreground tabular-nums">
                            {index + 1}
                          </td>
                          <td className="px-4 py-2 font-medium text-foreground">
                            <div>{member.name}</div>
                            <div className="font-mono text-xs text-muted-foreground">
                              {member.slug}
                            </div>
                          </td>
                          <td className="px-4 py-2">
                            <StatusBadge
                              tone={
                                member.status === "published"
                                  ? "success"
                                  : "neutral"
                              }
                            >
                              {member.status === "published"
                                ? "Published"
                                : "Draft"}
                            </StatusBadge>
                            {member.isDisabled && (
                              <span className="ml-2 text-xs text-destructive">
                                Disabled
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2 text-center">
                            <div className="inline-flex gap-1">
                              <Button
                                type="button"
                                variant="outline"
                                size="icon-sm"
                                disabled={index === 0}
                                onClick={() => moveMember(index, "up")}
                                aria-label={`Move ${member.name} up`}
                              >
                                <ArrowUp aria-hidden="true" className="size-4" />
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="icon-sm"
                                disabled={index === members.length - 1}
                                onClick={() => moveMember(index, "down")}
                                aria-label={`Move ${member.name} down`}
                              >
                                <ArrowDown aria-hidden="true" className="size-4" />
                              </Button>
                            </div>
                          </td>
                          <td className="px-4 py-2 text-right">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="text-destructive"
                              onClick={() => removeMember(member.id)}
                              aria-label={`Remove ${member.name}`}
                            >
                              Remove
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <ul className="md:hidden divide-y rounded-lg border">
                  {members.map((member, index) => (
                    <li key={member.id} className="space-y-3 p-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-muted-foreground tabular-nums">
                          {index + 1}
                        </span>
                        <span className="font-medium text-foreground">{member.name}</span>
                        <StatusBadge
                          tone={
                            member.status === "published" ? "success" : "neutral"
                          }
                        >
                          {member.status === "published" ? "Published" : "Draft"}
                        </StatusBadge>
                      </div>
                      <div className="font-mono text-xs text-muted-foreground">
                        {member.slug}
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-sm"
                          disabled={index === 0}
                          onClick={() => moveMember(index, "up")}
                          aria-label={`Move ${member.name} up`}
                        >
                          <ArrowUp aria-hidden="true" className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-sm"
                          disabled={index === members.length - 1}
                          onClick={() => moveMember(index, "down")}
                          aria-label={`Move ${member.name} down`}
                        >
                          <ArrowDown aria-hidden="true" className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="ml-auto text-destructive"
                          onClick={() => removeMember(member.id)}
                          aria-label={`Remove ${member.name}`}
                        >
                          Remove
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {/* Product Picker */}
            <div className="space-y-4 rounded-md border bg-muted/20 p-4">
              <h3 className="text-sm font-medium text-foreground">
                Add Products to Collection
              </h3>
              <form onSubmit={handleSearch} className="flex gap-2">
                <Input
                  type="search"
                  aria-label="Search products by name"
                  placeholder="Search products by name..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                <Button type="submit" variant="outline" disabled={isSearching}>
                  {isSearching ? "Searching..." : "Search"}
                </Button>
              </form>

              {searchDone && (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">
                    Search Results:
                  </div>
                  {searchResults.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No products found matching &ldquo;{searchQuery}&rdquo;.
                    </p>
                  ) : (
                    <ul className="max-h-48 divide-y overflow-y-auto rounded-md border bg-background">
                      {searchResults.map((product) => {
                        const isAlreadyMember = members.some(
                          (m) => m.id === product.id,
                        );
                        return (
                          <li
                            key={product.id}
                            className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                          >
                            <div className="flex flex-wrap items-baseline gap-x-1">
                              <span className="font-medium">{product.name}</span>{" "}
                              <span className="font-mono text-xs text-muted-foreground">
                                {product.slug}
                              </span>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant={isAlreadyMember ? "outline" : "default"}
                              disabled={isAlreadyMember || members.length >= 200}
                              onClick={() => addMember(product)}
                            >
                              {isAlreadyMember ? "Added" : "Add"}
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Section 3: Delete Collection (Only in Edit mode) */}
      {initialCollection && (
        <section className="rounded-lg border border-destructive/40 bg-card p-5 shadow-sm space-y-3">
          <h2 className="text-lg font-semibold">Delete collection</h2>
          <p className="text-sm text-muted-foreground">
            Deleting a collection does not delete its products. This cannot be
            undone.
          </p>
          <Button
            type="button"
            variant="outline"
            className="text-destructive"
            disabled={isPending}
            onClick={() => deleteDialogRef.current?.showModal()}
          >
            Delete collection
          </Button>
          <dialog
            ref={deleteDialogRef}
            aria-labelledby="delete-collection-title"
            className="m-auto w-full max-w-md rounded-xl border bg-background p-6 backdrop:bg-black/40"
            onClick={handleDeleteDialogClick}
          >
            <div className="space-y-2">
              <h2 id="delete-collection-title" className="text-lg font-semibold">
                Delete {initialCollection.name}?
              </h2>
              <p className="text-sm text-muted-foreground">
                This cannot be undone.
              </p>
            </div>
            {metaError !== null && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {metaError}
              </p>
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
                onClick={() => void handleDelete()}
              >
                Delete
              </Button>
            </div>
          </dialog>
        </section>
      )}
    </div>
  );
}
