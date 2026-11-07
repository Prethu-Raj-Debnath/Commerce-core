"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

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

function ParentSelect({
  categories,
  value,
  onChange,
  excludeId,
}: {
  categories: AdminCategoryRow[];
  value: string;
  onChange: (value: string) => void;
  excludeId?: string;
}) {
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-9 rounded-md border bg-background px-2 text-sm"
      aria-label="Parent Category"
    >
      <option value="">None (Top-level)</option>
      {categories
        .filter((category) => category.id !== excludeId)
        .map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
    </select>
  );
}

function CategoryRow({
  category,
  categories,
  onSuccess,
  onError,
}: {
  category: AdminCategoryRow;
  categories: AdminCategoryRow[];
  onSuccess: () => void;
  onError: (message: string) => void;
}) {
  const [name, setName] = useState(category.name);
  const [slug, setSlug] = useState(category.slug);
  const [parentId, setParentId] = useState(category.parentId ?? "");
  const [isPending, setIsPending] = useState(false);

  async function update(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) {
      return;
    }

    setIsPending(true);
    try {
      const response = await fetch(`/api/admin/categories/${category.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, slug, parentId: parentId || null }),
      });
      if (!response.ok) {
        onError(await readErrorMessage(response));
        return;
      }
      onSuccess();
    } catch {
      onError("Unable to save category.");
    } finally {
      setIsPending(false);
    }
  }

  async function remove() {
    if (isPending) {
      return;
    }

    setIsPending(true);
    try {
      const response = await fetch(`/api/admin/categories/${category.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        onError(await readErrorMessage(response));
        return;
      }
      onSuccess();
    } catch {
      onError("Unable to delete category.");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <tr>
      <td className="px-4 py-3">
        <input
          aria-label={`Name for ${category.name}`}
          value={name}
          onChange={(event) => setName(event.target.value)}
          disabled={isPending}
          className="h-9 w-full rounded-md border bg-background px-2 text-sm"
        />
      </td>
      <td className="px-4 py-3">
        <input
          aria-label={`Slug for ${category.name}`}
          value={slug}
          onChange={(event) => setSlug(event.target.value)}
          disabled={isPending}
          className="h-9 w-full rounded-md border bg-background px-2 font-mono text-sm"
        />
      </td>
      <td className="px-4 py-3">
        <ParentSelect
          categories={categories}
          value={parentId}
          onChange={setParentId}
          excludeId={category.id}
        />
      </td>
      <td className="px-4 py-3 text-right tabular-nums">
        {category.productCount}
      </td>
      <td className="px-4 py-3">
        <div className="flex gap-2">
          <form onSubmit={update}>
            <Button type="submit" size="sm" disabled={isPending}>
              Save
            </Button>
          </form>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={isPending}
            onClick={remove}
          >
            Delete
          </Button>
        </div>
      </td>
    </tr>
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
        <form onSubmit={create} className="mt-4 grid gap-3 md:grid-cols-4">
          <input
            name="name"
            aria-label="Name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name"
            required
            disabled={isCreating}
            className="h-9 rounded-md border bg-background px-2 text-sm"
          />
          <input
            name="slug"
            aria-label="Slug"
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            placeholder="slug"
            required
            disabled={isCreating}
            className="h-9 rounded-md border bg-background px-2 text-sm"
          />
          <ParentSelect
            categories={categories}
            value={parentId}
            onChange={setParentId}
          />
          <Button type="submit" disabled={isCreating}>
            Create Category
          </Button>
        </form>
      </section>

      {error !== null && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Name</th>
              <th scope="col" className="px-4 py-3 font-medium">Slug</th>
              <th scope="col" className="px-4 py-3 font-medium">Parent</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Products</th>
              <th scope="col" className="px-4 py-3 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {categories.map((category) => (
              <CategoryRow
                key={category.id}
                category={category}
                categories={categories}
                onSuccess={refresh}
                onError={setError}
              />
            ))}
          </tbody>
        </table>
      </div>
      {refreshKey > 0 && <RefreshAfterSuccess key={refreshKey} />}
    </div>
  );
}
