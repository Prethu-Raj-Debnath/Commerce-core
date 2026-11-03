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

import {
  BadRequestError,
  ConflictError,
  InvariantError,
  PaymentProviderError,
} from "@/lib/api/errors";
import { siteConfig } from "@/lib/config/site";
import { db } from "@/lib/db/client";
import { orders } from "@/lib/db/schema";
import { getVariantOptionLabels } from "@/modules/catalog/services/variant-service";
import * as cartService from "@/modules/cart/services/cart-service";
import type { CartIdentity } from "@/modules/cart/services/cart-service";
import { releaseStock, reserveStock } from "@/modules/inventory/service";
import { generateOrderAccessToken } from "@/modules/orders/access-token";
import * as orderService from "@/modules/orders/services/order-service";
import type { PendingOrderItem } from "@/modules/orders/services/order-service";
import { CHECKOUT_SESSION_TTL_MINUTES } from "@/modules/payments/config";
import * as paymentRecordService from "@/modules/payments/services/payment-record-service";
import * as paymentService from "@/modules/payments/services/payment-service";
import type { CreatedCheckoutSession } from "@/modules/payments/services/payment-service";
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
    // This stays as the backstop after the pre-T1 supersede: two requests that
    // both pass supersede still cannot create two pending orders.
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

function errorType(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

/**
 * T4 — cancel a pending order and release its reservation in one transaction.
 *
 * This is the single cancellation path: it serves compensation now, and the
 * Stripe expiry/failure webhook and DEC-037 supersede later. Keeping one
 * function means the guarded transition and the stock release can never drift
 * apart between callers.
 *
 * Lock order: the order row first (`cancelPendingOrderRow`), then inventory
 * rows via `releaseStock`, which sorts ascending by variant id. No path takes
 * inventory before the order.
 *
 * Returns false when the guard lost (already cancelled/paid, or unknown), in
 * which case nothing — stock included — changes.
 */
export async function cancelPendingOrder(
  orderId: string,
  paymentStatus: "failed" | "expired",
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const cancelled = await orderService.cancelPendingOrderRow(tx, orderId);
    if (!cancelled) {
      return false;
    }

    const items = await orderService.getOrderItemQuantities(tx, orderId);
    await releaseStock(tx, items);
    await paymentRecordService.setPaymentStatus(tx, orderId, paymentStatus);

    return true;
  });
}

export type CheckoutStartResult = {
  orderNumber: number;
  redirectUrl: string;
};

/**
 * DEC-037 pre-T1 supersede: make the cart's pending order harmless before a
 * new one is created.
 *
 * Stripe first, local second. When a provider session id exists, Payments
 * expires it; a session that is already `complete` — or any expire failure —
 * means a payment may be in flight, so the caller gets a 409 and nothing
 * local changes. When no session id was persisted, the age rule substitutes:
 * the order is only reclaimed once `SESSION_TTL + 5 minutes` has passed, so a
 * session whose id was lost cannot be cancelled out from under a payer.
 *
 * Only after Stripe confirmed expiry (or the age rule allowed it) is the
 * guarded local `pending → cancelled` transition attempted; losing that guard
 * is fine only if the order is already `cancelled` by someone else. Anything
 * else — `paid`, or a missing row — is a 409.
 *
 * Runs outside every transaction (each step owns its own), so no cart or order
 * lock is held across a provider call.
 */
async function supersedePendingOrder(cartId: string): Promise<void> {
  const pending = await orderService.findPendingOrderForCart(db, cartId);
  if (!pending) {
    return;
  }

  const sessionId = await paymentRecordService.getProviderSessionId(
    db,
    pending.orderId,
  );

  if (sessionId !== null) {
    let outcome: "expired" | "completed";
    try {
      outcome = await paymentService.expireCheckoutSession(sessionId);
    } catch (error) {
      // DEC-037: an expire failure is a 409, not a 502.
      if (error instanceof PaymentProviderError) {
        throw new ConflictError("Payment in progress.");
      }
      throw error;
    }

    if (outcome === "completed") {
      throw new ConflictError("Payment in progress.");
    }
  } else {
    // SESSION_TTL + 5 minutes, from the single payments constant.
    const ttlSeconds = CHECKOUT_SESSION_TTL_MINUTES * 60 + 300;
    if (pending.ageSeconds < ttlSeconds) {
      throw new ConflictError("Payment in progress.");
    }
  }

  const cancelled = await cancelPendingOrder(pending.orderId, "expired");
  if (cancelled) {
    return;
  }

  const status = await orderService.getOrderStatus(db, pending.orderId);
  if (status === "cancelled") {
    return;
  }
  throw new ConflictError("Payment in progress.");
}

/**
 * T1 + T2 — create the pending order, then the provider session.
 *
 * Before T1 opens, the identity is normalized exactly as T1 does it (a
 * request holding both parts merges the guest cart first), then any pending
 * order for that cart is superseded (DEC-037). The merge is idempotent, so
 * `createPendingOrder` running it again is harmless.
 *
 * The provider call is deliberately outside every transaction
 * (checkout-flow.md). If it fails, the order is compensated to `cancelled`
 * with its stock released, so a provider failure never leaves stock reserved
 * against an unusable order. The caller receives only the order number and the
 * provider redirect URL; the access token and session id stay server-side.
 *
 * The email is normalized once through the same schema T1 uses, so the
 * provider sees exactly the address stored on the order.
 */
export async function startCheckout(
  identity: CartIdentity,
  input: CheckoutInput,
): Promise<CheckoutStartResult> {
  const parsed = checkoutInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new BadRequestError("Validation failed.", parsed.error.issues);
  }

  let checkoutIdentity: CartIdentity = identity;
  if (identity.userId !== null && identity.guestTokenHash !== null) {
    await cartService.mergeGuestCart(
      identity.userId,
      identity.guestTokenHash,
    );
    checkoutIdentity = { userId: identity.userId, guestTokenHash: null };
  }

  const cartId = await cartService.findCartIdForIdentity(db, checkoutIdentity);
  if (cartId !== null) {
    await supersedePendingOrder(cartId);
  }

  const pending = await createPendingOrder(checkoutIdentity, parsed.data);

  let session: CreatedCheckoutSession;
  try {
    session = await paymentService.createCheckoutSession({
      orderId: pending.orderId,
      orderNumber: pending.orderNumber,
      email: parsed.data.email,
      total: pending.total,
      currency: pending.currency,
      guestAccessToken: pending.accessToken,
      now: new Date(),
    });
  } catch (error) {
    try {
      await cancelPendingOrder(pending.orderId, "failed");
    } catch (compensationError) {
      // Log the type only — never the provider message, keys, or identifiers.
      console.error("Checkout compensation failed.", {
        type: errorType(compensationError),
      });
    }

    if (error instanceof PaymentProviderError) {
      throw error;
    }
    throw new PaymentProviderError();
  }

  try {
    await paymentRecordService.setProviderSessionId(
      db,
      pending.orderId,
      session.sessionId,
    );
  } catch (error) {
    // Non-fatal: the order stays pending and the webhook repairs the session
    // id from metadata later (checkout-flow.md T2, DEC-035).
    console.error("Failed to persist payment provider session id.", {
      type: errorType(error),
    });
  }

  return {
    orderNumber: pending.orderNumber,
    redirectUrl: session.url,
  };
}
