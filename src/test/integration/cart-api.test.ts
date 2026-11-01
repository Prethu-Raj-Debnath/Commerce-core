import { createHash } from "node:crypto";

import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession } },
}));

import { DELETE, PATCH } from "@/app/api/cart/items/[variantId]/route";
import { POST } from "@/app/api/cart/items/route";
import { db } from "@/lib/db/client";
import { cartItems, carts, users, variants } from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import { GUEST_CART_COOKIE_NAME } from "@/modules/cart/guest-token";
import { resetDatabase } from "@/test/db";

const ITEMS_URL = "http://test/api/cart/items";

type ItemContext = { params: Promise<{ variantId: string }> };

beforeEach(async () => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
  await resetDatabase();
});

let sequence = 0;

async function makeUser() {
  const [user] = await db
    .insert(users)
    .values({
      name: "Cart API User",
      email: `cart-api-${++sequence}@example.com`,
    })
    .returning();
  return user;
}

async function makeVariant(options: { publish?: boolean } = {}) {
  const label = `a${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Cart API ${label}`,
    slug: `cart-api-${label}`,
  });
  const product = await productService.createProduct({
    name: `Cart API Product ${label}`,
    slug: `cart-api-product-${label}`,
    categoryIds: [category.id],
  });
  const variant = await variantService.createVariant(product.id, {
    sku: `CART-API-${label}`,
    price: 500,
  });

  if (options.publish !== false) {
    await productService.publishProduct(product.id);
  }

  return { category, product, variant };
}

async function makeBulkVariants(count: number) {
  const label = `ab${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Cart API Bulk ${label}`,
    slug: `cart-api-bulk-${label}`,
  });
  const product = await productService.createProduct({
    name: `Cart API Bulk ${label}`,
    slug: `cart-api-bulk-product-${label}`,
    categoryIds: [category.id],
  });
  const rows = await db
    .insert(variants)
    .values(
      Array.from({ length: count }, (_, index) => ({
        product_id: product.id,
        sku: `CART-API-BULK-${label}-${index}`,
        price: 100,
      })),
    )
    .returning();
  await productService.publishProduct(product.id);
  return rows;
}

function cookieHeader(token: string): string {
  return `${GUEST_CART_COOKIE_NAME}=${token}`;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function getCookieValue(setCookie: string): string {
  const pair = setCookie.split(";")[0];
  return pair.slice(pair.indexOf("=") + 1);
}

function itemContext(variantId: string): ItemContext {
  return { params: Promise.resolve({ variantId }) };
}

function postRequest(body: unknown, cookie?: string): Request {
  return new Request(ITEMS_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cookie !== undefined ? { cookie } : {}),
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function itemRequest(method: "PATCH" | "DELETE", variantId: string, body?: unknown, cookie?: string): Request {
  return new Request(`${ITEMS_URL}/${variantId}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(cookie !== undefined ? { cookie } : {}),
    },
    ...(body !== undefined
      ? { body: typeof body === "string" ? body : JSON.stringify(body) }
      : {}),
  });
}

describe("POST /api/cart/items", () => {
  it("creates a guest cart, sets a 30-day cookie, and stores only the hash", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      const { variant } = await makeVariant();

      const response = await POST(
        postRequest({ variantId: variant.id, quantity: 2 }),
        undefined,
      );

      expect(response.status).toBe(200);
      const setCookie = response.headers.get("set-cookie");
      expect(setCookie).not.toBeNull();
      expect(setCookie).toContain("HttpOnly");
      expect(setCookie).toContain("SameSite=Lax");
      expect(setCookie).toContain("Path=/");
      expect(setCookie).toContain("Max-Age=2592000");
      expect(setCookie).toContain("Secure");

      const token = getCookieValue(setCookie!);
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

      const cartRows = await db.select().from(carts);
      expect(cartRows).toHaveLength(1);
      expect(cartRows[0].token_hash).toBe(sha256(token));
      expect(JSON.stringify(cartRows)).not.toContain(token);
      expect(JSON.stringify(await db.select().from(cartItems))).not.toContain(
        token,
      );

      const body = await response.json();
      expect(body.lines).toHaveLength(1);
      expect(body.lines[0]).toMatchObject({
        variantId: variant.id,
        quantity: 2,
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("increments the same cart line and does not re-issue the cookie", async () => {
    const { variant } = await makeVariant();

    const first = await POST(
      postRequest({ variantId: variant.id, quantity: 2 }),
      undefined,
    );
    const token = getCookieValue(first.headers.get("set-cookie")!);

    const second = await POST(
      postRequest({ variantId: variant.id, quantity: 3 }, cookieHeader(token)),
      undefined,
    );

    expect(second.status).toBe(200);
    expect(second.headers.get("set-cookie")).toBeNull();

    expect(await db.select().from(carts)).toHaveLength(1);
    const rows = await db.select().from(cartItems);
    expect(rows).toHaveLength(1);
    expect(rows[0].quantity).toBe(5);

    expect((await second.json()).lines[0].quantity).toBe(5);
  });

  it("treats a garbage cookie as absent and issues a fresh one", async () => {
    const { variant } = await makeVariant();

    const response = await POST(
      postRequest(
        { variantId: variant.id, quantity: 1 },
        cookieHeader("not-a-valid-token"),
      ),
      undefined,
    );

    expect(response.status).toBe(200);
    const setCookie = response.headers.get("set-cookie");
    expect(setCookie).not.toBeNull();

    const token = getCookieValue(setCookie!);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const cartRows = await db.select().from(carts);
    expect(cartRows).toHaveLength(1);
    expect(cartRows[0].token_hash).toBe(sha256(token));
    expect(cartRows[0].token_hash).not.toBe(sha256("not-a-valid-token"));
  });

  it("returns 400, no cookie, and no cart for invalid bodies", async () => {
    const { variant } = await makeVariant();

    const cases: Array<{ label: string; body: unknown }> = [
      { label: "missing variantId", body: { quantity: 1 } },
      { label: "quantity 0", body: { variantId: variant.id, quantity: 0 } },
      {
        label: "quantity 1000",
        body: { variantId: variant.id, quantity: 1000 },
      },
      { label: "quantity 1.5", body: { variantId: variant.id, quantity: 1.5 } },
      { label: "non-JSON body", body: "not json" },
    ];

    for (const testCase of cases) {
      const response = await POST(postRequest(testCase.body), undefined);

      expect(response.status, testCase.label).toBe(400);
      expect((await response.json()).error.code, testCase.label).toBe(
        "BAD_REQUEST",
      );
      expect(response.headers.get("set-cookie"), testCase.label).toBeNull();
    }

    expect(await db.select().from(carts)).toHaveLength(0);
  });

  it("returns 404, no cookie, and no cart for unknown or non-purchasable variants", async () => {
    const draft = await makeVariant({ publish: false });

    for (const variantId of [draft.variant.id, crypto.randomUUID()]) {
      const response = await POST(
        postRequest({ variantId, quantity: 1 }),
        undefined,
      );

      expect(response.status).toBe(404);
      expect((await response.json()).error.code).toBe("NOT_FOUND");
      expect(response.headers.get("set-cookie")).toBeNull();
    }

    expect(await db.select().from(carts)).toHaveLength(0);
  });

  it("maps the full-cart and 999-overflow invariants to 422 with the cart unchanged", async () => {
    const bulk = await makeBulkVariants(51);

    const first = await POST(
      postRequest({ variantId: bulk[0].id, quantity: 1 }),
      undefined,
    );
    const token = getCookieValue(first.headers.get("set-cookie")!);
    const [cart] = await db.select().from(carts);
    await db.insert(cartItems).values(
      bulk.slice(1, 50).map((variant) => ({
        cart_id: cart.id,
        variant_id: variant.id,
        quantity: 1,
      })),
    );
    expect(await db.select().from(cartItems)).toHaveLength(50);

    const full = await POST(
      postRequest({ variantId: bulk[50].id, quantity: 1 }, cookieHeader(token)),
      undefined,
    );
    expect(full.status).toBe(422);
    expect((await full.json()).error.code).toBe("INVARIANT_VIOLATION");
    expect(full.headers.get("set-cookie")).toBeNull();
    expect(await db.select().from(cartItems)).toHaveLength(50);

    const overflow = await POST(
      postRequest({ variantId: bulk[0].id, quantity: 999 }, cookieHeader(token)),
      undefined,
    );
    expect(overflow.status).toBe(422);
    expect((await overflow.json()).error.code).toBe("INVARIANT_VIOLATION");
    expect(overflow.headers.get("set-cookie")).toBeNull();

    const [line] = await db
      .select()
      .from(cartItems)
      .where(eq(cartItems.variant_id, bulk[0].id));
    expect(line.quantity).toBe(1);
  });

  it("merges a stale guest cart into a signed-in cart and clears the cookie", async () => {
    const user = await makeUser();
    const first = await makeVariant();
    const second = await makeVariant();

    const guestResponse = await POST(
      postRequest({ variantId: first.variant.id, quantity: 2 }),
      undefined,
    );
    const token = getCookieValue(guestResponse.headers.get("set-cookie")!);

    getSession.mockResolvedValue({
      user: { id: user.id, role: "customer" },
      session: {},
    });

    const merged = await POST(
      postRequest(
        { variantId: second.variant.id, quantity: 1 },
        cookieHeader(token),
      ),
      undefined,
    );

    expect(merged.status).toBe(200);
    const setCookie = merged.headers.get("set-cookie");
    expect(setCookie).not.toBeNull();
    expect(setCookie).toContain("Max-Age=0");

    const cartRows = await db.select().from(carts);
    expect(cartRows).toHaveLength(1);
    expect(cartRows[0].user_id).toBe(user.id);
    expect(cartRows[0].token_hash).toBeNull();

    const lines = await db
      .select()
      .from(cartItems)
      .where(eq(cartItems.cart_id, cartRows[0].id));
    expect(lines).toHaveLength(2);
    expect(
      lines.find((line) => line.variant_id === first.variant.id)?.quantity,
    ).toBe(2);
    expect(
      lines.find((line) => line.variant_id === second.variant.id)?.quantity,
    ).toBe(1);

    expect((await merged.json()).lines).toHaveLength(2);
  });

  it("does not set a cookie for a signed-in customer without a guest cookie", async () => {
    const user = await makeUser();
    const { variant } = await makeVariant();

    getSession.mockResolvedValue({
      user: { id: user.id, role: "customer" },
      session: {},
    });

    const response = await POST(
      postRequest({ variantId: variant.id, quantity: 1 }),
      undefined,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();

    const [cart] = await db.select().from(carts);
    expect(cart.user_id).toBe(user.id);
  });

  it("keeps two guest carts isolated", async () => {
    const first = await makeVariant();
    const second = await makeVariant();

    const responseA = await POST(
      postRequest({ variantId: first.variant.id, quantity: 1 }),
      undefined,
    );
    const tokenA = getCookieValue(responseA.headers.get("set-cookie")!);

    const responseB = await POST(
      postRequest({ variantId: second.variant.id, quantity: 1 }),
      undefined,
    );

    expect(await db.select().from(carts)).toHaveLength(2);

    expect(
      (await responseA.json()).lines.map(
        (line: { variantId: string }) => line.variantId,
      ),
    ).toEqual([first.variant.id]);
    expect(
      (await responseB.json()).lines.map(
        (line: { variantId: string }) => line.variantId,
      ),
    ).toEqual([second.variant.id]);

    const crossCart = await PATCH(
      itemRequest(
        "PATCH",
        second.variant.id,
        { quantity: 2 },
        cookieHeader(tokenA),
      ),
      itemContext(second.variant.id),
    );

    expect(crossCart.status).toBe(404);
    expect(await db.select().from(cartItems)).toHaveLength(2);
  });
});

describe("PATCH /api/cart/items/[variantId]", () => {
  it("sets an absolute quantity", async () => {
    const { variant } = await makeVariant();

    const added = await POST(
      postRequest({ variantId: variant.id, quantity: 2 }),
      undefined,
    );
    const token = getCookieValue(added.headers.get("set-cookie")!);

    const response = await PATCH(
      itemRequest(
        "PATCH",
        variant.id,
        { quantity: 7 },
        cookieHeader(token),
      ),
      itemContext(variant.id),
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.lines[0].quantity).toBe(7);

    const [line] = await db.select().from(cartItems);
    expect(line.quantity).toBe(7);
  });

  it("returns 404 for a line that is not in the cart", async () => {
    const first = await makeVariant();
    const second = await makeVariant();

    const added = await POST(
      postRequest({ variantId: first.variant.id, quantity: 2 }),
      undefined,
    );
    const token = getCookieValue(added.headers.get("set-cookie")!);

    const response = await PATCH(
      itemRequest(
        "PATCH",
        second.variant.id,
        { quantity: 3 },
        cookieHeader(token),
      ),
      itemContext(second.variant.id),
    );

    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("NOT_FOUND");
    expect(await db.select().from(cartItems)).toHaveLength(1);
  });

  it("returns 404 without identity and creates no cart", async () => {
    const { variant } = await makeVariant();

    const response = await PATCH(
      itemRequest("PATCH", variant.id, { quantity: 2 }),
      itemContext(variant.id),
    );

    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("NOT_FOUND");
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(await db.select().from(carts)).toHaveLength(0);
  });

  it("returns 400 for a non-UUID path param", async () => {
    const response = await PATCH(
      itemRequest("PATCH", "not-a-uuid", { quantity: 2 }),
      itemContext("not-a-uuid"),
    );

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("BAD_REQUEST");
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});

describe("DELETE /api/cart/items/[variantId]", () => {
  it("removes a line", async () => {
    const { variant } = await makeVariant();

    const added = await POST(
      postRequest({ variantId: variant.id, quantity: 1 }),
      undefined,
    );
    const token = getCookieValue(added.headers.get("set-cookie")!);

    const response = await DELETE(
      itemRequest("DELETE", variant.id, undefined, cookieHeader(token)),
      itemContext(variant.id),
    );

    expect(response.status).toBe(200);
    expect((await response.json()).lines).toHaveLength(0);
    expect(await db.select().from(cartItems)).toHaveLength(0);
  });

  it("returns 200 for a missing line", async () => {
    const first = await makeVariant();
    const second = await makeVariant();

    const added = await POST(
      postRequest({ variantId: first.variant.id, quantity: 1 }),
      undefined,
    );
    const token = getCookieValue(added.headers.get("set-cookie")!);

    const response = await DELETE(
      itemRequest("DELETE", second.variant.id, undefined, cookieHeader(token)),
      itemContext(second.variant.id),
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.lines.map((line: { variantId: string }) => line.variantId)).toEqual(
      [first.variant.id],
    );
    expect(await db.select().from(cartItems)).toHaveLength(1);
  });

  it("returns 200 with an empty cart without identity and creates no cart", async () => {
    const variantId = crypto.randomUUID();

    const response = await DELETE(
      itemRequest("DELETE", variantId),
      itemContext(variantId),
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ lines: [], itemCount: 0, subtotal: 0 });
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(await db.select().from(carts)).toHaveLength(0);
  });

  it("returns 400 for a non-UUID path param", async () => {
    const response = await DELETE(
      itemRequest("DELETE", "not-a-uuid"),
      itemContext("not-a-uuid"),
    );

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("BAD_REQUEST");
  });
});

describe("cart response caching", () => {
  it("marks every cart response Cache-Control: no-store", async () => {
    const { variant } = await makeVariant();

    const added = await POST(
      postRequest({ variantId: variant.id, quantity: 1 }),
      undefined,
    );
    expect(added.headers.get("cache-control")).toBe("no-store");
    const token = getCookieValue(added.headers.get("set-cookie")!);

    const patched = await PATCH(
      itemRequest("PATCH", variant.id, { quantity: 2 }, cookieHeader(token)),
      itemContext(variant.id),
    );
    expect(patched.headers.get("cache-control")).toBe("no-store");

    const removed = await DELETE(
      itemRequest("DELETE", variant.id, undefined, cookieHeader(token)),
      itemContext(variant.id),
    );
    expect(removed.headers.get("cache-control")).toBe("no-store");

    const noIdentityId = crypto.randomUUID();
    const empty = await DELETE(
      itemRequest("DELETE", noIdentityId),
      itemContext(noIdentityId),
    );
    expect(empty.headers.get("cache-control")).toBe("no-store");
  });
});
