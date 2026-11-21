import { describe, expect, it } from "vitest";

import {
  buildPublicId,
  DEV_HERO_PUBLIC_ID,
  HERO_PUBLIC_ID,
  heroPublicIdFor,
  isImageFile,
  manifestFilenameFor,
  mergeManifest,
  sortImageFiles,
  type Manifest,
  type ManifestImage,
} from "../../../scripts/image-manifest";

function makeEntry(
  slug: string,
  order: number,
  sha256 = "abc123",
): ManifestImage {
  return {
    slug,
    order,
    publicId: buildPublicId(slug, order),
    url: `https://res.cloudinary.com/demo/image/upload/${buildPublicId(slug, order)}.jpg`,
    width: 1200,
    height: 1200,
    format: "jpg",
    bytes: 150_000,
    sha256,
  };
}

describe("image-manifest helpers", () => {
  it("detects supported image extensions case-insensitively", () => {
    expect(isImageFile("1.jpg")).toBe(true);
    expect(isImageFile("2.JPEG")).toBe(true);
    expect(isImageFile("3.png")).toBe(true);
    expect(isImageFile("4.webp")).toBe(true);
    expect(isImageFile("notes.txt")).toBe(false);
    expect(isImageFile(".DS_Store")).toBe(false);
  });

  it("sorts image files numerically by leading number before alphabetical", () => {
    expect(
      sortImageFiles(["10.png", "2.jpg", "1.png", "z.webp", "a.jpg", "readme.md"]),
    ).toEqual(["1.png", "2.jpg", "10.png", "a.jpg", "z.webp"]);
  });

  it("builds deterministic Cloudinary public IDs for prod and dev", () => {
    expect(buildPublicId("bolt-buddy", 1)).toBe("commerce-core/seed/bolt-buddy/1");
    expect(buildPublicId("bolt-buddy", 1, "dev")).toBe("commerce-core/seed-dev/bolt-buddy/1");
    expect(HERO_PUBLIC_ID).toBe("commerce-core/homepage/seed-hero");
    expect(heroPublicIdFor("prod")).toBe(HERO_PUBLIC_ID);
    expect(heroPublicIdFor("dev")).toBe(DEV_HERO_PUBLIC_ID);
    expect(manifestFilenameFor("prod")).toBe("image-manifest.json");
    expect(manifestFilenameFor("dev")).toBe("image-manifest.dev.json");
  });

  it("merges manifest entries, keeping untouched ones, replacing matches, and sorting", () => {
    const previous: Manifest = {
      version: 1,
      generatedAt: "2026-01-01T00:00:00.000Z",
      images: [
        makeEntry("lumen-x1", 2, "old-lumen-2"),
        makeEntry("bolt-buddy", 1, "keep-bolt-1"),
      ],
      hero: null,
    };

    const uploaded: ManifestImage[] = [
      makeEntry("lumen-x1", 2, "new-lumen-2"),
      makeEntry("lumen-x1", 1, "new-lumen-1"),
      makeEntry("aero-gaming-16", 1, "new-aero-1"),
    ];

    const merged = mergeManifest(
      previous,
      uploaded,
      null,
      "2026-01-02T00:00:00.000Z",
    );

    expect(merged.version).toBe(1);
    expect(merged.generatedAt).toBe("2026-01-02T00:00:00.000Z");
    expect(merged.images.map((i) => `${i.slug}:${i.order}:${i.sha256}`)).toEqual([
      "aero-gaming-16:1:new-aero-1",
      "bolt-buddy:1:keep-bolt-1",
      "lumen-x1:1:new-lumen-1",
      "lumen-x1:2:new-lumen-2",
    ]);
  });
});
