import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession } },
}));

import { GET as listCategories } from "@/app/api/admin/categories/route";
import { GET as getAdminProduct } from "@/app/api/admin/products/[id]/route";
import { PATCH as updateOrderStatus } from "@/app/api/admin/orders/[orderNumber]/status/route";
import { NotFoundError } from "@/lib/api/errors";
import { handle } from "@/lib/api/handler";
import { resetDatabase } from "@/test/db";

beforeEach(async () => {
  getSession.mockReset();
  await resetDatabase();
});

describe("admin route guards", () => {
  it("returns 401 when there is no session", async () => {
    getSession.mockResolvedValue(null);

    const response = await listCategories(
      new Request("http://test/api/admin/categories"),
      undefined,
    );

    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("UNAUTHORIZED");
  });

  it("returns 403 for an authenticated non-admin", async () => {
    getSession.mockResolvedValue({ user: { role: "customer" }, session: {} });

    const response = await listCategories(
      new Request("http://test/api/admin/categories"),
      undefined,
    );

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("FORBIDDEN");
  });

  it("allows an admin through", async () => {
    getSession.mockResolvedValue({ user: { role: "admin" }, session: {} });

    const response = await listCategories(
      new Request("http://test/api/admin/categories"),
      undefined,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  it("returns 400 BAD_REQUEST instead of 500 on malformed UUID or orderNumber params (BUG-005)", async () => {
    getSession.mockResolvedValue({ user: { role: "admin" }, session: {} });

    const badUuidRes = await getAdminProduct(
      new Request("http://test/api/admin/products/not-a-uuid"),
      { params: Promise.resolve({ id: "not-a-uuid" }) },
    );
    expect(badUuidRes.status).toBe(400);
    expect((await badUuidRes.json()).error.code).toBe("BAD_REQUEST");

    const badOrderRes = await updateOrderStatus(
      new Request("http://test/api/admin/orders/1e3/status", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "shipped" }),
      }),
      { params: Promise.resolve({ orderNumber: "1e3" }) },
    );
    expect(badOrderRes.status).toBe(400);
    expect((await badOrderRes.json()).error.code).toBe("BAD_REQUEST");
  });
});

describe("handle() error mapping", () => {
  it("maps a domain error to its HTTP status and code", async () => {
    const handler = handle(async () => {
      throw new NotFoundError("nope");
    });

    const response = await handler(new Request("http://test/x"), undefined);

    expect(response.status).toBe(404);
    expect((await response.json()).error).toMatchObject({
      code: "NOT_FOUND",
      message: "nope",
    });
  });

  it("maps an unexpected error to 500 without leaking detail", async () => {
    const handler = handle(async () => {
      throw new Error("boom");
    });

    const response = await handler(new Request("http://test/x"), undefined);

    expect(response.status).toBe(500);
    expect((await response.json()).error.code).toBe("INTERNAL");
  });
});
