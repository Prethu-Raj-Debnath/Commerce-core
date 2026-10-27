import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import {
  BadRequestError,
  InvariantError,
  NotFoundError,
} from "@/lib/api/errors";
import { siteConfig } from "@/lib/config/site";
import { db } from "@/lib/db/client";
import { cartItems, carts, users, variants } from "@/lib/db/schema";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as optionService from "@/modules/catalog/services/option-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import { generateGuestToken } from "@/modules/cart/guest-token";
import * as cartService from "@/modules/cart/services/cart-service";
import { concurrently, fulfilledCount } from "@/test/concurrency";
import { resetDatabase } from "@/test/db";
import * as inventoryService from "@/modules/inventory/service";

beforeEach(resetDatabase);

let sequence = 0;

async function makeUser() {
  const [user] = await db
    .insert(users)
    .values({
      name: "Cart User",
      email: `cart-${++sequence}@example.com`,
    })
    .returning();
  return user;
}

function guestIdentity() {
  const { token, tokenHash } = generateGuestToken();
  return {
    identity: { userId: null, guestTokenHash: tokenHash },
    token,
    tokenHash,
  };
}

async function makeVariant(
  options: {
    publish?: boolean;
    disabled?: boolean;
    deleted?: boolean;
    price?: number;
    stock?: number;
  } = {},
) {
  const label = `c${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Cart ${label}`,
    slug: `cart-${label}`,
  });
  const product = await productService.createProduct({
    name: `Cart Product ${label}`,
    slug: `cart-product-${label}`,
    categoryIds: [category.id],
  });
  const variant = await variantService.createVariant(product.id, {
    sku: `CART-${label}`,
    price: options.price ?? 500,
  });

  if (options.publish !== false) {
    await productService.publishProduct(product.id);
  }
  if (options.disabled) {
    await productService.updateProduct(product.id, { isDisabled: true });
  }
  if (options.deleted) {
    await productService.deleteProduct(product.id);
  }
  if (options.stock !== undefined) {
    await inventoryService.setQuantity(variant.id, options.stock);
  }

  return { category, product, variant };
}

async function makeOptionedVariant() {
  const label = `o${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Cart Optioned ${label}`,
    slug: `cart-optioned-${label}`,
  });
  const product = await productService.createProduct({
    name: `Cart Optioned ${label}`,
    slug: `cart-optioned-product-${label}`,
    categoryIds: [category.id],
  });

  const size = await optionService.createOption(product.id, "Size");
  const sizeM = await optionService.createOptionValue(size.id, "M");
  const color = await optionService.createOption(product.id, "Color");
  const blue = await optionService.createOptionValue(color.id, "Blue");

  const variant = await variantService.createVariant(product.id, {
    sku: `CART-OPT-${label}`,
    price: 1200,
    optionValueIds: [sizeM.id, blue.id],
  });
  await productService.publishProduct(product.id);

  return { product, variant };
}

async function makeBulkVariants(count: number) {
  const label = `b${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Cart Bulk ${label}`,
    slug: `cart-bulk-${label}`,
  });
  const product = await productService.createProduct({
    name: `Cart Bulk ${label}`,
    slug: `cart-bulk-product-${label}`,
    categoryIds: [category.id],
  });
  const rows = await db
    .insert(variants)
    .values(
      Array.from({ length: count }, (_, index) => ({
        product_id: product.id,
        sku: `BULK-${label}-${index}`,
        price: 100,
      })),
    )
    .returning();
  await productService.publishProduct(product.id);
  return rows;
}

async function getOnlyCartId(): Promise<string> {
  const rows = await db.select().from(carts);
  expect(rows).toHaveLength(1);
  return rows[0].id;
}

describe("cart service", () => {
  it("adds a variant and creates the cart", async () => {
    const { variant } = await makeVariant({ price: 500, stock: 4 });
    const { identity } = guestIdentity();

    const view = await cartService.addItem(identity, {
      variantId: variant.id,
      quantity: 2,
    });

    expect(view.lines).toHaveLength(1);
    expect(view.lines[0]).toMatchObject({
      variantId: variant.id,
      quantity: 2,
      unitPrice: 500,
      lineTotal: 1000,
      purchasable: true,
      availableQuantity: 4,
    });
    expect(view.itemCount).toBe(2);
    expect(view.subtotal).toBe(1000);
    expect(view.currency).toBe(siteConfig.currency.code);
    expect(await db.select().from(carts)).toHaveLength(1);
  });

  it("increments an existing line instead of adding a duplicate", async () => {
    const { variant } = await makeVariant();
    const { identity } = guestIdentity();

    await cartService.addItem(identity, { variantId: variant.id, quantity: 2 });
    const view = await cartService.addItem(identity, {
      variantId: variant.id,
      quantity: 3,
    });

    expect(view.lines).toHaveLength(1);
    expect(view.lines[0].quantity).toBe(5);
    const rows = await db.select().from(cartItems);
    expect(rows).toHaveLength(1);
    expect(rows[0].quantity).toBe(5);
  });

  it("rejects variants that are not currently purchasable", async () => {
    const draft = await makeVariant({ publish: false });
    const disabled = await makeVariant({ disabled: true });
    const deleted = await makeVariant({ deleted: true });
    const { identity } = guestIdentity();

    for (const variantId of [
      draft.variant.id,
      disabled.variant.id,
      deleted.variant.id,
      crypto.randomUUID(),
    ]) {
      await expect(
        cartService.addItem(identity, { variantId, quantity: 1 }),
      ).rejects.toBeInstanceOf(NotFoundError);
    }

    expect(await db.select().from(carts)).toHaveLength(0);
  });

  it("rejects quantities outside 1..999 before any write", async () => {
    const { variant } = await makeVariant();
    const { identity } = guestIdentity();

    for (const quantity of [0, 1000, 1.5, -1]) {
      await expect(
        cartService.addItem(identity, { variantId: variant.id, quantity }),
      ).rejects.toBeInstanceOf(BadRequestError);
    }

    expect(await db.select().from(carts)).toHaveLength(0);
    expect(await db.select().from(cartItems)).toHaveLength(0);
  });

  it("rejects a cumulative quantity above 999 and keeps the stored quantity", async () => {
    const { variant } = await makeVariant();
    const { identity } = guestIdentity();

    await cartService.addItem(identity, {
      variantId: variant.id,
      quantity: 998,
    });

    await expect(
      cartService.addItem(identity, { variantId: variant.id, quantity: 5 }),
    ).rejects.toBeInstanceOf(InvariantError);

    const [row] = await db.select().from(cartItems);
    expect(row.quantity).toBe(998);
  });

  it("rejects the 51st distinct line but still increments an existing line", async () => {
    const bulk = await makeBulkVariants(52);
    const { identity } = guestIdentity();

    await cartService.addItem(identity, {
      variantId: bulk[0].id,
      quantity: 1,
    });
    const cartId = await getOnlyCartId();
    await db.insert(cartItems).values(
      bulk.slice(1, 50).map((variant) => ({
        cart_id: cartId,
        variant_id: variant.id,
        quantity: 1,
      })),
    );
    expect(await db.select().from(cartItems)).toHaveLength(50);

    const incremented = await cartService.addItem(identity, {
      variantId: bulk[0].id,
      quantity: 1,
    });
    expect(incremented.lines.find((line) => line.variantId === bulk[0].id)?.quantity).toBe(2);

    await expect(
      cartService.addItem(identity, { variantId: bulk[50].id, quantity: 1 }),
    ).rejects.toBeInstanceOf(InvariantError);

    expect(await db.select().from(cartItems)).toHaveLength(50);
  });

  it("sets an absolute quantity and rejects a missing line", async () => {
    const first = await makeVariant();
    const second = await makeVariant();
    const { identity } = guestIdentity();

    await cartService.addItem(identity, {
      variantId: first.variant.id,
      quantity: 2,
    });
    const view = await cartService.setItemQuantity(
      identity,
      first.variant.id,
      7,
    );

    expect(view.lines[0].quantity).toBe(7);

    await expect(
      cartService.setItemQuantity(identity, second.variant.id, 1),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("removes items idempotently", async () => {
    const { variant } = await makeVariant();
    const { identity } = guestIdentity();

    await cartService.addItem(identity, { variantId: variant.id, quantity: 1 });
    const first = await cartService.removeItem(identity, variant.id);
    const second = await cartService.removeItem(identity, variant.id);

    expect(first.lines).toHaveLength(0);
    expect(second.lines).toHaveLength(0);
    expect(await db.select().from(cartItems)).toHaveLength(0);
  });

  it("reads prices live and stores none on the cart line", async () => {
    const { variant } = await makeVariant({ price: 500 });
    const { identity } = guestIdentity();

    await cartService.addItem(identity, { variantId: variant.id, quantity: 1 });
    await variantService.updateVariant(variant.id, { price: 700 });

    const view = await cartService.getCart(identity);
    expect(view.lines[0]).toMatchObject({
      unitPrice: 700,
      lineTotal: 700,
    });
    expect(view.subtotal).toBe(700);

    const [row] = await db.select().from(cartItems);
    expect(Object.keys(row).sort()).toEqual(
      ["cart_id", "created_at", "quantity", "updated_at", "variant_id"].sort(),
    );
  });

  it("marks an unpublished product line unavailable and excludes it from subtotal", async () => {
    const { product, variant } = await makeVariant({ price: 500 });
    const { identity } = guestIdentity();

    await cartService.addItem(identity, { variantId: variant.id, quantity: 2 });
    await productService.unpublishProduct(product.id);

    const view = await cartService.getCart(identity);
    expect(view.lines[0].purchasable).toBe(false);
    expect(view.lines[0].lineTotal).toBe(1000);
    expect(view.subtotal).toBe(0);
    expect(view.itemCount).toBe(2);
  });

  it("reports available quantity with a missing inventory row as zero", async () => {
    const stocked = await makeVariant({ stock: 7 });
    const unstocked = await makeVariant();
    const { identity } = guestIdentity();

    await cartService.addItem(identity, {
      variantId: stocked.variant.id,
      quantity: 1,
    });
    await cartService.addItem(identity, {
      variantId: unstocked.variant.id,
      quantity: 1,
    });

    const view = await cartService.getCart(identity);
    expect(
      view.lines.find((line) => line.variantId === stocked.variant.id)
        ?.availableQuantity,
    ).toBe(7);
    expect(
      view.lines.find((line) => line.variantId === unstocked.variant.id)
        ?.availableQuantity,
    ).toBe(0);
  });

  it("returns an empty view for no identity and creates nothing", async () => {
    const view = await cartService.getCart({
      userId: null,
      guestTokenHash: null,
    });

    expect(view).toEqual({
      lines: [],
      itemCount: 0,
      subtotal: 0,
      currency: siteConfig.currency.code,
    });
    expect(await db.select().from(carts)).toHaveLength(0);
  });

  it("rejects writes with no identity", async () => {
    const { variant } = await makeVariant();
    const identity = { userId: null, guestTokenHash: null };

    await expect(
      cartService.addItem(identity, { variantId: variant.id, quantity: 1 }),
    ).rejects.toBeInstanceOf(BadRequestError);
    await expect(
      cartService.setItemQuantity(identity, variant.id, 1),
    ).rejects.toBeInstanceOf(BadRequestError);
    await expect(
      cartService.removeItem(identity, variant.id),
    ).rejects.toBeInstanceOf(BadRequestError);
  });

  it("rejects a malformed guest token hash on reads and writes", async () => {
    const { variant } = await makeVariant();
    const identity = { userId: null, guestTokenHash: "not-a-hash" };

    await expect(cartService.getCart(identity)).rejects.toBeInstanceOf(
      BadRequestError,
    );
    await expect(
      cartService.addItem(identity, { variantId: variant.id, quantity: 1 }),
    ).rejects.toBeInstanceOf(BadRequestError);
  });

  it("formats option labels and returns null for a variant with no options", async () => {
    const optioned = await makeOptionedVariant();
    const plain = await makeVariant();
    const { identity } = guestIdentity();

    await cartService.addItem(identity, {
      variantId: optioned.variant.id,
      quantity: 1,
    });
    await cartService.addItem(identity, {
      variantId: plain.variant.id,
      quantity: 1,
    });

    const view = await cartService.getCart(identity);
    expect(
      view.lines.find((line) => line.variantId === optioned.variant.id)
        ?.optionLabel,
    ).toBe("Size: M, Color: Blue");
    expect(
      view.lines.find((line) => line.variantId === plain.variant.id)
        ?.optionLabel,
    ).toBeNull();
  });

  it("keeps exactly 10 units under 10 concurrent adds of the same variant", async () => {
    const { variant } = await makeVariant();
    const { identity } = guestIdentity();

    const results = await concurrently(
      Array.from({ length: 10 }, () => () =>
        cartService.addItem(identity, {
          variantId: variant.id,
          quantity: 1,
        }),
      ),
    );

    expect(fulfilledCount(results)).toBe(10);
    expect(await db.select().from(carts)).toHaveLength(1);
    const [row] = await db.select().from(cartItems);
    expect(row.quantity).toBe(10);
  });

  it("creates exactly one cart under two simultaneous first guest adds", async () => {
    const { variant } = await makeVariant();
    const { identity } = guestIdentity();

    const results = await concurrently([
      () => cartService.addItem(identity, { variantId: variant.id, quantity: 1 }),
      () => cartService.addItem(identity, { variantId: variant.id, quantity: 1 }),
    ]);

    expect(fulfilledCount(results)).toBe(2);
    expect(await db.select().from(carts)).toHaveLength(1);
    const [row] = await db.select().from(cartItems);
    expect(row.quantity).toBe(2);
  });

  it("lets only one of five concurrent new lines through at 49 lines", async () => {
    const bulk = await makeBulkVariants(60);
    const { identity } = guestIdentity();

    await cartService.addItem(identity, {
      variantId: bulk[0].id,
      quantity: 1,
    });
    const cartId = await getOnlyCartId();
    await db.insert(cartItems).values(
      bulk.slice(1, 49).map((variant) => ({
        cart_id: cartId,
        variant_id: variant.id,
        quantity: 1,
      })),
    );
    expect(await db.select().from(cartItems)).toHaveLength(49);

    const results = await concurrently(
      bulk.slice(49, 54).map(
        (variant) => () =>
          cartService.addItem(identity, {
            variantId: variant.id,
            quantity: 1,
          }),
      ),
    );

    expect(fulfilledCount(results)).toBe(1);
    const rejections = results.filter((result) => result.status === "rejected");
    expect(rejections).toHaveLength(4);
    expect(
      rejections.every((result) => result.reason instanceof InvariantError),
    ).toBe(true);
    expect(await db.select().from(cartItems)).toHaveLength(50);
  });

  it("never lets concurrent adds push quantity above 999", async () => {
    const { variant } = await makeVariant();
    const { identity } = guestIdentity();

    await cartService.addItem(identity, {
      variantId: variant.id,
      quantity: 900,
    });

    const results = await concurrently(
      Array.from({ length: 10 }, () => () =>
        cartService.addItem(identity, {
          variantId: variant.id,
          quantity: 20,
        }),
      ),
    );

    const rejections = results.filter((result) => result.status === "rejected");
    expect(rejections).toHaveLength(6);
    expect(
      rejections.every((result) => result.reason instanceof InvariantError),
    ).toBe(true);

    const [row] = await db.select().from(cartItems);
    expect(row.quantity).toBe(980);
    expect(row.quantity).toBeLessThanOrEqual(999);
  });
});

describe("cart service user identity", () => {
  it("keeps a signed-in cart separate from guest carts", async () => {
    const user = await makeUser();
    const { variant } = await makeVariant();
    const guest = guestIdentity();

    await cartService.addItem(guest.identity, {
      variantId: variant.id,
      quantity: 1,
    });
    await cartService.addItem(
      { userId: user.id, guestTokenHash: null },
      { variantId: variant.id, quantity: 2 },
    );

    expect(await db.select().from(carts)).toHaveLength(2);
    const userCart = await db
      .select()
      .from(carts)
      .where(eq(carts.user_id, user.id));
    expect(userCart).toHaveLength(1);
  });
});
