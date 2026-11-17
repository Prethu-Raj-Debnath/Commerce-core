"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { FormField } from "@/components/admin/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

export type AdminCategoryRow = {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  parentName: string | null;
  productCount: number;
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
    return "Unable to save category.";
  }
  return "Unable to save category.";
}

function RefreshAfterSuccess() {
  const router = useRouter();

  useEffect(() => {
    router.refresh();
  }, [router]);

  return null;
}

function CategoryRow({
  category,
  categories,
  onSuccess,
}: {
  category: AdminCategoryRow;
  categories: AdminCategoryRow[];
  onSuccess: () => void;
}) {
  const [name, setName] = useState(category.name);
  const [slug, setSlug] = useState(category.slug);
  const [parentId, setParentId] = useState(category.parentId ?? "");
  const [isPending, setIsPending] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const nameFieldId = `category-${category.id}-name`;
  const slugFieldId = `category-${category.id}-slug`;
  const parentFieldId = `category-${category.id}-parent`;

  async function update(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) {
      return;
    }

    setIsPending(true);
    setRowError(null);
    setSaved(false);
    try {
      const response = await fetch(`/api/admin/categories/${category.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, slug, parentId: parentId || null }),
      });
      if (!response.ok) {
        setRowError(await readErrorMessage(response));
        return;
      }
      setSaved(true);
      onSuccess();
    } catch {
      setRowError("Unable to save category.");
    } finally {
      setIsPending(false);
    }
  }

  async function remove() {
    if (isPending) {
      return;
    }

    setIsPending(true);
    setRowError(null);
    setSaved(false);
    try {
      const response = await fetch(`/api/admin/categories/${category.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        setRowError(await readErrorMessage(response));
        return;
      }
      onSuccess();
    } catch {
      setRowError("Unable to delete category.");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <form
      onSubmit={update}
      className="grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_14rem_5rem_12rem] md:items-center"
    >
      <div className="grid gap-1">
        <label
          htmlFor={nameFieldId}
          className="text-xs text-muted-foreground md:sr-only"
        >
          Name
        </label>
        <Input
          id={nameFieldId}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setSaved(false);
          }}
          disabled={isPending}
        />
      </div>
      <div className="grid gap-1">
        <label
          htmlFor={slugFieldId}
          className="text-xs text-muted-foreground md:sr-only"
        >
          Slug
        </label>
        <Input
          id={slugFieldId}
          className="font-mono"
          value={slug}
          onChange={(event) => {
            setSlug(event.target.value);
            setSaved(false);
          }}
          disabled={isPending}
        />
      </div>
      <div className="grid gap-1">
        <label
          htmlFor={parentFieldId}
          className="text-xs text-muted-foreground md:sr-only"
        >
          Parent
        </label>
        <NativeSelect
          id={parentFieldId}
          value={parentId}
          onChange={(event) => {
            setParentId(event.target.value);
            setSaved(false);
          }}
          disabled={isPending}
        >
          <option value="">None (Top-level)</option>
          {categories
            .filter((candidate) => candidate.id !== category.id)
            .map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.name}
              </option>
            ))}
        </NativeSelect>
      </div>
      <div className="text-sm tabular-nums md:text-right">
        <span className="md:hidden text-muted-foreground">Products: </span>
        {category.productCount}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {confirmingDelete ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium">
              Delete {category.name}?
              {category.productCount > 0
                ? ` It is used by ${category.productCount} product${
                    category.productCount === 1 ? "" : "s"
                  }.`
                : ""}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isPending}
                onClick={() => setConfirmingDelete(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={isPending}
                onClick={() => void remove()}
              >
                Delete
              </Button>
            </div>
          </div>
        ) : (
          <>
            <Button type="submit" disabled={isPending}>
              Save
            </Button>
            <Button
              type="button"
              variant="outline"
              className="text-destructive"
              disabled={isPending}
              onClick={() => setConfirmingDelete(true)}
            >
              Delete
            </Button>
          </>
        )}
      </div>
      {rowError !== null && (
        <p role="alert" className="text-sm text-destructive md:col-span-full">
          {rowError}
        </p>
      )}
      {saved && (
        <p
          role="status"
          className="text-sm text-success-soft-foreground md:col-span-full"
        >
          Saved
        </p>
      )}
    </form>
  );
}

export function CategoryManager({
  categories,
}: {
  categories: AdminCategoryRow[];
}) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [parentId, setParentId] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  function refresh() {
    setRefreshKey((key) => key + 1);
  }

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isCreating) {
      return;
    }

    setIsCreating(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, slug, parentId: parentId || null }),
      });
      if (!response.ok) {
        setError(await readErrorMessage(response));
        return;
      }

      setName("");
      setSlug("");
      setParentId("");
      refresh();
    } catch {
      setError("Unable to create category.");
    } finally {
      setIsCreating(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-lg border bg-card p-4 shadow-sm">
        <h2 className="text-lg font-semibold tracking-tight">Create Category</h2>
        <form
          onSubmit={create}
          className="mt-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_14rem_auto] md:items-end"
        >
          <FormField label="Name" htmlFor="category-name" required>
            <Input
              id="category-name"
              name="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              disabled={isCreating}
            />
          </FormField>
          <FormField label="Slug" htmlFor="category-slug" required>
            <Input
              id="category-slug"
              name="slug"
              value={slug}
              onChange={(event) => setSlug(event.target.value)}
              required
              disabled={isCreating}
            />
          </FormField>
          <FormField label="Parent" htmlFor="category-parent">
            <NativeSelect
              id="category-parent"
              value={parentId}
              onChange={(event) => setParentId(event.target.value)}
              disabled={isCreating}
            >
              <option value="">None (Top-level)</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <Button type="submit" disabled={isCreating}>
            Create Category
          </Button>
        </form>
        {error !== null && (
          <p
            role="alert"
            className="mt-3 rounded-md bg-destructive/10 p-3 text-sm text-destructive"
          >
            {error}
          </p>
        )}
      </section>

      {categories.length === 0 ? (
        <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
          No categories yet. Create your first one above.
        </p>
      ) : (
        <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
          <div
            aria-hidden="true"
            className="hidden border-b bg-muted/50 px-4 py-3 text-xs font-medium uppercase tracking-wide text-muted-foreground md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_14rem_5rem_12rem] md:gap-3"
          >
            <span>Name</span>
            <span>Slug</span>
            <span>Parent</span>
            <span className="text-right">Products</span>
            <span>Actions</span>
          </div>
          <div className="divide-y">
            {categories.map((category) => (
              <CategoryRow
                key={category.id}
                category={category}
                categories={categories}
                onSuccess={refresh}
              />
            ))}
          </div>
        </div>
      )}
      {refreshKey > 0 && <RefreshAfterSuccess key={refreshKey} />}
    </div>
  );
}
