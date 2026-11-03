/**
 * Payments module — payment record writes only (DEC-002, DEC-031).
 *
 * This step deliberately contains no Stripe code. Checkout creates the
 * provider session later and fills the provider ids; the pending row exists
 * first so the order's payment attempt is part of T1.
 */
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
