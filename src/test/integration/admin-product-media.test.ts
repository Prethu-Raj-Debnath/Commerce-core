import { beforeEach, describe, expect, it, vi } from "vitest";

const { apiSignRequest, getCloudinary, getSession } = vi.hoisted(() => ({
  apiSignRequest: vi.fn(),
  getCloudinary: vi.fn(),
  getSession: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession } },
}));

vi.mock("@/lib/cloudinary/client", () => ({
  getCloudinary,
}));

import { POST as createSignature } from "@/app/api/admin/uploads/signature/route";
import { POST as persistDirectImage } from "@/app/api/admin/products/[id]/images/direct/route";
import { PATCH as reorderImages } from "@/app/api/admin/products/[id]/images/reorder/route";
import * as imageService from "@/modules/catalog/services/image-service";
import * as productService from "@/modules/catalog/services/product-service";
import { resetDatabase } from "@/test/db";

beforeEach(async () => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
  apiSignRequest.mockReset();
  apiSignRequest.mockReturnValue("signed-upload");
  getCloudinary.mockReset();
  getCloudinary.mockReturnValue({
    utils: { api_sign_request: apiSignRequest },
  });
  process.env.CLOUDINARY_API_SECRET = "test-secret";
  process.env.CLOUDINARY_API_KEY = "test-key";
  process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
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

function jsonRequest(url: string, method: string, body: unknown): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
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

async function makeProduct() {
  return productService.createProduct({
    name: "Direct Upload Product",
    slug: `direct-upload-${crypto.randomUUID()}`,
  });
}

describe("POST /api/admin/uploads/signature", () => {
  it("enforces admin access", async () => {
    const product = await makeProduct();
    const request = jsonRequest("/api/admin/uploads/signature", "POST", {
      productId: product.id,
    });

    const unauthenticated = await createSignature(request, undefined);
    expect(unauthenticated.status).toBe(401);
    expect(await errorCode(unauthenticated)).toBe("UNAUTHORIZED");

    getSession.mockResolvedValue(customerSession());
    const forbidden = await createSignature(request, undefined);
    expect(forbidden.status).toBe(403);
    expect(await errorCode(forbidden)).toBe("FORBIDDEN");
  });

  it("returns a product-bound signature without exposing the provider secret", async () => {
    const product = await makeProduct();
    getSession.mockResolvedValue(adminSession());

    const response = await createSignature(
      jsonRequest("/api/admin/uploads/signature", "POST", {
        productId: product.id,
      }),
      undefined,
    );

    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload).toMatchObject({
      signature: "signed-upload",
      apiKey: "test-key",
      cloudName: "test-cloud",
      folder: `commerce-core/products/${product.id}`,
    });
    expect(payload).not.toHaveProperty("apiSecret");
    expect(apiSignRequest).toHaveBeenCalledWith(
      {
        folder: `commerce-core/products/${product.id}`,
        timestamp: expect.any(Number),
      },
      "test-secret",
    );
  });
});

describe("direct product image endpoints", () => {
  it("enforces admin access before persisting image metadata", async () => {
    const product = await makeProduct();
    const body = {
      publicId: `commerce-core/products/${product.id}/image-a`,
      url: "https://res.cloudinary.com/test-cloud/image/upload/image-a.jpg",
    };

    const unauthenticated = await persistDirectImage(
      jsonRequest(`/api/admin/products/${product.id}/images/direct`, "POST", body),
      context(product.id),
    );
    expect(unauthenticated.status).toBe(401);
    expect(await errorCode(unauthenticated)).toBe("UNAUTHORIZED");

    getSession.mockResolvedValue(customerSession());
    const forbidden = await persistDirectImage(
      jsonRequest(`/api/admin/products/${product.id}/images/direct`, "POST", body),
      context(product.id),
    );
    expect(forbidden.status).toBe(403);
    expect(await errorCode(forbidden)).toBe("FORBIDDEN");
  });

  it("persists product-bound direct uploads and reorders only their image rows", async () => {
    const product = await makeProduct();
    getSession.mockResolvedValue(adminSession());
    const folder = `commerce-core/products/${product.id}`;

    const firstResponse = await persistDirectImage(
      jsonRequest(`/api/admin/products/${product.id}/images/direct`, "POST", {
        publicId: `${folder}/image-a`,
        url: "https://res.cloudinary.com/test-cloud/image/upload/image-a.jpg",
        altText: "First image",
      }),
      context(product.id),
    );
    expect(firstResponse.status).toBe(201);
    const first = await firstResponse.json();

    const secondResponse = await persistDirectImage(
      jsonRequest(`/api/admin/products/${product.id}/images/direct`, "POST", {
        publicId: `${folder}/image-b`,
        url: "https://res.cloudinary.com/test-cloud/image/upload/image-b.jpg",
      }),
      context(product.id),
    );
    const second = await secondResponse.json();

    const reordered = await reorderImages(
      jsonRequest(`/api/admin/products/${product.id}/images/reorder`, "PATCH", {
        imageIds: [second.id, first.id],
      }),
      context(product.id),
    );
    expect(reordered.status).toBe(200);
    expect(await reordered.json()).toEqual({ success: true });

    const images = await imageService.listProductImages(product.id);
    expect(images).toEqual([
      expect.objectContaining({ id: second.id, sortOrder: 0 }),
      expect.objectContaining({ id: first.id, altText: "First image", sortOrder: 1 }),
    ]);
  });

  it("rejects an upload result from another product folder", async () => {
    const product = await makeProduct();
    getSession.mockResolvedValue(adminSession());

    const response = await persistDirectImage(
      jsonRequest(`/api/admin/products/${product.id}/images/direct`, "POST", {
        publicId: `commerce-core/products/${crypto.randomUUID()}/image-a`,
        url: "https://res.cloudinary.com/test-cloud/image/upload/image-a.jpg",
      }),
      context(product.id),
    );

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("BAD_REQUEST");
    expect(await imageService.listProductImages(product.id)).toEqual([]);
  });
});
