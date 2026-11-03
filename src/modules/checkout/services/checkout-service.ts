/**
 * Checkout module — T1 order creation (DEC-031, DEC-032, DEC-034, DEC-037).
 *
 * Checkout is the orchestrator: it calls Cart (read + lock), Catalog (option
 * labels), Inventory (reserve), Orders (snapshot insert) and Payments (pending
 * record), and owns no data itself. No Stripe code lives here.
 *
 * Lock order (`docs/architecture/checkout-flow.md`): the cart row is locked
 * first, then inventory rows in ascending `variant_id` order inside
 * `reserveStock`, then the order/payment inserts run. No path takes inventory
 * before the cart, and no order row exists yet while the cart lock is held.
 */
import { and, eq } from "drizzle-orm";

import { BadRequestError, ConflictError, InvariantError } from "@/lib/api/errors";
import { siteConfig } from "@/lib/config/site";
import { db } from "@/lib/db/client";
import { orders } from "@/lib/db/schema";
import { getVariantOptionLabels } from "@/modules/catalog/services/variant-service";
import * as cartService from "@/modules/cart/services/cart-service";
import type { CartIdentity } from "@/modules/cart/services/cart-service";
import { reserveStock } from "@/modules/inventory/service";
import { generateOrderAccessToken } from "@/modules/orders/access-token";
import * as orderService from "@/modules/orders/services/order-service";
import type { PendingOrderItem } from "@/modules/orders/services/order-service";
import * as paymentRecordService from "@/modules/payments/services/payment-record-service";
import { checkoutInputSchema, type CheckoutInput } from "../validation";

export type PendingOrderResult = {
  orderId: string;
  orderNumber: number;
  accessToken: string | null;
  total: number;
  currency: string;
  items: PendingOrderItem[];
};

/**
 * Create a `pending` order for the caller's cart, reserving stock in the same
 * transaction. The cart is left untouched — purchased lines are cleared only
 * when payment succeeds. Email, address, tokens, and hashes are never logged.
 */
export async function createPendingOrder(
  identity: CartIdentity,
  input: CheckoutInput,
): Promise<PendingOrderResult> {
  // Validate before any database access: invalid input writes nothing.
  const parsed = checkoutInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new BadRequestError("Validation failed.", parsed.error.issues);
  }
  const data = parsed.data;

  if (identity.userId === null && identity.guestTokenHash === null) {
    throw new BadRequestError(
      "A signed-in user or guest cart token is required.",
    );
  }

  // A request holding both parts merges first, as its own committed
  // transaction, then checks out against the customer cart only.
  let checkoutIdentity: CartIdentity = identity;
  if (identity.userId !== null && identity.guestTokenHash !== null) {
    await cartService.mergeGuestCart(
      identity.userId,
      identity.guestTokenHash,
    );
    checkoutIdentity = { userId: identity.userId, guestTokenHash: null };
  }

  return db.transaction(async (tx) => {
    const locked = await cartService.lockCartForCheckout(tx, checkoutIdentity);
    if (!locked || locked.lines.length === 0) {
      throw new InvariantError("Cart is empty.");
    }

    // In-T1 re-check (DEC-037): the cart lock serializes simultaneous
    // checkouts, so at most one pending order can be created per cart here.
    // Supersede is intentionally not implemented in this step.
    const [pending] = await tx
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          eq(orders.cart_id, locked.cartId),
          eq(orders.status, "pending"),
        ),
      )
      .limit(1);
    if (pending) {
      throw new ConflictError("Checkout in progress.");
    }

    const unavailable = locked.lines
      .filter((line) => !line.purchasable)
      .map((line) => line.variantId);
    if (unavailable.length > 0) {
      throw new InvariantError(
        "Some cart items are no longer available.",
        { variantIds: unavailable },
      );
    }

    // Live prices from the locked cart read — never a client-supplied value.
    const subtotal = locked.lines.reduce(
      (sum, line) => sum + line.unitPrice * line.quantity,
      0,
    );
    const shippingTotal = siteConfig.shipping.flatRateMinorUnits;
    const total = subtotal + shippingTotal;

    const optionLabels = await getVariantOptionLabels(
      locked.lines.map((line) => line.variantId),
      tx,
    );

    // Inventory locks are taken here, ascending by variant id, after the cart
    // lock. Insufficient stock throws and rolls the whole transaction back.
    await reserveStock(
      tx,
      locked.lines.map((line) => ({
        variantId: line.variantId,
        quantity: line.quantity,
      })),
    );

    const items: PendingOrderItem[] = locked.lines.map((line) => ({
      variantId: line.variantId,
      productName: line.productName,
      sku: line.sku,
      optionLabel: optionLabels.get(line.variantId) ?? null,
      unitPrice: line.unitPrice,
      quantity: line.quantity,
    }));

    // Guest orders carry a read token; customer orders do not (DEC-034).
    const accessToken =
      checkoutIdentity.userId === null ? generateOrderAccessToken() : null;

    const inserted = await orderService.insertPendingOrder(tx, {
      userId: checkoutIdentity.userId,
      email: data.email,
      cartId: locked.cartId,
      subtotal,
      shippingTotal,
      total,
      accessToken,
      shipping: data.shipping,
      items,
    });

    await paymentRecordService.insertPendingPayment(tx, {
      orderId: inserted.orderId,
      amount: total,
    });

    return {
      orderId: inserted.orderId,
      orderNumber: inserted.orderNumber,
      accessToken: inserted.accessToken,
      total,
      currency: siteConfig.currency.code,
      items,
    };
  });
}
