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

import CheckoutSuccessPage, {
  metadata as successMetadata,
} from "@/app/(storefront)/checkout/success/page";
import OrderPage, {
  metadata as orderMetadata,
} from "@/app/(storefront)/orders/[orderNumber]/page";
import type { SearchParams } from "@/components/storefront/pagination";
import { db } from "@/lib/db/client";
import { orders, payments, users } from "@/lib/db/schema";
import { formatPrice } from "@/lib/utils";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as optionService from "@/modules/catalog/services/option-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import { generateGuestToken } from "@/modules/cart/guest-token";
import * as cartService from "@/modules/cart/services/cart-service";
import type { CartIdentity } from "@/modules/cart/services/cart-service";
import { createPendingOrder } from "@/modules/checkout/services/checkout-service";
import type { CheckoutInput } from "@/modules/checkout/validation";
import * as inventoryService from "@/modules/inventory/service";
import { getOrderForViewer } from "@/modules/orders/services/order-service";
import { resetDatabase } from "@/test/db";

beforeEach(async () => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
  await resetDatabase();
});

/** notFound() rejects with a Next-managed digest; anything else must fail. */
async function expectNotFound(promise: Promise<unknown>): Promise<void> {
  const error = await promise.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).not.toBeNull();
  const digest = String((error as { digest?: string }).digest ?? "");
  expect(digest).toMatch(/NEXT.*(NOT_FOUND|404)/);
}

let sequence = 0;

async function makeUser(name = "Order View User") {
  const [user] = await db
    .insert(users)
    .values({
      name,
      email: `order-view-${++sequence}@example.com`,
    })
    .returning();
  return user;
}

async function makeVariant(
  options: {
    price?: number;
    stock?: number;
    withOption?: boolean;
    productName?: string;
  } = {},
) {
  const label = `ov${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Order View ${label}`,
    slug: `order-view-${label}`,
  });
  const product = await productService.createProduct({
    name: options.productName ?? `Order View Product ${label}`,
    slug: `order-view-product-${label}`,
    categoryIds: [category.id],
  });

  let optionValueId: string | null = null;
  if (options.withOption) {
    const option = await optionService.createOption(product.id, "Size");
    const value = await optionService.createOptionValue(option.id, "M");
    optionValueId = value.id;
  }

  const variant = await variantService.createVariant(product.id, {
    sku: `ORDER-VIEW-${label}`,
    price: options.price ?? 500,
    ...(optionValueId !== null ? { optionValueIds: [optionValueId] } : {}),
  });

  await productService.publishProduct(product.id);
  await inventoryService.setQuantity(variant.id, options.stock ?? 10);

  return { category, product, variant, optionValueId };
}

function guestIdentity(): CartIdentity {
  const { tokenHash } = generateGuestToken();
  return { userId: null, guestTokenHash: tokenHash };
}

function validInput(
  shipping: Partial<CheckoutInput["shipping"]> = {},
): CheckoutInput {
  return {
    email: "buyer@example.com",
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

async function makeOrder(
  options: {
    user?: { id: string };
    price?: number;
    quantity?: number;
    withOption?: boolean;
    productName?: string;
    shipping?: Partial<CheckoutInput["shipping"]>;
  } = {},
) {
  const fixture = await makeVariant(options);
  const identity: CartIdentity =
    options.user !== undefined
      ? { userId: options.user.id, guestTokenHash: null }
      : guestIdentity();

  await cartService.addItem(identity, {
    variantId: fixture.variant.id,
    quantity: options.quantity ?? 1,
  });

  const order = await createPendingOrder(
    identity,
    validInput(options.shipping),
  );

  return { ...fixture, identity, order };
}

function requireGuestToken(token: string | null): string {
  if (token === null) {
    throw new Error("Expected a guest order access token.");
  }
  return token;
}

function signIn(userId: string, email = "viewer@example.com"): void {
  getSession.mockResolvedValue({
    user: { id: userId, email, role: "customer" },
    session: {},
  });
}

async function renderOrderPage(
  orderNumber: string | number,
  searchParams: SearchParams = {},
): Promise<string> {
  const node = await OrderPage({
    params: Promise.resolve({ orderNumber: String(orderNumber) }),
    searchParams: Promise.resolve(searchParams),
  });
  return renderToStaticMarkup(node);
}

async function renderSuccessPage(
  searchParams: SearchParams = {},
): Promise<string> {
  const node = await CheckoutSuccessPage({
    searchParams: Promise.resolve(searchParams),
  });
  return renderToStaticMarkup(node);
}

describe("order viewing — access", () => {
  it("renders a guest order with its own token and rejects every other access path", async () => {
    const { product, order } = await makeOrder({ price: 500, quantity: 2 });
    const token = requireGuestToken(order.accessToken);
    const other = await makeOrder({ price: 700, quantity: 1 });

    const html = await renderOrderPage(order.orderNumber, { token });

    expect(html).toContain(product.name);
    expect(html).toContain(`ORD-${order.orderNumber}`);
    expect(html).toContain("Shipping address");
    expect(html).toContain('href="/products"');
    expect(html).not.toContain('href="/orders"');

    await expectNotFound(
      renderOrderPage(order.orderNumber, { token: "A".repeat(43) }),
    );
    await expectNotFound(renderOrderPage(order.orderNumber));
    await expectNotFound(
      renderOrderPage(order.orderNumber, {
        token: requireGuestToken(other.order.accessToken),
      }),
    );
  });

  it("lets only the owner view a customer order", async () => {
    const owner = await makeUser();
    const otherUser = await makeUser();
    const { order } = await makeOrder({ user: owner });

    signIn(owner.id);
    const html = await renderOrderPage(order.orderNumber);
    expect(html).toContain(`ORD-${order.orderNumber}`);
    expect(html).toContain('href="/orders"');

    signIn(otherUser.id);
    await expectNotFound(renderOrderPage(order.orderNumber));

    getSession.mockResolvedValue(null);
    await expectNotFound(
      renderOrderPage(order.orderNumber, { token: "B".repeat(43) }),
    );

    // A customer order stores a NULL token; no supplied token can open it for
    // a non-owner.
    signIn(otherUser.id);
    await expectNotFound(
      renderOrderPage(order.orderNumber, { token: "C".repeat(43) }),
    );
  });

  it("404s unknown and malformed order numbers", async () => {
    const { order } = await makeOrder({});
    const token = requireGuestToken(order.accessToken);

    await expectNotFound(renderOrderPage(999_999_999, { token }));

    for (const bad of ["abc", "-1", "0", "1234567890"]) {
      await expectNotFound(renderOrderPage(bad, { token }));
      await expectNotFound(renderSuccessPage({ order: bad, token }));
    }

    await expectNotFound(renderSuccessPage({}));
  });

  it("ignores a malformed token but still lets the owner view", async () => {
    const owner = await makeUser();
    const { order } = await makeOrder({ user: owner });
    signIn(owner.id);

    const html = await renderOrderPage(order.orderNumber, {
      token: "not-a-valid-token",
    });

    expect(html).toContain(`ORD-${order.orderNumber}`);
  });
});

describe("order viewing — snapshot integrity", () => {
  it("shows the original name, price, and option label after catalog changes", async () => {
    const { product, variant, optionValueId, order } = await makeOrder({
      price: 500,
      quantity: 1,
      withOption: true,
    });
    if (optionValueId === null) {
      throw new Error("Expected an option value fixture.");
    }
    const token = requireGuestToken(order.accessToken);

    const before = await renderOrderPage(order.orderNumber, { token });
    expect(before).toContain(product.name);
    expect(before).toContain("Size: M");
    expect(before).toContain(formatPrice(500));

    await productService.updateProduct(product.id, { name: "Renamed Product" });
    await variantService.updateVariant(variant.id, {
      price: 999,
      optionValueIds: [],
    });
    await optionService.deleteOptionValue(optionValueId);

    const after = await renderOrderPage(order.orderNumber, { token });
    expect(after).toContain(product.name);
    expect(after).not.toContain("Renamed Product");
    expect(after).toContain("Size: M");
    expect(after).toContain(formatPrice(500));
    expect(after).not.toContain(formatPrice(999));
  });

  it("shows the stored subtotal, shipping, and total after a price change", async () => {
    const { variant, order } = await makeOrder({ price: 500, quantity: 2 });
    const token = requireGuestToken(order.accessToken);

    const before = await renderOrderPage(order.orderNumber, { token });
    expect(before).toContain(formatPrice(1000));
    expect(before).toContain(formatPrice(500));
    expect(before).toContain(formatPrice(1500));

    await variantService.updateVariant(variant.id, { price: 9999 });

    const after = await renderOrderPage(order.orderNumber, { token });
    expect(after).toContain(formatPrice(1500));
    expect(after).not.toContain(formatPrice(9999));
    expect(after).not.toContain(formatPrice(9999 * 2));
  });
});

describe("order viewing — presentation", () => {
  it("renders a banner per status and the refresher only while pending", async () => {
    const { order } = await makeOrder({});
    const token = requireGuestToken(order.accessToken);

    const pending = await renderOrderPage(order.orderNumber, { token });
    expect(pending).toContain("confirming your payment.");
    expect(pending).toContain("This can take a few seconds.");
    expect(pending).toContain("data-order-status-refresher");

    const cases = [
      ["paid", "Thank you! Your order is confirmed."],
      ["cancelled", "order was cancelled."],
      ["shipped", "Your order has shipped."],
      ["delivered", "Your order was delivered."],
    ] as const;

    for (const [status, text] of cases) {
      await db
        .update(orders)
        .set({ status })
        .where(eq(orders.id, order.orderId));

      const html = await renderOrderPage(order.orderNumber, { token });
      expect(html, status).toContain(text);
      expect(html, status).not.toContain("data-order-status-refresher");
    }
  });

  it("never exposes tokens, user ids, cart ids, or provider ids", async () => {
    const owner = await makeUser();
    const customer = await makeOrder({ user: owner });
    const guest = await makeOrder({});
    const guestToken = requireGuestToken(guest.order.accessToken);
    const [customerOrderRow] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, customer.order.orderId));
    const customerCartId = customerOrderRow.cart_id;
    if (customerCartId === null) {
      throw new Error("Expected the customer order to reference a cart.");
    }

    await db
      .update(payments)
      .set({
        provider_session_id: "cs_secret_session",
        provider_payment_intent_id: "pi_secret_intent",
      })
      .where(eq(payments.order_id, customer.order.orderId));

    const customerView = await getOrderForViewer(db, {
      orderNumber: customer.order.orderNumber,
      userId: owner.id,
      accessToken: null,
    });
    const guestView = await getOrderForViewer(db, {
      orderNumber: guest.order.orderNumber,
      userId: null,
      accessToken: guestToken,
    });

    if (customerView === null || guestView === null) {
      throw new Error("Expected both orders to be viewable.");
    }

    signIn(owner.id);
    const customerHtml = await renderOrderPage(customer.order.orderNumber);

    for (const secret of [
      owner.id,
      customer.order.orderId,
      customerCartId,
      "cs_secret_session",
      "pi_secret_intent",
    ]) {
      expect(JSON.stringify(customerView)).not.toContain(secret);
      expect(customerHtml).not.toContain(secret);
    }

    expect(JSON.stringify(guestView)).not.toContain(guestToken);
    const guestHtml = await renderOrderPage(guest.order.orderNumber, {
      token: guestToken,
    });
    expect(guestHtml).not.toContain(guestToken);
  });

  it("marks both pages noindex and no-referrer", () => {
    for (const metadata of [successMetadata, orderMetadata]) {
      expect(metadata.robots).toEqual({ index: false, follow: false });
      expect(metadata.referrer).toBe("no-referrer");
    }
  });

  it("renders the success page for a guest token and 404s without authorization", async () => {
    const { order } = await makeOrder({});
    const token = requireGuestToken(order.accessToken);

    const html = await renderSuccessPage({
      order: String(order.orderNumber),
      token,
    });
    expect(html).toContain("Order received");
    expect(html).toContain(`ORD-${order.orderNumber}`);

    getSession.mockResolvedValue(null);
    await expectNotFound(
      renderSuccessPage({ order: String(order.orderNumber) }),
    );
    await expectNotFound(
      renderSuccessPage({ order: String(order.orderNumber), token: "bad" }),
    );
  });

  it("shows guest-only recovery guidance on the success page without exposing the token", async () => {
    const { order } = await makeOrder({});
    const token = requireGuestToken(order.accessToken);

    const html = await renderSuccessPage({
      order: String(order.orderNumber),
      token,
    });

    expect(html).toContain("Keep your order link");
    expect(html).toContain(
      "We sent the order link to the email address you used at checkout.",
    );
    expect(html).toContain("Bookmark this page so you can come back to it.");
    expect(html).toContain('href="/orders/lookup"');
    expect(html).toContain("Find your order");
    expect(html).toContain('href="/sign-up?callbackUrl=%2Forders"');
    expect(html).toContain("Create an account with this email");
    expect(html).not.toContain(token);
  });

  it("does not show guest recovery guidance to a signed-in owner", async () => {
    const owner = await makeUser();
    const { order } = await makeOrder({ user: owner });
    signIn(owner.id);

    const html = await renderSuccessPage({
      order: String(order.orderNumber),
    });

    expect(html).not.toContain("Keep your order link");
    expect(html).not.toContain('href="/orders/lookup"');
    expect(html).not.toContain('href="/sign-up?callbackUrl=%2Forders"');
  });

  it("escapes customer-supplied text in the markup", async () => {
    const xss = "<script>alert(1)</script>";
    const { order } = await makeOrder({
      productName: `${xss} Tee`,
      shipping: { name: xss, line1: xss },
    });
    const token = requireGuestToken(order.accessToken);

    const html = await renderOrderPage(order.orderNumber, { token });

    expect(html).not.toContain(xss);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});
