"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { HomepageContentAdmin } from "@/modules/content/services/homepage-service";

export type AdminCollectionOption = {
  id: string;
  name: string;
  slug: string;
  is_published: boolean;
};

type HomepageFormProps = {
  initialData: HomepageContentAdmin;
  availableCollections: AdminCollectionOption[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function readErrorMessage(
  response: Response,
  defaultMessage: string,
): Promise<string> {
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

export function HomepageForm({
  initialData,
  availableCollections,
}: HomepageFormProps) {
  const [heading, setHeading] = useState(initialData.hero.heading);
  const [subheading, setSubheading] = useState(
    initialData.hero.subheading ?? "",
  );
  const [ctaLabel, setCtaLabel] = useState(initialData.hero.ctaLabel ?? "");
  const [ctaHref, setCtaHref] = useState(initialData.hero.ctaHref ?? "");

  // Featured collections
  const [selectedCollections, setSelectedCollections] = useState<
    Array<{
      id: string;
      name: string;
      slug: string;
      isPublished: boolean;
    }>
  >(
    initialData.featuredCollections.map((fc) => ({
      id: fc.id,
      name: fc.name,
      slug: fc.slug,
      isPublished: fc.isPublished,
    })),
  );

  const [selectedToAdd, setSelectedToAdd] = useState<string>("");
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Unselected collections for the dropdown
  const unselectedCollections = availableCollections.filter(
    (c) => !selectedCollections.some((sc) => sc.id === c.id),
  );

  function handleAddCollection() {
    if (!selectedToAdd || selectedCollections.length >= 4) return;
    const found = availableCollections.find((c) => c.id === selectedToAdd);
    if (!found) return;

    setSelectedCollections((prev) => [
      ...prev,
      {
        id: found.id,
        name: found.name,
        slug: found.slug,
        isPublished: found.is_published,
      },
    ]);
    setSelectedToAdd("");
  }

  function handleRemoveCollection(id: string) {
    setSelectedCollections((prev) => prev.filter((c) => c.id !== id));
  }

  function handleMove(index: number, direction: "up" | "down") {
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= selectedCollections.length) return;

    const next = [...selectedCollections];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    setSelectedCollections(next);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving) return;

    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    const trimmedHeading = heading.trim();
    const trimmedSubheading = subheading.trim();
    const trimmedCtaLabel = ctaLabel.trim();
    const trimmedCtaHref = ctaHref.trim();

    const payload = {
      heading: trimmedHeading,
      subheading: trimmedSubheading.length > 0 ? trimmedSubheading : null,
      ctaLabel: trimmedCtaLabel.length > 0 ? trimmedCtaLabel : null,
      ctaHref: trimmedCtaHref.length > 0 ? trimmedCtaHref : null,
      collectionIds: selectedCollections.map((c) => c.id),
    };

    try {
      const res = await fetch("/api/admin/homepage", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const error = await readErrorMessage(
          res,
          "Failed to save homepage content.",
        );
        setErrorMessage(error);
        return;
      }

      setSuccessMessage("Homepage content saved successfully.");
    } catch {
      setErrorMessage("Network error while saving homepage content.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      {errorMessage && (
        <div
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
        >
          {errorMessage}
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-700"
        >
          {successMessage}
        </div>
      )}

      {/* Hero Configuration Card */}
      <Card>
        <CardHeader>
          <CardTitle>Hero Section</CardTitle>
          <CardDescription>
            Configure the main banner copy and optional call-to-action button.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="hero-heading">Heading *</Label>
              <span className="text-xs text-muted-foreground">
                {heading.length} / 120
              </span>
            </div>
            <Input
              id="hero-heading"
              value={heading}
              onChange={(e) => setHeading(e.target.value)}
              maxLength={120}
              required
              placeholder="e.g. Commerce-Core"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="hero-subheading">Subheading</Label>
              <span className="text-xs text-muted-foreground">
                {subheading.length} / 300
              </span>
            </div>
            <textarea
              id="hero-subheading"
              value={subheading}
              onChange={(e) => setSubheading(e.target.value)}
              maxLength={300}
              rows={3}
              className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              placeholder="A brief description of your store..."
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="cta-label">CTA Label</Label>
                <span className="text-xs text-muted-foreground">
                  {ctaLabel.length} / 40
                </span>
              </div>
              <Input
                id="cta-label"
                value={ctaLabel}
                onChange={(e) => setCtaLabel(e.target.value)}
                maxLength={40}
                placeholder="e.g. Shop New Arrivals"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="cta-href">CTA Link</Label>
              <Input
                id="cta-href"
                value={ctaHref}
                onChange={(e) => setCtaHref(e.target.value)}
                placeholder="e.g. /collections/summer or https://..."
              />
              <p className="text-xs text-muted-foreground">
                Must be a relative path starting with &apos;/&apos; or an https:// URL.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Featured Collections Card */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Featured Collections</CardTitle>
              <CardDescription>
                Choose up to 4 collections to highlight on the storefront.
              </CardDescription>
            </div>
            <div className="rounded-full bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground">
              {selectedCollections.length} / 4
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Add Collection Selector */}
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[200px] space-y-2">
              <Label htmlFor="add-collection">Add Collection</Label>
              <select
                id="add-collection"
                value={selectedToAdd}
                onChange={(e) => setSelectedToAdd(e.target.value)}
                disabled={
                  selectedCollections.length >= 4 ||
                  unselectedCollections.length === 0
                }
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              >
                <option value="">
                  {selectedCollections.length >= 4
                    ? "Maximum 4 collections reached"
                    : unselectedCollections.length === 0
                      ? "No more collections available"
                      : "Select a collection to add..."}
                </option>
                {unselectedCollections.map((col) => (
                  <option key={col.id} value={col.id}>
                    {col.name} ({col.slug}){!col.is_published ? " [Draft]" : ""}
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={handleAddCollection}
              disabled={
                !selectedToAdd ||
                selectedCollections.length >= 4
              }
            >
              Add
            </Button>
          </div>

          {/* Table of Selected Collections */}
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="w-16 px-3 py-2 text-center">
                    Order
                  </th>
                  <th scope="col" className="px-4 py-2">
                    Collection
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
                {selectedCollections.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-8 text-center text-sm text-muted-foreground"
                    >
                      No collections featured yet. Select a collection above to feature it.
                    </td>
                  </tr>
                ) : (
                  selectedCollections.map((col, index) => (
                    <tr key={col.id} className="hover:bg-muted/20">
                      <td className="px-3 py-2 text-center font-mono text-xs text-muted-foreground tabular-nums">
                        {index + 1}
                      </td>
                      <td className="px-4 py-2 font-medium text-foreground">
                        <div>{col.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">
                          {col.slug}
                        </div>
                      </td>
                      <td className="px-4 py-2">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                            col.isPublished
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {col.isPublished ? "Published" : "Not published"}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-center">
                        <div className="inline-flex gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={index === 0}
                            onClick={() => handleMove(index, "up")}
                            aria-label={`Move ${col.name} up`}
                            className="h-7 w-7 p-0"
                          >
                            ↑
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={index === selectedCollections.length - 1}
                            onClick={() => handleMove(index, "down")}
                            aria-label={`Move ${col.name} down`}
                            className="h-7 w-7 p-0"
                          >
                            ↓
                          </Button>
                        </div>
                      </td>
                      <td className="px-4 py-2 text-right">
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          onClick={() => handleRemoveCollection(col.id)}
                          aria-label={`Remove ${col.name}`}
                          className="h-7 px-2 text-xs"
                        >
                          Remove
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" disabled={isSaving}>
          {isSaving ? "Saving..." : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
