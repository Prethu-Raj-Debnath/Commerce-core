import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession } },
}));

import {
  GET as listCollections,
  POST as createCollection,
} from "@/app/api/admin/collections/route";
import {
  DELETE as deleteCollection,
  GET as getCollection,
  PATCH as updateCollection,
} from "@/app/api/admin/collections/[id]/route";
import { PUT as setCollectionProducts } from "@/app/api/admin/collections/[id]/products/route";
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

function jsonRequest(url: string, method: string, body?: unknown): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function makeProduct(name = "Product", slug = "product") {
  const category = await categoryService.createCategory({
    name: "Cat " + slug,
    slug: "cat-" + slug,
  });
  const product = await productService.createProduct({
    name,
    slug,
    categoryIds: [category.id],
    defaultVariant: { sku: `SKU-${slug}`, price: 1000 },
  });
  return product;
}

describe("Admin Collections API (DEC-044, DEC-036)", () => {
  describe("Auth guards", () => {
    it("returns 401 when no session is present", async () => {
      getSession.mockResolvedValue(null);

      const res = await listCollections(
        new Request("http://localhost/api/admin/collections"),
        undefined,
      );
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.error.code).toBe("UNAUTHORIZED");
    });

    it("returns 403 when session user is not an admin", async () => {
      getSession.mockResolvedValue(customerSession());

      const res = await listCollections(
        new Request("http://localhost/api/admin/collections"),
        undefined,
      );
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error.code).toBe("FORBIDDEN");
    });
  });

  describe("GET /api/admin/collections & POST /api/admin/collections", () => {
    it("lists collections and creates a new collection", async () => {
      getSession.mockResolvedValue(adminSession());

      // Empty list initially
      const initialRes = await listCollections(
        new Request("http://localhost/api/admin/collections"),
        undefined,
      );
      expect(initialRes.status).toBe(200);
      expect(await initialRes.json()).toEqual([]);

      // Create collection
      const createRes = await createCollection(
        jsonRequest("/api/admin/collections", "POST", {
          name: "Winter Warmers",
          slug: "winter-warmers",
          description: "Cozy winter collection",
          isPublished: true,
        }),
        undefined,
      );
      expect(createRes.status).toBe(201);
      const created = await createRes.json();
      expect(created.id).toBeDefined();
      expect(created.name).toBe("Winter Warmers");
      expect(created.slug).toBe("winter-warmers");
      expect(created.is_published).toBe(true);

      // List now includes it
      const listRes = await listCollections(
        new Request("http://localhost/api/admin/collections"),
        undefined,
      );
      expect(listRes.status).toBe(200);
      const list = await listRes.json();
      expect(list).toHaveLength(1);
      expect(list[0].id).toBe(created.id);
    });

    it("rejects duplicate slug on creation with 409 ConflictError", async () => {
      getSession.mockResolvedValue(adminSession());

      await createCollection(
        jsonRequest("/api/admin/collections", "POST", {
          name: "Summer Picks",
          slug: "summer-picks",
        }),
        undefined,
      );

      const dupRes = await createCollection(
        jsonRequest("/api/admin/collections", "POST", {
          name: "Summer Picks 2",
          slug: "summer-picks",
        }),
        undefined,
      );
      expect(dupRes.status).toBe(409);
      const json = await dupRes.json();
      expect(json.error.code).toBe("CONFLICT");
    });

    it("validates request body and returns 400 on invalid slug format", async () => {
      getSession.mockResolvedValue(adminSession());

      const res = await createCollection(
        jsonRequest("/api/admin/collections", "POST", {
          name: "Bad Slug",
          slug: "INVALID SLUG!",
        }),
        undefined,
      );
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error.code).toBe("BAD_REQUEST");
    });
  });

  describe("GET, PATCH, DELETE /api/admin/collections/[id]", () => {
    it("returns 404 for unknown collection id", async () => {
      getSession.mockResolvedValue(adminSession());
      const fakeId = crypto.randomUUID();

      const getRes = await getCollection(
        new Request(`http://localhost/api/admin/collections/${fakeId}`),
        { params: Promise.resolve({ id: fakeId }) },
      );
      expect(getRes.status).toBe(404);

      const patchRes = await updateCollection(
        jsonRequest(`/api/admin/collections/${fakeId}`, "PATCH", { name: "New" }),
        { params: Promise.resolve({ id: fakeId }) },
      );
      expect(patchRes.status).toBe(404);

      const deleteRes = await deleteCollection(
        new Request(`http://localhost/api/admin/collections/${fakeId}`, {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: fakeId }) },
      );
      expect(deleteRes.status).toBe(404);
    });

    it("fetches, updates, and deletes an existing collection", async () => {
      getSession.mockResolvedValue(adminSession());

      const p1 = await makeProduct("Prod 1", "prod-1");
      const createRes = await createCollection(
        jsonRequest("/api/admin/collections", "POST", {
          name: "Autumn Essentials",
          slug: "autumn-essentials",
        }),
        undefined,
      );
      const col = await createRes.json();

      // Add product
      await setCollectionProducts(
        jsonRequest(`/api/admin/collections/${col.id}/products`, "PUT", {
          productIds: [p1.id],
        }),
        { params: Promise.resolve({ id: col.id }) },
      );

      // GET detail returns products
      const getRes = await getCollection(
        new Request(`http://localhost/api/admin/collections/${col.id}`),
        { params: Promise.resolve({ id: col.id }) },
      );
      expect(getRes.status).toBe(200);
      const detail = await getRes.json();
      expect(detail.id).toBe(col.id);
      expect(detail.products).toHaveLength(1);
      expect(detail.products[0].id).toBe(p1.id);

      // PATCH update
      const patchRes = await updateCollection(
        jsonRequest(`/api/admin/collections/${col.id}`, "PATCH", {
          name: "Autumn Essentials 2026",
          isPublished: true,
        }),
        { params: Promise.resolve({ id: col.id }) },
      );
      expect(patchRes.status).toBe(200);
      const updated = await patchRes.json();
      expect(updated.name).toBe("Autumn Essentials 2026");
      expect(updated.is_published).toBe(true);

      // DELETE collection
      const deleteRes = await deleteCollection(
        new Request(`http://localhost/api/admin/collections/${col.id}`, {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: col.id }) },
      );
      expect(deleteRes.status).toBe(200);
      expect(await deleteRes.json()).toEqual({ deleted: true });

      // GET detail now 404s
      const afterDeleteRes = await getCollection(
        new Request(`http://localhost/api/admin/collections/${col.id}`),
        { params: Promise.resolve({ id: col.id }) },
      );
      expect(afterDeleteRes.status).toBe(404);
    });
  });

  describe("PUT /api/admin/collections/[id]/products", () => {
    it("rejects duplicate product IDs with 400", async () => {
      getSession.mockResolvedValue(adminSession());

      const createRes = await createCollection(
        jsonRequest("/api/admin/collections", "POST", {
          name: "Spring",
          slug: "spring",
        }),
        undefined,
      );
      const col = await createRes.json();
      const p1 = await makeProduct("P1", "p1");

      const putRes = await setCollectionProducts(
        jsonRequest(`/api/admin/collections/${col.id}/products`, "PUT", {
          productIds: [p1.id, p1.id],
        }),
        { params: Promise.resolve({ id: col.id }) },
      );
      expect(putRes.status).toBe(400);
      const json = await putRes.json();
      expect(json.error.code).toBe("BAD_REQUEST");
    });

    it("rejects nonexistent product ID with 400 BadRequestError", async () => {
      getSession.mockResolvedValue(adminSession());

      const createRes = await createCollection(
        jsonRequest("/api/admin/collections", "POST", {
          name: "Spring",
          slug: "spring",
        }),
        undefined,
      );
      const col = await createRes.json();
      const fakeProductId = crypto.randomUUID();

      const putRes = await setCollectionProducts(
        jsonRequest(`/api/admin/collections/${col.id}/products`, "PUT", {
          productIds: [fakeProductId],
        }),
        { params: Promise.resolve({ id: col.id }) },
      );
      expect(putRes.status).toBe(400);
      const json = await putRes.json();
      expect(json.error.code).toBe("BAD_REQUEST");
    });

    it("replaces product list in order and supports clearing", async () => {
      getSession.mockResolvedValue(adminSession());

      const createRes = await createCollection(
        jsonRequest("/api/admin/collections", "POST", {
          name: "Summer",
          slug: "summer",
        }),
        undefined,
      );
      const col = await createRes.json();

      const p1 = await makeProduct("Item 1", "item-1");
      const p2 = await makeProduct("Item 2", "item-2");

      // Set order [p2, p1]
      const putRes = await setCollectionProducts(
        jsonRequest(`/api/admin/collections/${col.id}/products`, "PUT", {
          productIds: [p2.id, p1.id],
        }),
        { params: Promise.resolve({ id: col.id }) },
      );
      expect(putRes.status).toBe(200);

      const getRes = await getCollection(
        new Request(`http://localhost/api/admin/collections/${col.id}`),
        { params: Promise.resolve({ id: col.id }) },
      );
      const detail = await getRes.json();
      expect(detail.products.map((p: { id: string }) => p.id)).toEqual([
        p2.id,
        p1.id,
      ]);

      // Clear products with empty array
      const clearRes = await setCollectionProducts(
        jsonRequest(`/api/admin/collections/${col.id}/products`, "PUT", {
          productIds: [],
        }),
        { params: Promise.resolve({ id: col.id }) },
      );
      expect(clearRes.status).toBe(200);

      const getClearedRes = await getCollection(
        new Request(`http://localhost/api/admin/collections/${col.id}`),
        { params: Promise.resolve({ id: col.id }) },
      );
      const clearedDetail = await getClearedRes.json();
      expect(clearedDetail.products).toHaveLength(0);
    });
  });
});
