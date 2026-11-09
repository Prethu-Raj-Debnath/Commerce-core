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

import OrdersPage, {
  metadata as ordersMetadata,
} from "@/app/(storefront)/orders/page";
import { db } from "@/lib/db/client";
import { carts, orders, users } from "@/lib/db/schema";
import { formatPrice } from "@/lib/utils";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import { generateGuestToken } from "@/modules/cart/guest-token";
import * as cartService from "@/modules/cart/services/cart-service";
import type { CartIdentity } from "@/modules/cart/services/cart-service";
import { createPendingOrder } from "@/modules/checkout/services/checkout-service";
import type { CheckoutInput } from "@/modules/checkout/validation";
import * as inventoryService from "@/modules/inventory/service";
import {
  claimGuestOrdersByEmail,
  getOrderForViewer,
  listOrdersForUser,
} from "@/modules/orders/services/order-service";
import { resetDatabase } from "@/test/db";

beforeEach(async () => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
  await resetDatabase();
});

type OrderStatus = (typeof orders.$inferSelect)["status"];

/** redirect() rejects with a Next-managed digest; anything else must fail. */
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

let sequence = 0;

async function makeUser(
  name = "Order History User",
  email = `order-history-${++sequence}@example.com`,
) {
  const [user] = await db
    .insert(users)
    .values({
      name,
      email,
    })
    .returning();
  return user;
}

async function makeVariant(
  options: { price?: number; stock?: number; productName?: string } = {},
) {
  const label = `oh${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Order History ${label}`,
    slug: `order-history-${label}`,
  });
  const product = await productService.createProduct({
    name: options.productName ?? `Order History Product ${label}`,
    slug: `order-history-product-${label}`,
    categoryIds: [category.id],
  });

  const variant = await variantService.createVariant(product.id, {
    sku: `ORDER-HISTORY-${label}`,
    price: options.price ?? 500,
  });

  await productService.publishProduct(product.id);
  await inventoryService.setQuantity(variant.id, options.stock ?? 10);

  return { category, product, variant };
}

function guestIdentity(): CartIdentity {
  const { tokenHash } = generateGuestToken();
  return { userId: null, guestTokenHash: tokenHash };
}

function validInput(
  shipping: Partial<CheckoutInput["shipping"]> = {},
  email = "buyer@example.com",
): CheckoutInput {
  return {
    email,
    shipping: {
      name: "Ada Lovelace",
      line1: "1 Analytical Way",
      line2: undefined,
      city: "London",
      region: undefined,
      postalCode: "SW1A 1AA",
      country: "GB",
      ...shipping,
    },
  };
}

type ItemSpec = { quantity: number; price?: number; productName?: string };

async function makeOrder(
  options: {
    user?: { id: string };
    items?: ItemSpec[];
    shipping?: Partial<CheckoutInput["shipping"]>;
    email?: string;
  } = {},
) {
  const itemSpecs = options.items ?? [{ quantity: 1 }];
  const identity: CartIdentity =
    options.user !== undefined
      ? { userId: options.user.id, guestTokenHash: null }
      : guestIdentity();

  const variants: Awaited<ReturnType<typeof makeVariant>>[] = [];

  for (const spec of itemSpecs) {
    const fixture = await makeVariant({
      price: spec.price,
      productName: spec.productName,
    });
    await cartService.addItem(identity, {
      variantId: fixture.variant.id,
      quantity: spec.quantity,
    });
    variants.push(fixture);
  }

  const order = await createPendingOrder(
    identity,
    validInput(options.shipping, options.email),
  );

  return { variants, identity, order };
}

async function markStatus(
  orderId: string,
  status: OrderStatus,
): Promise<void> {
  await db.update(orders).set({ status }).where(eq(orders.id, orderId));
}

/**
 * A customer has one live cart. Deleting it after an order (the order keeps
 * the snapshot; its cart_id is set null) lets the next fixture use a fresh cart
 * instead of re-checking-out the previous lines.
 */
async function endCheckout(userId: string): Promise<void> {
  await db.delete(carts).where(eq(carts.user_id, userId));
}

function signIn(userId: string, email = "viewer@example.com"): void {
  getSession.mockResolvedValue({
    user: { id: userId, email, role: "customer" },
    session: {},
  });
}

function signInVerified(userId: string, email: string): void {
  getSession.mockResolvedValue({
    user: { id: userId, email, emailVerified: true, role: "customer" },
    session: {},
  });
}

function renderPage(node: React.ReactNode): string {
  return renderToStaticMarkup(node);
}

async function renderOrdersPage(): Promise<string> {
  return renderPage(await OrdersPage());
}

describe("order history — visibility", () => {
  it("lists only the viewer's own orders, never another user's or a guest's", async () => {
    const viewer = await makeUser("Viewer");
    const other = await makeUser("Other");

    const own = await makeOrder({ user: viewer });
    const otherOrder = await makeOrder({ user: other });
    const guest = await makeOrder({});

    await markStatus(own.order.orderId, "paid");
    await markStatus(otherOrder.order.orderId, "paid");
    await markStatus(guest.order.orderId, "paid");

    signIn(viewer.id);
    const html = await renderOrdersPage();

    expect(html).toContain(`ORD-${own.order.orderNumber}`);
    expect(html).not.toContain(`ORD-${otherOrder.order.orderNumber}`);
    expect(html).not.toContain(`ORD-${guest.order.orderNumber}`);
  });

  it("lists paid, shipped, and delivered orders only", async () => {
    const viewer = await makeUser();
    const statuses = [
      "pending",
      "paid",
      "cancelled",
      "shipped",
      "delivered",
    ] as const;

    // Bulk insert keeps this within the test timeout; the listing rule under
    // test is the status filter, not the checkout write path.
    const inserted = await db
      .insert(orders)
      .values(
        statuses.map((status) => ({
          user_id: viewer.id,
          email: `status-${status}@example.com`,
          status,
          subtotal: 500,
          shipping_total: 500,
          total: 1000,
          shipping_name: "Status Buyer",
          shipping_line1: "1 Status Street",
          shipping_city: "London",
          shipping_postal_code: "SW1A 1AA",
          shipping_country: "GB",
        })),
      )
      .returning({ orderNumber: orders.order_number });

    signIn(viewer.id);
    const html = await renderOrdersPage();

    inserted.forEach(({ orderNumber }, index) => {
      const status = statuses[index];
      const marker = `ORD-${orderNumber}`;
      if (status === "paid" || status === "shipped" || status === "delivered") {
        expect(html, status).toContain(marker);
      } else {
        expect(html, status).not.toContain(marker);
      }
    });
  });
});

describe("order history — ordering", () => {
  it("is newest first with identical created_at ties broken by order number", async () => {
    const viewer = await makeUser();
    const oldest = await makeOrder({ user: viewer });
    await markStatus(oldest.order.orderId, "paid");
    await endCheckout(viewer.id);

    const newest = await makeOrder({ user: viewer });
    await markStatus(newest.order.orderId, "paid");
    await endCheckout(viewer.id);

    const tieLow = await makeOrder({ user: viewer });
    await markStatus(tieLow.order.orderId, "paid");
    await endCheckout(viewer.id);

    const tieHigh = await makeOrder({ user: viewer });
    await markStatus(tieHigh.order.orderId, "paid");
    await endCheckout(viewer.id);

    const tieTime = new Date("2026-01-15T12:00:00.000Z");
    await db
      .update(orders)
      .set({ created_at: new Date("2025-12-01T12:00:00.000Z") })
      .where(eq(orders.id, oldest.order.orderId));
    await db
      .update(orders)
      .set({ created_at: new Date("2026-02-01T12:00:00.000Z") })
      .where(eq(orders.id, newest.order.orderId));
    await db
      .update(orders)
      .set({ created_at: tieTime })
      .where(eq(orders.id, tieLow.order.orderId));
    await db
      .update(orders)
      .set({ created_at: tieTime })
      .where(eq(orders.id, tieHigh.order.orderId));

    // order_number ascends with creation, so tieHigh must win the tie.
    expect(tieHigh.order.orderNumber).toBeGreaterThan(tieLow.order.orderNumber);

    signIn(viewer.id);
    const html = await renderOrdersPage();

    const indexes = [
      newest.order.orderNumber,
      tieHigh.order.orderNumber,
      tieLow.order.orderNumber,
      oldest.order.orderNumber,
    ].map((orderNumber) => html.indexOf(`href="/orders/${orderNumber}"`));

    for (const index of indexes) {
      expect(index).toBeGreaterThanOrEqual(0);
    }
    for (let i = 1; i < indexes.length; i += 1) {
      expect(indexes[i]).toBeGreaterThan(indexes[i - 1]);
    }
  });
});

describe("order history — line counts and totals", () => {
  it("sums quantities across lines and keeps the stored total after a price change", async () => {
    const viewer = await makeUser();
    const fixture = await makeOrder({
      user: viewer,
      items: [
        { quantity: 2, price: 500 },
        { quantity: 3, price: 250 },
      ],
    });
    await markStatus(fixture.order.orderId, "paid");

    signIn(viewer.id);
    const before = await renderOrdersPage();

    expect(before).toContain("5 items");
    expect(before).toContain(formatPrice(fixture.order.total));

    const [row] = await db
      .select({ total: orders.total })
      .from(orders)
      .where(eq(orders.id, fixture.order.orderId));
    expect(row?.total).toBe(fixture.order.total);

    await variantService.updateVariant(fixture.variants[0].variant.id, {
      price: 9999,
    });

    const after = await renderOrdersPage();
    expect(after).toContain("5 items");
    expect(after).toContain(formatPrice(fixture.order.total));
    expect(after).not.toContain(formatPrice(9999 * 2 + 250 * 3));
  });
});

describe("order history — safe links", () => {
  it("links by order number only and exposes no tokens, ids, email, or address", async () => {
    const viewer = await makeUser("Privacy Viewer");
    const viewerOrder = await makeOrder({
      user: viewer,
      shipping: { name: "Private Name", line1: "42 Secret Street" },
    });
    await markStatus(viewerOrder.order.orderId, "paid");

    const guest = await makeOrder({});
    if (guest.order.accessToken === null) {
      throw new Error("Expected a guest access token fixture.");
    }
    await markStatus(guest.order.orderId, "paid");

    const [row] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, viewerOrder.order.orderId));
    if (!row || row.cart_id === null) {
      throw new Error("Expected the customer order to reference a cart.");
    }

    signIn(viewer.id);
    const html = await renderOrdersPage();

    expect(html).toContain(`href="/orders/${viewerOrder.order.orderNumber}"`);
    expect(html).not.toContain(`href="/orders/${guest.order.orderNumber}"`);

    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map(
      (match) => match[1],
    );
    for (const href of hrefs) {
      expect(href).not.toContain("?");
      expect(href).not.toContain("token");
    }

    for (const secret of [
      viewer.id,
      row.id,
      row.cart_id,
      row.email,
      row.shipping_name,
      row.shipping_line1,
      guest.order.accessToken,
    ]) {
      expect(html).not.toContain(secret);
    }
  });
});

describe("order history — sign-in and empty state", () => {
  it("redirects a signed-out visitor to sign-in with /orders as the return path", async () => {
    getSession.mockResolvedValue(null);

    await expectRedirect(
      OrdersPage(),
      "/sign-in?callbackUrl=%2Forders",
    );
  });

  it("renders the empty state with a link to the catalog", async () => {
    const viewer = await makeUser();
    signIn(viewer.id);

    const html = await renderOrdersPage();

    expect(html).toContain("You have no orders yet.");
    expect(html).toContain('href="/products"');
    expect(html).not.toContain("Showing your");
  });
});

describe("order history — limits", () => {
  it("returns exactly the requested number of rows at the service level", async () => {
    const viewer = await makeUser();

    for (let i = 0; i < 3; i += 1) {
      const fixture = await makeOrder({ user: viewer });
      await markStatus(fixture.order.orderId, "paid");
      await endCheckout(viewer.id);
    }

    const rows = await listOrdersForUser(db, viewer.id, 2);
    expect(rows).toHaveLength(2);
  });

  it("shows the 50-order window note when the page is full", async () => {
    const viewer = await makeUser();
    signIn(viewer.id);

    // One bulk insert keeps this fast enough to render the page itself.
    await db.insert(orders).values(
      Array.from({ length: 50 }, (_, index) => ({
        user_id: viewer.id,
        email: `bulk-${index}@example.com`,
        status: "paid" as const,
        subtotal: 500,
        shipping_total: 500,
        total: 1000,
        shipping_name: "Bulk Buyer",
        shipping_line1: `${index} Bulk Street`,
        shipping_city: "London",
        shipping_postal_code: "SW1A 1AA",
        shipping_country: "GB",
      })),
    );

    const html = await renderOrdersPage();

    expect(html).toContain("Showing your 50 most recent orders.");
  });
});

describe("order history — query shape and metadata", () => {
  it("populates itemCount for every row from the single listing query", async () => {
    const viewer = await makeUser();
    const first = await makeOrder({
      user: viewer,
      items: [{ quantity: 2 }, { quantity: 1 }],
    });
    await markStatus(first.order.orderId, "paid");
    await endCheckout(viewer.id);

    const second = await makeOrder({
      user: viewer,
      items: [{ quantity: 4 }],
    });
    await markStatus(second.order.orderId, "paid");
    await endCheckout(viewer.id);

    // This repo has no query-count tooling. The listing is one aggregated
    // SELECT by construction; what can be asserted is that every row already
    // carries its count and no per-row follow-up is needed.
    const rows = await listOrdersForUser(db, viewer.id);
    expect(rows).toHaveLength(2);

    const byNumber = new Map(rows.map((row) => [row.orderNumber, row]));
    expect(byNumber.get(first.order.orderNumber)?.itemCount).toBe(3);
    expect(byNumber.get(second.order.orderNumber)?.itemCount).toBe(4);

    for (const row of rows) {
      expect(Number.isInteger(row.itemCount)).toBe(true);
      expect(row.itemCount).toBeGreaterThan(0);
    }
  });

  it("marks the history page noindex and no-referrer", () => {
    expect(ordersMetadata.title).toBe("Your orders");
    expect(ordersMetadata.robots).toEqual({ index: false, follow: false });
    expect(ordersMetadata.referrer).toBe("no-referrer");
  });
});

async function orderRow(orderId: string) {
  const [row] = await db
    .select()
    .from(orders)
    .where(eq(orders.id, orderId));
  return row ?? null;
}

describe("order history — guest order claiming (DEC-052)", () => {
  it("a verified user claims matching guest orders case-insensitively", async () => {
    const viewer = await makeUser("Verified Viewer", "buyer@example.com");
    const guest = await makeOrder({ email: "buyer@example.com" });
    await markStatus(guest.order.orderId, "paid");
    // Checkout normalises emails; write mixed case to prove matching uses
    // lower(email) rather than an exact string comparison.
    await db
      .update(orders)
      .set({ email: "Buyer@Example.com" })
      .where(eq(orders.id, guest.order.orderId));

    signInVerified(viewer.id, viewer.email);
    const html = await renderOrdersPage();

    expect(html).toContain(`ORD-${guest.order.orderNumber}`);
    const row = await orderRow(guest.order.orderId);
    expect(row?.user_id).toBe(viewer.id);
    expect(row?.email).toBe("Buyer@Example.com");
  });

  it("an unverified user claims nothing", async () => {
    const viewer = await makeUser("Unverified Viewer", "buyer@example.com");
    const guest = await makeOrder({ email: "buyer@example.com" });
    await markStatus(guest.order.orderId, "paid");

    signIn(viewer.id, viewer.email);
    const html = await renderOrdersPage();

    expect(html).not.toContain(`ORD-${guest.order.orderNumber}`);
    expect((await orderRow(guest.order.orderId))?.user_id).toBeNull();
  });

  it("leaves other users' orders and different-email guest orders untouched", async () => {
    const viewer = await makeUser("Verified Viewer", "buyer@example.com");
    const other = await makeUser("Other Buyer", "other@example.com");

    const matching = await makeOrder({ email: "buyer@example.com" });
    const different = await makeOrder({ email: "different@example.com" });
    const otherOrder = await makeOrder({ user: other });
    await markStatus(matching.order.orderId, "paid");
    await markStatus(different.order.orderId, "paid");
    await markStatus(otherOrder.order.orderId, "paid");

    signInVerified(viewer.id, viewer.email);
    const html = await renderOrdersPage();

    expect(html).toContain(`ORD-${matching.order.orderNumber}`);
    expect(html).not.toContain(`ORD-${different.order.orderNumber}`);
    expect(html).not.toContain(`ORD-${otherOrder.order.orderNumber}`);

    expect((await orderRow(matching.order.orderId))?.user_id).toBe(viewer.id);
    expect((await orderRow(different.order.orderId))?.user_id).toBeNull();
    expect((await orderRow(otherOrder.order.orderId))?.user_id).toBe(other.id);
  });

  it("a second claim run claims 0", async () => {
    const viewer = await makeUser("Verified Viewer", "buyer@example.com");
    const guest = await makeOrder({ email: "buyer@example.com" });
    await markStatus(guest.order.orderId, "paid");

    signInVerified(viewer.id, viewer.email);
    const html = await renderOrdersPage();
    expect(html).toContain(`ORD-${guest.order.orderNumber}`);

    const claimedAgain = await claimGuestOrdersByEmail(db, {
      userId: viewer.id,
      email: viewer.email,
    });
    expect(claimedAgain).toBe(0);
  });

  it("a claimed order stays viewable through its original guest token", async () => {
    const viewer = await makeUser("Verified Viewer", "buyer@example.com");
    const guest = await makeOrder({ email: "buyer@example.com" });
    const guestToken = guest.order.accessToken;
    if (guestToken === null) {
      throw new Error("Expected a guest access token fixture.");
    }
    await markStatus(guest.order.orderId, "paid");

    signInVerified(viewer.id, viewer.email);
    await renderOrdersPage();

    const row = await orderRow(guest.order.orderId);
    expect(row?.user_id).toBe(viewer.id);
    expect(row?.access_token).toBe(guestToken);

    const view = await getOrderForViewer(db, {
      orderNumber: guest.order.orderNumber,
      userId: null,
      accessToken: guestToken,
    });
    expect(view?.orderNumber).toBe(guest.order.orderNumber);
  });
});
