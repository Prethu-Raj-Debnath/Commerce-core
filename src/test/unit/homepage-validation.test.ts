import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  isValidCtaHref,
  updateHomepageSchema,
} from "@/modules/content/validation";

describe("isValidCtaHref", () => {
  it("accepts valid relative paths starting with single '/'", () => {
    expect(isValidCtaHref("/")).toBe(true);
    expect(isValidCtaHref("/products")).toBe(true);
    expect(isValidCtaHref("/collections/summer-picks")).toBe(true);
    expect(isValidCtaHref("/products?sort=featured&minPrice=1000#items")).toBe(
      true,
    );
  });

  it("accepts valid https:// URLs", () => {
    expect(isValidCtaHref("https://example.com")).toBe(true);
    expect(isValidCtaHref("https://shop.example.com/featured")).toBe(true);
    expect(isValidCtaHref("https://example.com/store?sale=true#promo")).toBe(
      true,
    );
  });

  it("rejects http:// URLs", () => {
    expect(isValidCtaHref("http://example.com")).toBe(false);
    expect(isValidCtaHref("http://example.com/products")).toBe(false);
  });

  it("rejects javascript: and data: schemes", () => {
    expect(isValidCtaHref("javascript:alert(1)")).toBe(false);
    expect(isValidCtaHref("javascript:void(0)")).toBe(false);
    expect(isValidCtaHref("data:text/html,<script>alert(1)</script>")).toBe(
      false,
    );
  });

  it("rejects protocol-relative and backslash evasions", () => {
    expect(isValidCtaHref("//evil.com")).toBe(false);
    expect(isValidCtaHref("///evil.com")).toBe(false);
    expect(isValidCtaHref("/\\evil.com")).toBe(false);
    expect(isValidCtaHref("\\evil.com")).toBe(false);
    expect(isValidCtaHref("\\/evil.com")).toBe(false);
  });

  it("rejects strings containing whitespace", () => {
    expect(isValidCtaHref(" /products")).toBe(false);
    expect(isValidCtaHref("/products ")).toBe(false);
    expect(isValidCtaHref("/prod ucts")).toBe(false);
    expect(isValidCtaHref("https://example.com/prod ucts")).toBe(false);
    expect(isValidCtaHref(" ")).toBe(false);
  });

  it("rejects strings containing control characters", () => {
    expect(isValidCtaHref("/\t/evil.com")).toBe(false);
    expect(isValidCtaHref("/\n/evil.com")).toBe(false);
    expect(isValidCtaHref("/\r/evil.com")).toBe(false);
    expect(isValidCtaHref("/\0/evil.com")).toBe(false);
  });

  it("rejects relative paths missing leading slash", () => {
    expect(isValidCtaHref("products")).toBe(false);
    expect(isValidCtaHref("collections/summer")).toBe(false);
  });

  it("rejects mailto and other schemes", () => {
    expect(isValidCtaHref("mailto:store@example.com")).toBe(false);
    expect(isValidCtaHref("tel:+1234567890")).toBe(false);
  });
});

describe("updateHomepageSchema", () => {
  const validUuid1 = "11111111-1111-4111-8111-111111111111";
  const validUuid2 = "22222222-2222-4222-8222-222222222222";
  const validUuid3 = "33333333-3333-4333-8333-333333333333";
  const validUuid4 = "44444444-4444-4444-8444-444444444444";
  const validUuid5 = "55555555-5555-4555-8555-555555555555";

  it("validates heading lengths (1-120 chars, trimmed)", () => {
    // Valid heading
    const res1 = updateHomepageSchema.safeParse({ heading: "Welcome" });
    expect(res1.success).toBe(true);

    // Trimmed whitespace
    const resTrim = updateHomepageSchema.safeParse({ heading: "   Welcome   " });
    expect(resTrim.success).toBe(true);
    if (resTrim.success) {
      expect(resTrim.data.heading).toBe("Welcome");
    }

    // Empty or only whitespace fails
    expect(updateHomepageSchema.safeParse({ heading: "" }).success).toBe(false);
    expect(updateHomepageSchema.safeParse({ heading: "   " }).success).toBe(
      false,
    );

    // Max 120 chars
    const exactly120 = "a".repeat(120);
    expect(updateHomepageSchema.safeParse({ heading: exactly120 }).success).toBe(
      true,
    );

    const tooLong121 = "a".repeat(121);
    expect(updateHomepageSchema.safeParse({ heading: tooLong121 }).success).toBe(
      false,
    );
  });

  it("validates subheading lengths (0-300 chars, nullable/optional)", () => {
    // null or undefined
    expect(
      updateHomepageSchema.safeParse({ heading: "Valid", subheading: null })
        .success,
    ).toBe(true);
    expect(
      updateHomepageSchema.safeParse({ heading: "Valid" }).success,
    ).toBe(true);

    // Empty string normalizes to null
    const resEmpty = updateHomepageSchema.safeParse({
      heading: "Valid",
      subheading: "",
    });
    expect(resEmpty.success).toBe(true);
    if (resEmpty.success) {
      expect(resEmpty.data.subheading).toBeNull();
    }

    // Max 300 chars
    const exactly300 = "b".repeat(300);
    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        subheading: exactly300,
      }).success,
    ).toBe(true);

    const tooLong301 = "b".repeat(301);
    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        subheading: tooLong301,
      }).success,
    ).toBe(false);
  });

  it("validates CTA label length (1-40 chars)", () => {
    // Valid label with valid href
    const resValid = updateHomepageSchema.safeParse({
      heading: "Valid",
      ctaLabel: "Shop",
      ctaHref: "/products",
    });
    expect(resValid.success).toBe(true);

    // 40 chars
    const exactly40 = "c".repeat(40);
    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        ctaLabel: exactly40,
        ctaHref: "/products",
      }).success,
    ).toBe(true);

    // 41 chars
    const tooLong41 = "c".repeat(41);
    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        ctaLabel: tooLong41,
        ctaHref: "/products",
      }).success,
    ).toBe(false);
  });

  it("enforces CTA label and href pairing (both set or both empty)", () => {
    // Both null -> valid
    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        ctaLabel: null,
        ctaHref: null,
      }).success,
    ).toBe(true);

    // Both omitted -> valid
    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
      }).success,
    ).toBe(true);

    // Both empty string -> valid (both normalize to null)
    const resEmptyBoth = updateHomepageSchema.safeParse({
      heading: "Valid",
      ctaLabel: "",
      ctaHref: "",
    });
    expect(resEmptyBoth.success).toBe(true);
    if (resEmptyBoth.success) {
      expect(resEmptyBoth.data.ctaLabel).toBeNull();
      expect(resEmptyBoth.data.ctaHref).toBeNull();
    }

    // Label set, href null -> invalid
    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        ctaLabel: "Shop",
        ctaHref: null,
      }).success,
    ).toBe(false);

    // Label set, href empty -> invalid
    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        ctaLabel: "Shop",
        ctaHref: "",
      }).success,
    ).toBe(false);

    // Href set, label null -> invalid
    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        ctaLabel: null,
        ctaHref: "/products",
      }).success,
    ).toBe(false);

    // Href set, label empty -> invalid
    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        ctaLabel: "",
        ctaHref: "/products",
      }).success,
    ).toBe(false);

    // Both set with valid relative href -> valid
    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        ctaLabel: "Shop Now",
        ctaHref: "/products",
      }).success,
    ).toBe(true);

    // Both set with valid https:// href -> valid
    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        ctaLabel: "Visit Partner",
        ctaHref: "https://example.com",
      }).success,
    ).toBe(true);

    // Both set with unsafe href -> invalid
    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        ctaLabel: "Dangerous",
        ctaHref: "javascript:alert(1)",
      }).success,
    ).toBe(false);

    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        ctaLabel: "Insecure",
        ctaHref: "http://insecure.com",
      }).success,
    ).toBe(false);

    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        ctaLabel: "Escape",
        ctaHref: "//evil.com",
      }).success,
    ).toBe(false);
  });

  it("enforces max 4 collections and rejects duplicates", () => {
    // 0 to 4 collections -> valid
    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        collectionIds: [],
      }).success,
    ).toBe(true);

    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        collectionIds: [validUuid1, validUuid2, validUuid3, validUuid4],
      }).success,
    ).toBe(true);

    // 5 collections -> invalid
    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        collectionIds: [
          validUuid1,
          validUuid2,
          validUuid3,
          validUuid4,
          validUuid5,
        ],
      }).success,
    ).toBe(false);

    // Duplicates -> invalid
    expect(
      updateHomepageSchema.safeParse({
        heading: "Valid",
        collectionIds: [validUuid1, validUuid1],
      }).success,
    ).toBe(false);
  });

  it("enforces camelCase API contract (heading, subheading, ctaLabel, ctaHref, collectionIds)", () => {
    const res = updateHomepageSchema.safeParse({
      heading: "CamelCase Heading",
      subheading: "CamelCase Subheading",
      ctaLabel: "CamelCase CTA",
      ctaHref: "/camel-case",
      collectionIds: [validUuid1],
    });

    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.heading).toBe("CamelCase Heading");
      expect(res.data.subheading).toBe("CamelCase Subheading");
      expect(res.data.ctaLabel).toBe("CamelCase CTA");
      expect(res.data.ctaHref).toBe("/camel-case");
      expect(res.data.collectionIds).toEqual([validUuid1]);
    }

    // snake_case aliases are not recognized as required heading
    const snakeRes = updateHomepageSchema.safeParse({
      hero_heading: "Preprocessed Heading",
    });
    expect(snakeRes.success).toBe(false);
  });
});

describe("updateHomepageSchema heroImage", () => {
  const cloudName = "test-cloud";
  const originalCloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const validHeroImage = {
    publicId: "commerce-core/homepage/hero-banner",
    url: `https://res.cloudinary.com/${cloudName}/image/upload/v1/hero-banner.jpg`,
  };

  beforeEach(() => {
    process.env.CLOUDINARY_CLOUD_NAME = cloudName;
  });

  afterEach(() => {
    if (originalCloudName === undefined) {
      delete process.env.CLOUDINARY_CLOUD_NAME;
    } else {
      process.env.CLOUDINARY_CLOUD_NAME = originalCloudName;
    }
  });

  it("accepts a valid Cloudinary hero image", () => {
    const res = updateHomepageSchema.safeParse({
      heading: "Hero",
      heroImage: validHeroImage,
    });

    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.heroImage).toEqual(validHeroImage);
    }
  });

  it("accepts null and omitted hero images", () => {
    expect(
      updateHomepageSchema.safeParse({ heading: "Hero", heroImage: null })
        .success,
    ).toBe(true);
    expect(
      updateHomepageSchema.safeParse({ heading: "Hero" }).success,
    ).toBe(true);
  });

  it("rejects images hosted outside Cloudinary", () => {
    expect(
      updateHomepageSchema.safeParse({
        heading: "Hero",
        heroImage: {
          publicId: validHeroImage.publicId,
          url: "https://images.example.com/hero.jpg",
        },
      }).success,
    ).toBe(false);

    expect(
      updateHomepageSchema.safeParse({
        heading: "Hero",
        heroImage: {
          publicId: validHeroImage.publicId,
          url: `http://res.cloudinary.com/${cloudName}/image/upload/hero.jpg`,
        },
      }).success,
    ).toBe(false);
  });

  it("rejects a URL for another Cloudinary account", () => {
    expect(
      updateHomepageSchema.safeParse({
        heading: "Hero",
        heroImage: {
          publicId: validHeroImage.publicId,
          url: "https://res.cloudinary.com/other-cloud/image/upload/hero.jpg",
        },
      }).success,
    ).toBe(false);
  });

  it("rejects a public ID outside the homepage folder", () => {
    expect(
      updateHomepageSchema.safeParse({
        heading: "Hero",
        heroImage: {
          publicId: "commerce-core/products/123/hero",
          url: validHeroImage.url,
        },
      }).success,
    ).toBe(false);
  });
});
