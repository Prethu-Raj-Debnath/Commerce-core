import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import {
  BadRequestError,
  ConflictError,
  InvariantError,
} from "@/lib/api/errors";
import { db } from "@/lib/db/client";
import {
  cartItems,
  carts,
  orderItems,
  orders,
  payments,
  users,
} from "@/lib/db/schema";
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
import { resetDatabase } from "@/test/db";

beforeEach(resetDatabase);

let sequence = 0;

async function makeUser() {
  const [user] = await db
    .insert(users)
    .values({
      name: "Checkout User",
      email: `checkout-${++sequence}@example.com`,
    })
    .returning();
  return user;
}

async function makeVariant(
  options: {
    price?: number;
    stock?: number;
    publish?: boolean;
    withOption?: boolean;
  } = {},
) {
  const label = `co${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Checkout ${label}`,
    slug: `checkout-${label}`,
  });
  const product = await productService.createProduct({
    name: `Checkout Product ${label}`,
    slug: `checkout-product-${label}`,
    categoryIds: [category.id],
  });

  let optionId: string | null = null;
  let optionValueId: string | null = null;
  if (options.withOption) {
    const option = await optionService.createOption(product.id, "Size");
    const value = await optionService.createOptionValue(option.id, "M");
    optionId = option.id;
    optionValueId = value.id;
  }

  const variant = await variantService.createVariant(product.id, {
    sku: `CHECKOUT-${label}`,
    price: options.price ?? 500,
    ...(optionValueId !== null ? { optionValueIds: [optionValueId] } : {}),
  });

  if (options.publish !== false) {
    await productService.publishProduct(product.id);
  }
  if (options.stock !== undefined) {
    await inventoryService.setQuantity(variant.id, options.stock);
  }

  return { category, product, variant, optionId, optionValueId };
}

function guestIdentity(): {
  identity: CartIdentity;
  token: string;
  tokenHash: string;
} {
  const { token, tokenHash } = generateGuestToken();
  return {
    identity: { userId: null, guestTokenHash: tokenHash },
    token,
    tokenHash,
  };
}

function validInput(
  overrides: {
    email?: string;
    shipping?: Partial<CheckoutInput["shipping"]>;
  } = {},
): CheckoutInput {
  return {
    email: overrides.email ?? "Buyer@Example.COM",
    shipping: {
      name: "Ada Lovelace",
      line1: "1 Analytical Way",
      line2: undefined,
      city: "London",
      region: undefined,
      postalCode: "SW1A 1AA",
      country: "GB",
      ...overrides.shipping,
    },
  };
}

async function counts() {
  return {
    orders: (await db.select().from(orders)).length,
    items: (await db.select().from(orderItems)).length,
    payments: (await db.select().from(payments)).length,
  };
}

async function captureFailure(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error,
  );
}

describe("checkout T1 — guest checkout", () => {
  it("creates a pending order, payment, snapshots, and reserves stock", async () => {
    const { product, variant } = await makeVariant({
      price: 500,
      stock: 10,
      withOption: true,
    });
    const guest = guestIdentity();
    await cartService.addItem(guest.identity, {
      variantId: variant.id,
      quantity: 2,
    });

    const result = await createPendingOrder(
      guest.identity,
      validInput({
        email: " Buyer@Example.COM ",
        shipping: { name: "  Ada Lovelace  " },
      }),
    );

    expect(result.orderNumber).toBeGreaterThanOrEqual(1000);
    expect(result.accessToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(result.total).toBe(1500);
    expect(result.currency).toBe("USD");

    const [cart] = await db.select().from(carts);
    const [order] = await db.select().from(orders);
    expect(order).toMatchObject({
      id: result.orderId,
      order_number: result.orderNumber,
      user_id: null,
      status: "pending",
      subtotal: 1000,
      shipping_total: 500,
      total: 1500,
      email: "buyer@example.com",
      shipping_name: "Ada Lovelace",
      shipping_line1: "1 Analytical Way",
      shipping_line2: null,
      shipping_city: "London",
      shipping_region: null,
      shipping_postal_code: "SW1A 1AA",
      shipping_country: "GB",
      access_token: result.accessToken,
      cart_id: cart.id,
      paid_at: null,
    });

    const [item] = await db.select().from(orderItems);
    expect(item).toMatchObject({
      order_id: order.id,
      variant_id: variant.id,
      product_name: product.name,
      variant_sku: variant.sku,
      option_label: "Size: M",
      unit_price: 500,
      quantity: 2,
    });

    const [payment] = await db.select().from(payments);
    expect(payment).toMatchObject({
      order_id: order.id,
      status: "pending",
      amount: 1500,
      provider_session_id: null,
      provider_payment_intent_id: null,
    });

    expect((await inventoryService.getStock(variant.id)).quantity).toBe(8);

    // The cart is deliberately untouched until payment succeeds.
    expect(await db.select().from(carts)).toHaveLength(1);
    const cartLines = await db.select().from(cartItems);
    expect(cartLines).toHaveLength(1);
    expect(cartLines[0].quantity).toBe(2);
  });

  it("stores a signed-in customer's user id and no access token", async () => {
    const user = await makeUser();
    const { variant } = await makeVariant({ stock: 5 });
    await cartService.addItem(
      { userId: user.id, guestTokenHash: null },
      { variantId: variant.id, quantity: 1 },
    );

    const result = await createPendingOrder(
      { userId: user.id, guestTokenHash: null },
      validInput(),
    );

    expect(result.accessToken).toBeNull();
    const [order] = await db.select().from(orders);
    expect(order.user_id).toBe(user.id);
    expect(order.access_token).toBeNull();
  });

  it("assigns increasing order numbers at or above 1000", async () => {
    const first = await makeVariant({ stock: 5 });
    const second = await makeVariant({ stock: 5 });
    const guestA = guestIdentity();
    const guestB = guestIdentity();

    await cartService.addItem(guestA.identity, {
      variantId: first.variant.id,
      quantity: 1,
    });
    await cartService.addItem(guestB.identity, {
      variantId: second.variant.id,
      quantity: 1,
    });

    const firstOrder = await createPendingOrder(guestA.identity, validInput());
    const secondOrder = await createPendingOrder(guestB.identity, validInput());

    expect(firstOrder.orderNumber).toBeGreaterThanOrEqual(1000);
    expect(secondOrder.orderNumber).toBeGreaterThan(firstOrder.orderNumber);
  });

  it("charges the live variant price, not the price at add-to-cart time", async () => {
    const { variant } = await makeVariant({ price: 500, stock: 5 });
    const guest = guestIdentity();
    await cartService.addItem(guest.identity, {
      variantId: variant.id,
      quantity: 2,
    });
    await variantService.updateVariant(variant.id, { price: 700 });

    const result = await createPendingOrder(guest.identity, validInput());

    expect(result.total).toBe(1900);
    const [item] = await db.select().from(orderItems);
    expect(item.unit_price).toBe(700);
    expect(item.quantity).toBe(2);
    const [order] = await db.select().from(orders);
    expect(order.subtotal).toBe(1400);
    expect(order.total).toBe(1900);
  });

  it("freezes the order_item snapshot against later catalog changes", async () => {
    const variantFixture = await makeVariant({
      price: 500,
      stock: 5,
      withOption: true,
    });
    const { product, variant, optionValueId } = variantFixture;
    if (optionValueId === null) {
      throw new Error("Expected an option value fixture.");
    }

    const guest = guestIdentity();
    await cartService.addItem(guest.identity, {
      variantId: variant.id,
      quantity: 1,
    });
    await createPendingOrder(guest.identity, validInput());

    const [before] = await db.select().from(orderItems);

    await productService.updateProduct(product.id, { name: "Renamed Product" });
    await variantService.updateVariant(variant.id, {
      price: 999,
      optionValueIds: [],
    });
    await optionService.deleteOptionValue(optionValueId);

    const [after] = await db.select().from(orderItems);
    expect(after).toEqual(before);
    expect(after.product_name).toBe(product.name);
    expect(after.unit_price).toBe(500);
    expect(after.option_label).toBe("Size: M");
  });
});

describe("checkout T1 — rejections and atomicity", () => {
  it("rejects an empty cart and a missing cart without writing anything", async () => {
    const emptyGuest = guestIdentity();
    const [emptyCart] = await db
      .insert(carts)
      .values({ token_hash: emptyGuest.tokenHash })
      .returning();

    const emptyFailure = await captureFailure(
      createPendingOrder(emptyGuest.identity, validInput()),
    );
    expect(emptyFailure).toBeInstanceOf(InvariantError);
    expect(emptyFailure).toMatchObject({ message: "Cart is empty." });
    expect(emptyCart.id).toBeTruthy();

    const missingGuest = guestIdentity();
    const missingFailure = await captureFailure(
      createPendingOrder(missingGuest.identity, validInput()),
    );
    expect(missingFailure).toBeInstanceOf(InvariantError);

    expect(await counts()).toEqual({ orders: 0, items: 0, payments: 0 });
  });

  it("rejects a non-purchasable line, lists it, and reserves no stock", async () => {
    const { product, variant } = await makeVariant({ stock: 5 });
    const guest = guestIdentity();
    await cartService.addItem(guest.identity, {
      variantId: variant.id,
      quantity: 2,
    });
    await productService.unpublishProduct(product.id);

    const failure = await captureFailure(
      createPendingOrder(guest.identity, validInput()),
    );

    expect(failure).toBeInstanceOf(InvariantError);
    expect(failure).toMatchObject({ details: { variantIds: [variant.id] } });
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(5);
    expect(await counts()).toEqual({ orders: 0, items: 0, payments: 0 });
  });

  it("rolls back the whole reservation when the second line is short", async () => {
    const first = await makeVariant({ stock: 5 });
    const second = await makeVariant({ stock: 1 });
    const guest = guestIdentity();
    await cartService.addItem(guest.identity, {
      variantId: first.variant.id,
      quantity: 2,
    });
    await cartService.addItem(guest.identity, {
      variantId: second.variant.id,
      quantity: 2,
    });

    const failure = await captureFailure(
      createPendingOrder(guest.identity, validInput()),
    );

    expect(failure).toBeInstanceOf(InvariantError);
    expect((await inventoryService.getStock(first.variant.id)).quantity).toBe(5);
    expect((await inventoryService.getStock(second.variant.id)).quantity).toBe(1);
    expect(await counts()).toEqual({ orders: 0, items: 0, payments: 0 });
  });

  it("rejects invalid input before any database write", async () => {
    const { variant } = await makeVariant({ stock: 5 });
    const guest = guestIdentity();
    await cartService.addItem(guest.identity, {
      variantId: variant.id,
      quantity: 1,
    });

    const inputs = [
      validInput({ email: "not-an-email" }),
      validInput({ shipping: { line1: "" } }),
      validInput({ shipping: { country: "USA" } }),
    ];

    for (const input of inputs) {
      const failure = await captureFailure(
        createPendingOrder(guest.identity, input),
      );
      expect(failure).toBeInstanceOf(BadRequestError);
    }

    expect((await inventoryService.getStock(variant.id)).quantity).toBe(5);
    expect(await counts()).toEqual({ orders: 0, items: 0, payments: 0 });
  });

  it("rejects with no identity and writes nothing", async () => {
    const failure = await captureFailure(
      createPendingOrder(
        { userId: null, guestTokenHash: null },
        validInput(),
      ),
    );

    expect(failure).toBeInstanceOf(BadRequestError);
    expect(await counts()).toEqual({ orders: 0, items: 0, payments: 0 });
  });
});

describe("checkout T1 — pending-order guard", () => {
  it("blocks a second checkout for the same cart and reserves stock once", async () => {
    const user = await makeUser();
    const { variant } = await makeVariant({ stock: 10 });
    const identity = { userId: user.id, guestTokenHash: null };
    await cartService.addItem(identity, {
      variantId: variant.id,
      quantity: 1,
    });

    const first = await createPendingOrder(identity, validInput());
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(9);

    const failure = await captureFailure(
      createPendingOrder(identity, validInput()),
    );
    expect(failure).toBeInstanceOf(ConflictError);
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(9);
    expect(await counts()).toEqual({ orders: 1, items: 1, payments: 1 });
    expect(first.orderId).toBeTruthy();
  });

  it("does not block another cart, and a cancelled order for the same cart does not block", async () => {
    const userA = await makeUser();
    const userB = await makeUser();
    const { variant } = await makeVariant({ stock: 10 });
    const identityA = { userId: userA.id, guestTokenHash: null };
    const identityB = { userId: userB.id, guestTokenHash: null };

    await cartService.addItem(identityA, {
      variantId: variant.id,
      quantity: 1,
    });
    await cartService.addItem(identityB, {
      variantId: variant.id,
      quantity: 1,
    });

    const firstA = await createPendingOrder(identityA, validInput());
    const orderB = await createPendingOrder(identityB, validInput());
    expect(orderB.orderNumber).not.toBe(firstA.orderNumber);

    await db
      .update(orders)
      .set({ status: "cancelled" })
      .where(eq(orders.id, firstA.orderId));

    const retryA = await createPendingOrder(identityA, validInput());
    expect(retryA.orderId).not.toBe(firstA.orderId);

    const all = await db.select().from(orders);
    expect(all).toHaveLength(3);
    expect(all.filter((order) => order.status === "pending")).toHaveLength(2);
    expect((await inventoryService.getStock(variant.id)).quantity).toBe(7);
  });
});

describe("checkout T1 — identity", () => {
  it("merges the guest cart first and deletes the guest cart row", async () => {
    const user = await makeUser();
    const guestVariant = await makeVariant({ stock: 5 });
    const customerVariant = await makeVariant({ stock: 5 });
    const guest = guestIdentity();

    await cartService.addItem(
      { userId: user.id, guestTokenHash: null },
      { variantId: customerVariant.variant.id, quantity: 1 },
    );
    await cartService.addItem(guest.identity, {
      variantId: guestVariant.variant.id,
      quantity: 2,
    });

    const result = await createPendingOrder(
      { userId: user.id, guestTokenHash: guest.tokenHash },
      validInput(),
    );

    expect(result.accessToken).toBeNull();

    const cartRows = await db.select().from(carts);
    expect(cartRows).toHaveLength(1);
    expect(cartRows[0].user_id).toBe(user.id);
    expect(cartRows[0].token_hash).toBeNull();

    const items = await db.select().from(orderItems);
    expect(items).toHaveLength(2);
    expect(
      items.find((item) => item.variant_id === guestVariant.variant.id)
        ?.quantity,
    ).toBe(2);
    expect(
      items.find((item) => item.variant_id === customerVariant.variant.id)
        ?.quantity,
    ).toBe(1);

    const [order] = await db.select().from(orders);
    expect(order.user_id).toBe(user.id);

    expect(
      (await inventoryService.getStock(guestVariant.variant.id)).quantity,
    ).toBe(3);
    expect(
      (await inventoryService.getStock(customerVariant.variant.id)).quantity,
    ).toBe(4);
  });
});
