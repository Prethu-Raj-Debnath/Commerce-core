import { z } from "zod";

import { BadRequestError } from "@/lib/api/errors";
import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import { db } from "@/lib/db/client";
import { transitionOrderStatus } from "@/modules/admin/services/order-admin-service";

const updateOrderStatusSchema = z.object({
  status: z.enum(["shipped", "delivered"]),
});

type Context = { params: Promise<{ orderNumber: string }> };

function parseOrderNumber(value: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new BadRequestError("Invalid order number.");
  }
  return parsed;
}

/**
 * Admin fulfillment transition (DEC-027, DEC-042).
 *
 * Thin adapter: admin guard -> path/body validation -> one service call inside
 * a transaction -> JSON. The service owns the row lock and state-machine
 * validation; this handler never writes the order itself.
 */
export const PATCH = handle<Context>(async (request, context) => {
  await requireAdmin();

  const { orderNumber } = await context.params;
  const parsedOrderNumber = parseOrderNumber(orderNumber);
  const input = await parseBody(request, updateOrderStatusSchema);

  await db.transaction((tx) =>
    transitionOrderStatus(tx, parsedOrderNumber, input.status),
  );

  return json({ success: true });
});
