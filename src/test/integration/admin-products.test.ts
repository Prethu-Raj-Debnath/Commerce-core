import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession } },
}));

import AdminProductDetailPage from "@/app/(admin)/admin/products/[id]/page";
import NewAdminProductPage from "@/app/(admin)/admin/products/new/page";
import AdminProductsPage from "@/app/(admin)/admin/products/page";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import { resetDatabase } from "@/test/db";

beforeEach(async () => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
  await resetDatabase();
});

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

async function makeProduct() {
  const category = await categoryService.createCategory({
    name: "Apparel",
    slug: "apparel",
  });
  const product = await productService.createProduct({
    name: "Admin T-Shirt",
    slug: "admin-tshirt",
    description: "A catalog product for administration.",
    categoryIds: [category.id],
    defaultVariant: { sku: "ADMIN-TSHIRT-1", price: 2500 },
  });
  return { category, product };
}

describe("admin product pages", () => {
  it("redirects unauthenticated visitors before any product query", async () => {
    await expectRedirect(
      AdminProductsPage({ searchParams: Promise.resolve({}) }),
      "/sign-in?callbackUrl=%2Fadmin%2Fproducts",
    );
    await expectRedirect(
      NewAdminProductPage(),
      "/sign-in?callbackUrl=%2Fadmin%2Fproducts%2Fnew",
    );
    await expectRedirect(
      AdminProductDetailPage({
        params: Promise.resolve({ id: crypto.randomUUID() }),
      }),
      "/sign-in?callbackUrl=%2Fadmin%2Fproducts%2F",
    );
  });

  it("renders 403 without leaking product data to customer sessions", async () => {
    const { product } = await makeProduct();
    getSession.mockResolvedValue(customerSession());

    const listHtml = renderToStaticMarkup(await AdminProductsPage({ searchParams: Promise.resolve({}) }));
    const newHtml = renderToStaticMarkup(await NewAdminProductPage());
    const detailHtml = renderToStaticMarkup(
      await AdminProductDetailPage({
        params: Promise.resolve({ id: product.id }),
      }),
    );

    expect(listHtml).toContain("403 — Access Denied");
    expect(listHtml).not.toContain(product.name);
    expect(newHtml).toContain("403 — Access Denied");
    expect(detailHtml).toContain("403 — Access Denied");
    expect(detailHtml).not.toContain(product.name);
  });

  it("renders product list, draft creation form, and editable detail form for admins", async () => {
    const { category, product } = await makeProduct();
    getSession.mockResolvedValue(adminSession());

    const listHtml = renderToStaticMarkup(await AdminProductsPage({ searchParams: Promise.resolve({}) }));
    const newHtml = renderToStaticMarkup(await NewAdminProductPage());
    const detailHtml = renderToStaticMarkup(
      await AdminProductDetailPage({
        params: Promise.resolve({ id: product.id }),
      }),
    );

    expect(listHtml).toContain("Products");
    expect(listHtml).toContain("New Product");
    expect(listHtml).toContain(product.name);
    expect(listHtml).toContain(category.name);
    expect(listHtml).toContain(`href="/admin/products/${product.id}"`);

    expect(newHtml).toContain("New Product");
    expect(newHtml).toContain("Create Draft Product");
    expect(newHtml).toContain("Default Variant (optional)");

    expect(detailHtml).toContain("Edit details, images, options and variants.");
    expect(detailHtml).toContain(product.name);
    expect(detailHtml).toContain("Save Product");
    expect(detailHtml).toContain("Publish Product");
    expect(detailHtml).toContain("Delete product");
    expect(detailHtml).toContain("Images");
    expect(detailHtml).toContain("No images yet. Add at least one so the product looks right in the storefront.");
    expect(detailHtml).toContain("Add option");
    expect(detailHtml).toContain("Add variant");
  });
});
