import { BadRequestError } from "@/lib/api/errors";
import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { requireAdmin } from "@/lib/auth/server";
import { cancelPendingOrderByAdmin } from "@/modules/admin/services/order-admin-service";

type Context = { params: Promise<{ orderNumber: string }> };

function parseOrderNumber(value: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new BadRequestError("Invalid order number.");
  }
  return parsed;
}

/** Admin pending-order cancellation (DEC-042). */
export const POST = handle<Context>(async (_request, context) => {
  await requireAdmin();

  const { orderNumber } = await context.params;
  await cancelPendingOrderByAdmin(parseOrderNumber(orderNumber));

  return json({ success: true });
});
