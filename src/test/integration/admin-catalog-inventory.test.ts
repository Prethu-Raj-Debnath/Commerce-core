import { eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession } },
}));

import AdminCategoriesPage from "@/app/(admin)/admin/categories/page";
import AdminInventoryPage from "@/app/(admin)/admin/inventory/page";
import { POST as createCategory } from "@/app/api/admin/categories/route";
import {
  DELETE as deleteCategory,
  PATCH as updateCategory,
} from "@/app/api/admin/categories/[id]/route";
import { PATCH as updateInventory } from "@/app/api/admin/variants/[id]/inventory/route";
import { db } from "@/lib/db/client";
import { categories, inventory, products } from "@/lib/db/schema";
import { listAdminInventory } from "@/modules/admin/services/inventory-admin-service";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as optionService from "@/modules/catalog/services/option-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import * as inventoryService from "@/modules/inventory/service";
import { resetDatabase } from "@/test/db";

beforeEach(async () => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
  await resetDatabase();
});

let sequence = 0;

function adminSession() {
  return {
    user: {
      id: "usr_admin_1",
      email: "admin@example.com",
      name: "Admin User",
      role: "admin",
    },
    session: { id: "sess_admin_1", userId: "usr_admin_1" },
  };
}

function customerSession() {
  return {
    user: {
      id: "usr_customer_1",
      email: "customer@example.com",
      name: "Customer User",
      role: "customer",
    },
    session: { id: "sess_customer_1", userId: "usr_customer_1" },
  };
}

async function makeVariant(options: {
  name?: string;
  sku?: string;
  status?: "draft" | "published";
  withSize?: boolean;
} = {}) {
  const label = `admin-inventory-${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Category ${label}`,
    slug: `category-${label}`,
  });
  const product = await productService.createProduct({
    name: options.name ?? `Product ${label}`,
    slug: `product-${label}`,
    categoryIds: [category.id],
  });
  if (options.status === "published") {
    await productService.publishProduct(product.id);
  }

  let optionValueIds: string[] | undefined;
  if (options.withSize) {
    const size = await optionService.createOption(product.id, "Size");
    const medium = await optionService.createOptionValue(size.id, "M");
    optionValueIds = [medium.id];
  }
  const variant = await variantService.createVariant(product.id, {
    sku: options.sku ?? `SKU-${label}`,
    price: 500,
    optionValueIds,
  });

  return { category, product, variant };
}

function jsonRequest(url: string, method: string, body?: unknown): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function context(id: string) {
  return { params: Promise.resolve({ id }) };
}

async function errorCode(response: Response): Promise<string | undefined> {
  const payload: unknown = await response.json();
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("error" in payload) ||
    typeof payload.error !== "object" ||
    payload.error === null ||
    !("code" in payload.error)
  ) {
    return undefined;
  }
  return typeof payload.error.code === "string" ? payload.error.code : undefined;
}

async function expectRedirect(
  promise: Promise<unknown>,
  destination: string,
): Promise<void> {
  const error = await promise.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).not.toBeNull();
  const digest = String((error as { digest?: string }).digest ?? "");
  expect(digest).toContain("NEXT_REDIRECT");
  expect(digest).toContain(destination);
}

describe("listAdminInventory", () => {
  it("coalesces missing stock, excludes soft-deleted products, labels options, and sorts by quantity", async () => {
    const missing = await makeVariant({
      name: "Missing Stock Product",
      sku: "MISSING-STOCK",
    });
    const stocked = await makeVariant({
      name: "Sized Product",
      sku: "SIZED-STOCK",
      withSize: true,
    });
    const deleted = await makeVariant({ sku: "DELETED-STOCK" });
    await inventoryService.setQuantity(stocked.variant.id, 4);
    await inventoryService.setLowStockThreshold(stocked.variant.id, 2);
    await db
      .update(products)
      .set({ deleted_at: new Date() })
      .where(eq(products.id, deleted.product.id));

    const items = await listAdminInventory();

    expect(items.map((item) => item.sku)).toEqual([
      "MISSING-STOCK",
      "SIZED-STOCK",
    ]);
    expect(items[0]).toMatchObject({
      variantId: missing.variant.id,
      quantity: 0,
      lowStockThreshold: 0,
      isLowStock: true,
      optionLabel: null,
    });
    expect(items[1]).toMatchObject({
      quantity: 4,
      lowStockThreshold: 2,
      isLowStock: false,
      optionLabel: "Size: M",
    });
  });

  it("filters case-insensitively by SKU or product name and by low stock", async () => {
    const low = await makeVariant({ name: "Blue Lamp", sku: "LAMP-BLUE" });
    const high = await makeVariant({ name: "Red Chair", sku: "CHAIR-RED" });
    await inventoryService.setQuantity(low.variant.id, 1);
    await inventoryService.setLowStockThreshold(low.variant.id, 1);
    await inventoryService.setQuantity(high.variant.id, 5);

    expect(
      (await listAdminInventory(undefined, { search: "lamp" })).map(
        (item) => item.sku,
      ),
    ).toEqual(["LAMP-BLUE"]);
    expect(
      (await listAdminInventory(undefined, { search: "chair-red" })).map(
        (item) => item.sku,
      ),
    ).toEqual(["CHAIR-RED"]);
    expect(
      (await listAdminInventory(undefined, { lowStockOnly: true })).map(
        (item) => item.sku,
      ),
    ).toEqual(["LAMP-BLUE"]);
  });
});

describe("admin category routes", () => {
  it("enforces admin access", async () => {
    const request = jsonRequest("/api/admin/categories", "POST", {
      name: "Parent",
      slug: "parent",
    });

    const unauthenticated = await createCategory(request, undefined);
    expect(unauthenticated.status).toBe(401);
    expect(await errorCode(unauthenticated)).toBe("UNAUTHORIZED");

    getSession.mockResolvedValue(customerSession());
    const forbidden = await createCategory(request, undefined);
    expect(forbidden.status).toBe(403);
    expect(await errorCode(forbidden)).toBe("FORBIDDEN");
  });

  it("creates, updates, cycle-checks, and deletes categories", async () => {
    getSession.mockResolvedValue(adminSession());

    const parentResponse = await createCategory(
      jsonRequest("/api/admin/categories", "POST", {
        name: "Parent",
        slug: "parent",
        parentId: null,
      }),
      undefined,
    );
    expect(parentResponse.status).toBe(201);
    const parent = await parentResponse.json();

    const childResponse = await createCategory(
      jsonRequest("/api/admin/categories", "POST", {
        name: "Child",
        slug: "child",
        parentId: parent.id,
      }),
      undefined,
    );
    const child = await childResponse.json();

    const updated = await updateCategory(
      jsonRequest(`/api/admin/categories/${child.id}`, "PATCH", {
        name: "Renamed Child",
        slug: "renamed-child",
        parentId: parent.id,
      }),
      context(child.id),
    );
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ slug: "renamed-child" });

    const cycle = await updateCategory(
      jsonRequest(`/api/admin/categories/${parent.id}`, "PATCH", {
        parentId: child.id,
      }),
      context(parent.id),
    );
    expect(cycle.status).toBe(409);
    expect(await errorCode(cycle)).toBe("CONFLICT");

    const assigned = await categoryService.createCategory({
      name: "Assigned",
      slug: "assigned",
    });
    await productService.createProduct({
      name: "Assigned Product",
      slug: "assigned-product",
      categoryIds: [assigned.id],
    });
    const blocked = await deleteCategory(
      jsonRequest(`/api/admin/categories/${assigned.id}`, "DELETE"),
      context(assigned.id),
    );
    expect(blocked.status).toBe(409);
    expect(await errorCode(blocked)).toBe("CONFLICT");

    const deleted = await deleteCategory(
      jsonRequest(`/api/admin/categories/${child.id}`, "DELETE"),
      context(child.id),
    );
    expect(deleted.status).toBe(200);
    const remaining = await db.select().from(categories).where(eq(categories.id, child.id));
    expect(remaining).toEqual([]);
  });
});

describe("admin inventory route", () => {
  it("enforces admin access and persists absolute and relative stock updates", async () => {
    const { variant } = await makeVariant({ sku: "ROUTE-STOCK" });
    const request = jsonRequest(
      `/api/admin/variants/${variant.id}/inventory`,
      "PATCH",
      { quantity: 3, lowStockThreshold: 2 },
    );

    const unauthenticated = await updateInventory(request, context(variant.id));
    expect(unauthenticated.status).toBe(401);
    expect(await errorCode(unauthenticated)).toBe("UNAUTHORIZED");

    getSession.mockResolvedValue(customerSession());
    const forbidden = await updateInventory(request, context(variant.id));
    expect(forbidden.status).toBe(403);
    expect(await errorCode(forbidden)).toBe("FORBIDDEN");

    getSession.mockResolvedValue(adminSession());
    const set = await updateInventory(request, context(variant.id));
    expect(set.status).toBe(200);
    expect(await set.json()).toEqual({ quantity: 3, lowStockThreshold: 2 });
    const [materialized] = await db
      .select()
      .from(inventory)
      .where(eq(inventory.variant_id, variant.id));
    expect(materialized).toMatchObject({ quantity: 3, low_stock_threshold: 2 });

    const incremented = await updateInventory(
      jsonRequest(`/api/admin/variants/${variant.id}/inventory`, "PATCH", {
        delta: 1,
      }),
      context(variant.id),
    );
    expect(await incremented.json()).toEqual({ quantity: 4, lowStockThreshold: 2 });

    const decremented = await updateInventory(
      jsonRequest(`/api/admin/variants/${variant.id}/inventory`, "PATCH", {
        delta: -1,
      }),
      context(variant.id),
    );
    expect(await decremented.json()).toEqual({ quantity: 3, lowStockThreshold: 2 });

    const rejected = await updateInventory(
      jsonRequest(`/api/admin/variants/${variant.id}/inventory`, "PATCH", {
        delta: -4,
      }),
      context(variant.id),
    );
    expect(rejected.status).toBe(422);
    expect(await errorCode(rejected)).toBe("INVARIANT_VIOLATION");
  });
});

describe("admin category and inventory pages", () => {
  it("redirects unauthenticated visitors", async () => {
    await expectRedirect(AdminCategoriesPage(), "/sign-in?callbackUrl=%2Fadmin%2Fcategories");
    await expectRedirect(
      AdminInventoryPage({ searchParams: Promise.resolve({}) }),
      "/sign-in?callbackUrl=%2Fadmin%2Finventory",
    );
  });

  it("renders 403 without leaking category or inventory data to customers", async () => {
    const category = await categoryService.createCategory({
      name: "Private Category",
      slug: "private-category",
    });
    const { variant } = await makeVariant({ sku: "PRIVATE-SKU" });
    getSession.mockResolvedValue(customerSession());

    const categoryHtml = renderToStaticMarkup(await AdminCategoriesPage());
    const inventoryHtml = renderToStaticMarkup(
      await AdminInventoryPage({ searchParams: Promise.resolve({}) }),
    );
    expect(categoryHtml).toContain("403 — Access Denied");
    expect(categoryHtml).not.toContain(category.name);
    expect(inventoryHtml).toContain("403 — Access Denied");
    expect(inventoryHtml).not.toContain(variant.sku);
  });

  it("renders category management and inventory controls for admins", async () => {
    const parent = await categoryService.createCategory({
      name: "Parent Category",
      slug: "parent-category",
    });
    await categoryService.createCategory({
      name: "Child Category",
      slug: "child-category",
      parentId: parent.id,
    });
    const { product, variant } = await makeVariant({
      name: "Admin Inventory Product",
      sku: "ADMIN-INVENTORY-SKU",
      withSize: true,
    });
    await inventoryService.setQuantity(variant.id, 1);
    await inventoryService.setLowStockThreshold(variant.id, 1);
    getSession.mockResolvedValue(adminSession());

    const categoryHtml = renderToStaticMarkup(await AdminCategoriesPage());
    const inventoryHtml = renderToStaticMarkup(
      await AdminInventoryPage({ searchParams: Promise.resolve({}) }),
    );

    expect(categoryHtml).toContain("Categories");
    expect(categoryHtml).toContain("Create Category");
    expect(categoryHtml).toContain("Parent Category");
    expect(categoryHtml).toContain("Child Category");
    expect(categoryHtml).toContain("Products");
    expect(inventoryHtml).toContain("Inventory");
    expect(inventoryHtml).toContain("ADMIN-INVENTORY-SKU");
    expect(inventoryHtml).toContain(product.name);
    expect(inventoryHtml).toContain("Size: M");
    expect(inventoryHtml).toContain("Low stock");
    expect(inventoryHtml).toContain("Save");
    expect(inventoryHtml).toContain("-1");
    expect(inventoryHtml).toContain("+1");
  });
});
