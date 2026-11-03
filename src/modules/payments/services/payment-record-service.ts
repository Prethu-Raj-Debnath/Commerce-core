/**
 * Payments module — payment record writes only (DEC-002, DEC-031).
 *
 * This step deliberately contains no Stripe code. Checkout creates the
 * provider session later and fills the provider ids; the pending row exists
 * first so the order's payment attempt is part of T1.
 */
import { and, eq, isNull } from "drizzle-orm";

import { payments } from "@/lib/db/schema";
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
