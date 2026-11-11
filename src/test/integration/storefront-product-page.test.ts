import { renderToStaticMarkup } from "react-dom/server";

import { beforeEach, describe, expect, it } from "vitest";

import ProductPage, {
  generateMetadata,
} from "@/app/(storefront)/products/[slug]/page";
import { productImages } from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as optionService from "@/modules/catalog/services/option-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import * as inventoryService from "@/modules/inventory/service";
import { resetDatabase } from "@/test/db";
import { testDb } from "@/lib/db/test-client";

beforeEach(resetDatabase);

async function renderProductPage(slug: string): Promise<string> {
  return ProductPage({ params: Promise.resolve({ slug }) }).then((node) =>
    renderToStaticMarkup(node),
  );
}

function metadataFor(slug: string) {
  return generateMetadata({ params: Promise.resolve({ slug }) });
}

/** notFound() rejects with a Next-managed digest; anything else must fail. */
async function expectNotFound(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).not.toBeNull();
  const digest = String((error as { digest?: string }).digest ?? "");
  expect(digest).toMatch(/NEXT.*(NOT_FOUND|404)/);
}

async function makePublishedProduct(
  slug: string,
  options: { name?: string; description?: string; price?: number } = {},
) {
  const category = await categoryService.createCategory({
    name: `Category ${slug}`,
    slug: `${slug}-cat`,
  });
  const product = await productService.createProduct({
    name: options.name ?? `Product ${slug}`,
    slug,
    description: options.description,
    categoryIds: [category.id],
    defaultVariant: { sku: `${slug}-1`, price: options.price ?? 2500 },
  });
  await productService.publishProduct(product.id);
  return { category, product };
}

async function insertImage(productId: string, sortOrder: number) {
  const [row] = await testDb
    .insert(productImages)
    .values({
      product_id: productId,
      cloudinary_public_id: `test/${productId}/${sortOrder}`,
      url: `https://example.test/${productId}-${sortOrder}.jpg`,
      alt_text: `image-${sortOrder}`,
      sort_order: sortOrder,
    })
    .returning();
  return row;
}

/**
 * next/image renders src through the optimizer URL (percent-encoded), so
 * assertions key on the filename fragment, which survives encoding intact.
 */
function imageKey(image: { url: string }): string {
  return image.url.split("/").pop() ?? image.url;
}

describe("/products/[slug] page", () => {
  it("renders product details, options, variants, prices, and availability", async () => {
    const { category, product } = await makePublishedProduct("shirt", {
      name: "Linen Shirt",
      description: "A linen shirt for warm days.",
      price: 1500,
    });
    const size = await optionService.createOption(product.id, "Size");
    const small = await optionService.createOptionValue(size.id, "S");
    const medium = await optionService.createOptionValue(size.id, "M");
    await variantService.createVariant(product.id, {
      sku: "shirt-M",
      price: 1200,
      optionValueIds: [medium.id],
    });
    await variantService.createVariant(product.id, {
      sku: "shirt-S",
      price: 1200,
      optionValueIds: [small.id],
    });
    const variants = await variantService.listVariants(product.id);
    await inventoryService.setQuantity(variants[0].id, 3);

    const html = await renderProductPage("shirt");

    expect(html).toContain("Linen Shirt");
    expect(html).toContain("A linen shirt for warm days.");
    expect(html).toContain(category.name);
    expect(html).toContain("Size");
    expect(html).toContain("S");
    expect(html).toContain("M");
    expect(html).toContain("Size: S");
    expect(html).toContain("Size: M");
    expect(html).toContain("$12.00");
    expect(html).toContain("In stock");
    expect(html).toContain("Out of stock");
    // Accessible variant picker with native radios.
    expect(html).toContain("Choose a variant");
    expect(html.match(/type="radio"/g)).toHaveLength(3);
    expect(html).toContain("<h1");
  });

  it("shows the first in-stock variant's price by default", async () => {
    const { product } = await makePublishedProduct("mug", {
      name: "Mug",
      price: 2500,
    });
    const cheapVariant = await variantService.createVariant(product.id, {
      sku: "mug-2",
      price: 1000,
    });
    await inventoryService.setQuantity(cheapVariant.id, 5);

    const html = await renderProductPage("mug");

    expect(html).toContain("$10.00");
    expect(html).not.toContain("From $10.00");
  });

  it("orders the gallery by sort_order and applies the variant image fallback", async () => {
    const { product } = await makePublishedProduct("gallery", { price: 1500 });
    const imageC = await insertImage(product.id, 2);
    const imageA = await insertImage(product.id, 0);
    const imageB = await insertImage(product.id, 1);

    // Single variant: only the gallery renders images, so URL order in the
    // markup is exactly the gallery order.
    const singleHtml = await renderProductPage("gallery");
    const positions = [imageA, imageB, imageC].map((image) =>
      singleHtml.indexOf(imageKey(image)),
    );
    expect(positions.every((position) => position > 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);

    // Multi-variant: rows show B1's resolved variant image — the referenced
    // image when set, the first gallery image when not.
    const size = await optionService.createOption(product.id, "Size");
    const small = await optionService.createOptionValue(size.id, "S");
    const medium = await optionService.createOptionValue(size.id, "M");
    await variantService.updateVariant(
      (await variantService.listVariants(product.id))[0].id,
      { optionValueIds: [small.id], imageId: imageB.id },
    );
    await variantService.createVariant(product.id, {
      sku: "gallery-M",
      price: 1700,
      optionValueIds: [medium.id],
    });

    const html = await renderProductPage("gallery");
    const cards = html.match(/<label[^>]*>[\s\S]*?<\/label>/g) ?? [];
    const cardFor = (label: string) =>
      cards.find((card) => card.includes(label)) ?? "";

    expect(cardFor("Size: S")).toContain(imageKey(imageB));
    expect(cardFor("Size: M")).toContain(imageKey(imageA));
  });

  it("renders a placeholder when the product has no images", async () => {
    await makePublishedProduct("plain", { name: "Plain Mug" });

    const html = await renderProductPage("plain");

    expect(html).toContain("Plain Mug");
    expect(html).not.toContain("<img");
    expect(html).toContain('aria-hidden="true"');
  });

  it("treats a missing inventory record as out of stock", async () => {
    await makePublishedProduct("nostock", { name: "No Stock Mug" });

    const html = await renderProductPage("nostock");

    expect(html).toContain("Out of stock");
    expect(html).not.toContain("Choose a variant");
  });

  it("returns 404 for unknown, draft, disabled, and soft-deleted slugs", async () => {
    await productService.createProduct({ name: "Draft", slug: "draft" });
    const { product: disabled } = await makePublishedProduct("disabled");
    await productService.updateProduct(disabled.id, { isDisabled: true });
    const { product: gone } = await makePublishedProduct("gone");
    await productService.deleteProduct(gone.id);

    for (const slug of ["unknown", "draft", "disabled", "gone"]) {
      await expectNotFound(renderProductPage(slug));
    }
  });

  it("sets product metadata and DEC-004 canonical URLs", async () => {
    await makePublishedProduct("shirt", {
      name: "Linen Shirt",
      description: "A linen shirt for warm days.",
    });

    const metadata = await metadataFor("shirt");
    expect(metadata.title).toBe("Linen Shirt");
    expect(metadata.description).toBe("A linen shirt for warm days.");
    expect(metadata.alternates?.canonical).toBe("/products/shirt");

    await expectNotFound(metadataFor("unknown"));
  });
});
