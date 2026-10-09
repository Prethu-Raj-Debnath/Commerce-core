import { beforeEach, describe, expect, it } from "vitest";

import { ConflictError } from "@/lib/api/errors";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import { resetDatabase } from "@/test/db";

beforeEach(resetDatabase);

describe("category service", () => {
  it("creates and lists categories", async () => {
    const created = await categoryService.createCategory({
      name: "Shoes",
      slug: "shoes",
    });

    expect(created.slug).toBe("shoes");
    expect(await categoryService.listCategories()).toHaveLength(1);
  });

  it("rejects duplicate slugs", async () => {
    await categoryService.createCategory({ name: "Shoes", slug: "shoes" });

    await expect(
      categoryService.createCategory({ name: "Other", slug: "shoes" }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("rejects a parent that would create a cycle", async () => {
    const parent = await categoryService.createCategory({
      name: "Parent",
      slug: "parent",
    });
    const child = await categoryService.createCategory({
      name: "Child",
      slug: "child",
      parentId: parent.id,
    });

    await expect(
      categoryService.updateCategory(parent.id, { parentId: child.id }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("blocks deleting a category that is assigned to a product (RESTRICT)", async () => {
    const category = await categoryService.createCategory({
      name: "Assigned",
      slug: "assigned",
    });
    await productService.createProduct({
      name: "Product",
      slug: "product",
      categoryIds: [category.id],
    });

    await expect(
      categoryService.deleteCategory(category.id),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});
