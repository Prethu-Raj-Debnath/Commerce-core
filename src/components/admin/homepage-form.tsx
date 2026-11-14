"use client";

import Image from "next/image";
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

const MAX_HERO_IMAGE_BYTES = 8 * 1024 * 1024;
const HERO_IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/avif";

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

  // Hero background image. `heroImageTouched` lets an untouched form omit the
  // key entirely, while an explicit removal sends null.
  const [heroImage, setHeroImage] = useState<{
    publicId: string;
    url: string;
  } | null>(initialData.hero.heroImage);
  const [heroImageTouched, setHeroImageTouched] = useState(false);
  const [heroImageUrl, setHeroImageUrl] = useState("");
  const [imageAction, setImageAction] = useState<"upload" | "import" | null>(
    null,
  );
  const [imageError, setImageError] = useState<string | null>(null);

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

  async function uploadHeroImage(
    event: React.ChangeEvent<HTMLInputElement>,
  ) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;

    setImageError(null);

    if (file.size > MAX_HERO_IMAGE_BYTES) {
      setImageError("Image exceeds the 8 MB limit.");
      input.value = "";
      return;
    }

    setImageAction("upload");
    try {
      const signatureResponse = await fetch("/api/admin/uploads/signature", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: "homepage-hero" }),
      });
      if (!signatureResponse.ok) {
        throw new Error(
          await readErrorMessage(
            signatureResponse,
            "Unable to prepare image upload.",
          ),
        );
      }

      const signature: unknown = await signatureResponse.json();
      if (
        !isRecord(signature) ||
        typeof signature.cloudName !== "string" ||
        typeof signature.apiKey !== "string" ||
        typeof signature.signature !== "string" ||
        typeof signature.folder !== "string" ||
        typeof signature.timestamp !== "number"
      ) {
        throw new Error("Unable to prepare image upload.");
      }

      const body = new FormData();
      body.set("file", file);
      body.set("api_key", signature.apiKey);
      body.set("timestamp", String(signature.timestamp));
      body.set("signature", signature.signature);
      body.set("folder", signature.folder);

      const cloudinaryResponse = await fetch(
        `https://api.cloudinary.com/v1_1/${signature.cloudName}/image/upload`,
        { method: "POST", body },
      );
      const uploaded: unknown = await cloudinaryResponse.json();
      if (
        !cloudinaryResponse.ok ||
        !isRecord(uploaded) ||
        typeof uploaded.public_id !== "string" ||
        typeof uploaded.secure_url !== "string"
      ) {
        throw new Error("Image upload failed.");
      }

      setHeroImage({
        publicId: uploaded.public_id,
        url: uploaded.secure_url,
      });
      setHeroImageTouched(true);
    } catch (caught) {
      setImageError(
        caught instanceof Error ? caught.message : "Image upload failed.",
      );
    } finally {
      input.value = "";
      setImageAction(null);
    }
  }

  async function importHeroImage() {
    const trimmed = heroImageUrl.trim();
    if (!trimmed) {
      setImageError("Enter an image URL to import.");
      return;
    }
    if (trimmed.length > 2048) {
      setImageError("Image URL must be at most 2048 characters.");
      return;
    }

    setImageError(null);
    setImageAction("import");
    try {
      const response = await fetch("/api/admin/uploads/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed, target: "homepage-hero" }),
      });
      if (!response.ok) {
        throw new Error(
          await readErrorMessage(
            response,
            "That link couldn't be imported as an image.",
          ),
        );
      }

      const imported: unknown = await response.json();
      if (
        !isRecord(imported) ||
        typeof imported.publicId !== "string" ||
        typeof imported.url !== "string"
      ) {
        throw new Error("Unable to import that image.");
      }

      setHeroImage({ publicId: imported.publicId, url: imported.url });
      setHeroImageTouched(true);
      setHeroImageUrl("");
    } catch (caught) {
      setImageError(
        caught instanceof Error ? caught.message : "Image import failed.",
      );
    } finally {
      setImageAction(null);
    }
  }

  function removeHeroImage() {
    setHeroImage(null);
    setHeroImageTouched(true);
    setImageError(null);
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
      ...(heroImageTouched ? { heroImage } : {}),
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

          <div className="space-y-3 border-t pt-4">
            <div className="space-y-1">
              <h3 className="text-sm font-medium">Background image</h3>
              <p className="text-xs text-muted-foreground">
                Wide landscape photos work best (about 1600x700 px or larger,
                under 8 MB). Your heading sits on a dark overlay so most photos
                stay readable.
              </p>
            </div>

            <div className="relative aspect-[16/6] w-full overflow-hidden rounded-lg border bg-muted">
              {heroImage ? (
                <>
                  <Image
                    src={heroImage.url}
                    alt=""
                    fill
                    sizes="(min-width: 1024px) 720px, 100vw"
                    className="object-cover"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/45 to-black/10"
                  />
                  <p className="absolute inset-x-0 bottom-0 p-4 text-lg font-semibold text-white">
                    {heading.trim() || "Your heading"}
                  </p>
                </>
              ) : (
                <p className="flex h-full items-center justify-center px-4 text-center text-sm text-muted-foreground">
                  No image: the hero uses the theme color.
                </p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="hero-image-upload">Upload image</Label>
                <input
                  id="hero-image-upload"
                  type="file"
                  accept={HERO_IMAGE_ACCEPT}
                  onChange={(event) => void uploadHeroImage(event)}
                  disabled={isSaving || imageAction !== null}
                  className="block w-full text-sm"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="hero-image-url">Use an image link</Label>
                <div className="flex gap-2">
                  <Input
                    id="hero-image-url"
                    type="url"
                    value={heroImageUrl}
                    onChange={(event) => setHeroImageUrl(event.target.value)}
                    placeholder="https://example.com/hero.jpg"
                    disabled={isSaving || imageAction !== null}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void importHeroImage()}
                    disabled={
                      isSaving ||
                      imageAction !== null ||
                      heroImageUrl.trim().length === 0
                    }
                  >
                    {imageAction === "import" ? "Importing..." : "Import"}
                  </Button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {heroImage && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={removeHeroImage}
                  disabled={isSaving || imageAction !== null}
                >
                  Remove image
                </Button>
              )}
              {imageAction === "upload" && (
                <span className="text-xs text-muted-foreground">
                  Uploading...
                </span>
              )}
            </div>

            {imageError && (
              <div
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
              >
                {imageError}
              </div>
            )}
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
