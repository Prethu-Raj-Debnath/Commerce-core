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
import type { DbExecutor } from "@/lib/db/types";
import { formatPrice } from "@/lib/utils";
import { getVariantOptionLabels } from "@/modules/catalog/services/variant-service";
import * as cartService from "@/modules/cart/services/cart-service";
import type { CartIdentity } from "@/modules/cart/services/cart-service";
import { releaseStock, reserveStock } from "@/modules/inventory/service";
import { sendOrderConfirmationEmail } from "@/modules/notifications/services/email-service";
import { generateOrderAccessToken } from "@/modules/orders/access-token";
import * as orderService from "@/modules/orders/services/order-service";
import type { PendingOrderItem } from "@/modules/orders/services/order-service";
import { CHECKOUT_SESSION_TTL_MINUTES } from "@/modules/payments/config";
import * as paymentRecordService from "@/modules/payments/services/payment-record-service";
import * as paymentService from "@/modules/payments/services/payment-service";
import type {
  CreatedCheckoutSession,
  ProviderEvent,
} from "@/modules/payments/services/payment-service";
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
 * The `pending → cancelled` body, on a caller-owned transaction.
 *
 * This is the single cancellation implementation: it serves compensation, the
 * Stripe expiry/failure webhook, and DEC-037 supersede, so the guarded
 * transition and the stock release can never drift apart between callers.
 *
 * Lock order: the order row first (`cancelPendingOrderRow`), then inventory
 * rows via `releaseStock`, which sorts ascending by variant id. No path takes
 * inventory before the order.
 *
 * Returns false when the guard lost (already cancelled/paid, or unknown), in
 * which case nothing — stock included — changes.
 */
async function cancelPendingOrderInTransaction(
  tx: DbExecutor,
  orderId: string,
  paymentStatus: "failed" | "expired",
): Promise<boolean> {
  const cancelled = await orderService.cancelPendingOrderRow(tx, orderId);
  if (!cancelled) {
    return false;
  }

  const items = await orderService.getOrderItemQuantities(tx, orderId);
  await releaseStock(tx, items);
  await paymentRecordService.setPaymentStatus(tx, orderId, paymentStatus);

  return true;
}

/**
 * T4 — cancel a pending order and release its reservation in one transaction.
 * The transaction wrapper around `cancelPendingOrderInTransaction`.
 */
export async function cancelPendingOrder(
  orderId: string,
  paymentStatus: "failed" | "expired",
): Promise<boolean> {
  return db.transaction((tx) =>
    cancelPendingOrderInTransaction(tx, orderId, paymentStatus),
  );
}

export type PaymentEventOutcome =
  | "duplicate"
  | "ignored"
  | "paid"
  | "cancelled";

export type ProcessPaymentEventResult = {
  outcome: PaymentEventOutcome;
  orderId: string | null;
};

const ACTED_EVENT_TYPES = new Set<string>([
  "checkout.session.completed",
  "checkout.session.expired",
  "checkout.session.async_payment_failed",
]);

/**
 * T3 — apply a verified webhook event (checkout-flow.md).
 *
 * One transaction contains the event claim and every change it guards, so a
 * rollback un-claims the event and the provider's retry reprocesses it. The
 * order is: claim → lock the order → transition. Lock order matches
 * checkout-flow.md: `stripe_events` insert, then the order row, then (cancel
 * only) inventory rows via `releaseStock` in ascending variant-id order, then
 * the cart-lines DELETE without a cart-row lock.
 *
 * Events for another project sharing the provider account arrive here, so an
 * unknown order is ignored, never an error. No event id, order id, email,
 * address, token, or payload is ever logged.
 */
export async function processPaymentEvent(
  event: ProviderEvent,
): Promise<ProcessPaymentEventResult> {
  return db.transaction(async (tx) => {
    const claimed = await paymentRecordService.claimProviderEvent(tx, {
      eventId: event.id,
      type: event.type,
    });
    if (!claimed) {
      return { outcome: "duplicate", orderId: null };
    }

    if (!ACTED_EVENT_TYPES.has(event.type) || event.orderId === null) {
      return { outcome: "ignored", orderId: event.orderId };
    }

    const order = await orderService.lockOrder(tx, event.orderId);
    if (!order) {
      console.warn("Ignoring webhook event for an unknown order.", {
        type: event.type,
      });
      return { outcome: "ignored", orderId: event.orderId };
    }

    if (event.type === "checkout.session.completed") {
      // Card-only V1: a completed session that is not paid cannot mark an
      // order paid (declined/processing states are not acted on).
      if (event.paymentStatus !== "paid") {
        console.warn("Ignoring webhook event for an unpaid checkout session.", {
          type: event.type,
        });
        return { outcome: "ignored", orderId: event.orderId };
      }

      // Duplicate delivery under a new event id: the state already won.
      if (order.status === "paid") {
        return { outcome: "ignored", orderId: event.orderId };
      }

      // Money captured after a release. No refund path in V1; leave the order
      // cancelled and never re-reserve stock. Manual reconciliation only.
      if (order.status === "cancelled") {
        console.error(
          "Reconciliation required: payment completed for a cancelled order.",
          { type: event.type },
        );
        return { outcome: "ignored", orderId: event.orderId };
      }

      // paid is accepted only from pending (checkout-flow.md).
      if (order.status !== "pending") {
        return { outcome: "ignored", orderId: event.orderId };
      }

      const expectedCurrency = siteConfig.currency.code.toLowerCase();
      if (
        event.amountTotal !== order.total ||
        event.currency !== expectedCurrency
      ) {
        console.error(
          "Reconciliation required: payment amount mismatch.",
          { type: event.type },
        );
        return { outcome: "ignored", orderId: event.orderId };
      }

      const markedPaid = await orderService.markOrderPaid(tx, event.orderId);
      if (!markedPaid) {
        return { outcome: "ignored", orderId: event.orderId };
      }

      await paymentRecordService.markPaymentSucceeded(tx, {
        orderId: event.orderId,
        paymentIntentId: event.paymentIntentId,
        sessionId: event.sessionId,
      });

      // cart_id may have been nulled (guest cart merged/deleted between
      // checkout and payment); clearing is then skipped (cosmetic).
      if (order.cartId !== null) {
        const items = await orderService.getOrderItemQuantities(
          tx,
          event.orderId,
        );
        await cartService.removePurchasedLines(
          tx,
          order.cartId,
          items.map((item) => item.variantId),
        );
      }

      // Stock was reserved at order creation and is never touched on payment.
      return { outcome: "paid", orderId: event.orderId };
    }

    // checkout.session.expired / checkout.session.async_payment_failed
    const paymentStatus =
      event.type === "checkout.session.expired" ? "expired" : "failed";
    const cancelled = await cancelPendingOrderInTransaction(
      tx,
      event.orderId,
      paymentStatus,
    );

    return cancelled
      ? { outcome: "cancelled", orderId: event.orderId }
      : { outcome: "ignored", orderId: event.orderId };
  });
}

/**
 * Send the confirmation email for an order that a payment event just paid
 * (DEC-010). Called by the webhook AFTER `processPaymentEvent`'s transaction
 * has committed.
 *
 * Never throws and never touches the order: a failed send leaves the payment
 * and the `paid` status exactly as they were. Only a fixed message and an
 * error name are logged — never the order number, email, token, or URL.
 */
export async function notifyOrderPaid(orderId: string): Promise<void> {
  try {
    const source = await orderService.getOrderConfirmationData(db, orderId);
    if (source === null) {
      return;
    }

    const { view, accessToken } = source;
    const orderUrl =
      accessToken === null
        ? `${siteConfig.url}/orders/${view.orderNumber}`
        : `${siteConfig.url}/orders/${view.orderNumber}?token=${accessToken}`;

    await sendOrderConfirmationEmail({
      orderNumber: view.orderNumber,
      email: view.email,
      createdAt: view.createdAt,
      items: view.items.map((item) => ({
        productName: item.productName,
        optionLabel: item.optionLabel,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        lineTotal: item.lineTotal,
      })),
      subtotal: view.subtotal,
      shippingTotal: view.shippingTotal,
      total: view.total,
      shipping: view.shipping,
      orderUrl,
      formatMoney: formatPrice,
    });
  } catch (error) {
    console.error("Order confirmation email failed.", {
      type: error instanceof Error ? error.name : typeof error,
    });
  }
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
