/**
 * Payments module — payment record writes only (DEC-002, DEC-031).
 *
 * This step deliberately contains no Stripe code. Checkout creates the
 * provider session later and fills the provider ids; the pending row exists
 * first so the order's payment attempt is part of T1.
 */
import { and, eq, isNull, sql } from "drizzle-orm";

import { payments, stripeEvents } from "@/lib/db/schema";
import type { DbExecutor } from "@/lib/db/types";

export type InsertPendingPaymentData = {
  orderId: string;
  amount: number;
};

export async function insertPendingPayment(
  executor: DbExecutor,
  data: InsertPendingPaymentData,
): Promise<void> {
  await executor.insert(payments).values({
    order_id: data.orderId,
    status: "pending",
    amount: data.amount,
  });
}

/**
 * Persist the provider session id for an order, only while it is still unset.
 * The guard makes a repeated write idempotent and never replaces an id the
 * webhook may have repaired first (checkout-flow.md T2).
 */
export async function setProviderSessionId(
  executor: DbExecutor,
  orderId: string,
  sessionId: string,
): Promise<void> {
  await executor
    .update(payments)
    .set({ provider_session_id: sessionId, updated_at: new Date() })
    .where(
      and(
        eq(payments.order_id, orderId),
        isNull(payments.provider_session_id),
      ),
    );
}

/**
 * The provider session id persisted for an order, or null when none is set
 * (or no payment row exists). Read-only; the caller owns the query runner.
 */
export async function getProviderSessionId(
  executor: DbExecutor,
  orderId: string,
): Promise<string | null> {
  const [row] = await executor
    .select({ providerSessionId: payments.provider_session_id })
    .from(payments)
    .where(eq(payments.order_id, orderId))
    .limit(1);

  return row?.providerSessionId ?? null;
}

export type ProviderEventClaim = {
  eventId: string;
  type: string;
};

/**
 * Claim a provider event id in the webhook ledger (DEC-035). The unique
 * `provider_event_id` makes `ON CONFLICT DO NOTHING` a race-free claim: only
 * the caller whose INSERT produced a row may process the event. Run inside the
 * same transaction as the state change so a later rollback un-claims it and
 * the provider's retry legitimately reprocesses.
 */
export async function claimProviderEvent(
  executor: DbExecutor,
  event: ProviderEventClaim,
): Promise<boolean> {
  const rows = await executor
    .insert(stripeEvents)
    .values({ provider_event_id: event.eventId, type: event.type })
    .onConflictDoNothing({ target: stripeEvents.provider_event_id })
    .returning({ id: stripeEvents.id });

  return rows.length > 0;
}

export type MarkPaymentSucceededData = {
  orderId: string;
  paymentIntentId: string | null;
  sessionId: string | null;
};

/**
 * Record a successful payment on a still-pending payment row. Provider ids
 * are filled only when still unset (`coalesce`), so a repaired session id and
 * a payment intent are never overwritten. The `status = 'pending'` guard makes
 * a terminal status immutable.
 */
export async function markPaymentSucceeded(
  executor: DbExecutor,
  data: MarkPaymentSucceededData,
): Promise<void> {
  await executor
    .update(payments)
    .set({
      status: "succeeded",
      provider_payment_intent_id: sql`coalesce(${payments.provider_payment_intent_id}, ${data.paymentIntentId})`,
      provider_session_id: sql`coalesce(${payments.provider_session_id}, ${data.sessionId})`,
      updated_at: new Date(),
    })
    .where(
      and(eq(payments.order_id, data.orderId), eq(payments.status, "pending")),
    );
}

/**
 * Record a terminal failure/expiry on a still-pending payment. Guarded so a
 * late compensation or webhook can never overwrite `succeeded`.
 */
export async function setPaymentStatus(
  executor: DbExecutor,
  orderId: string,
  status: "failed" | "expired",
): Promise<void> {
  await executor
    .update(payments)
    .set({ status, updated_at: new Date() })
    .where(and(eq(payments.order_id, orderId), eq(payments.status, "pending")));
}
