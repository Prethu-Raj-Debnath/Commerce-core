import { beforeEach, describe, expect, it } from "vitest";

import { InvariantError, NotFoundError } from "@/lib/api/errors";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import { resetDatabase } from "@/test/db";

beforeEach(resetDatabase);

async function makeProductWithCategory(slug = "tshirt") {
  const category = await categoryService.createCategory({
    name: "Apparel",
    slug: `${slug}-cat`,
  });
  const product = await productService.createProduct({
    name: "T-Shirt",
    slug,
    categoryIds: [category.id],
  });
  return { category, product };
}

describe("product service", () => {
  it("auto-creates a default variant from the create payload (DEC-016)", async () => {
    const product = await productService.createProduct({
      name: "Mug",
      slug: "mug",
      defaultVariant: { sku: "MUG-1", price: 1999 },
    });

    const variants = await variantService.listVariants(product.id);
    expect(variants).toHaveLength(1);
    expect(variants[0].sku).toBe("MUG-1");
    expect(variants[0].price).toBe(1999);
  });

  it("refuses to publish without a category and a variant (DEC-019)", async () => {
    const product = await productService.createProduct({
      name: "Empty",
      slug: "empty",
    });

    await expect(productService.publishProduct(product.id)).rejects.toBeInstanceOf(
      InvariantError,
    );
  });

  it("publishes once completeness requirements are met", async () => {
    const { product } = await makeProductWithCategory();
    await variantService.createVariant(product.id, {
      sku: "TSHIRT-1",
      price: 2500,
    });

    const published = await productService.publishProduct(product.id);
    expect(published.status).toBe("published");
  });

  it("blocks removing the last category of a published product (DEC-019a)", async () => {
    const { category, product } = await makeProductWithCategory();
    await variantService.createVariant(product.id, {
      sku: "TSHIRT-1",
      price: 2500,
    });
    await productService.publishProduct(product.id);

    await expect(
      productService.unlinkCategory(product.id, category.id),
    ).rejects.toBeInstanceOf(InvariantError);
  });

  it("soft-deletes a product", async () => {
    const product = await productService.createProduct({
      name: "Gone",
      slug: "gone",
    });

    await productService.deleteProduct(product.id);

    await expect(productService.getProduct(product.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("filters products by search query q across names", async () => {
    await productService.createProduct({
      name: "Vintage Denim Jacket",
      slug: "vintage-denim-jacket",
    });
    await productService.createProduct({
      name: "Classic Leather Boots",
      slug: "classic-leather-boots",
    });
    await productService.createProduct({
      name: "Denim Baseball Cap",
      slug: "denim-baseball-cap",
    });

    const denimMatches = await productService.listProducts(undefined, "denim");
    expect(denimMatches.map((p) => p.name)).toEqual([
      "Denim Baseball Cap",
      "Vintage Denim Jacket",
    ]);

    const leatherMatches = await productService.listProducts(undefined, "LEATHER");
    expect(leatherMatches.map((p) => p.name)).toEqual(["Classic Leather Boots"]);

    const all = await productService.listProducts(undefined, "");
    expect(all).toHaveLength(3);
  });
});
