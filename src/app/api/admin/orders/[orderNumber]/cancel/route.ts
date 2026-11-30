import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseOrderNumberParam } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import { cancelPendingOrderByAdmin } from "@/modules/admin/services/order-admin-service";

type Context = { params: Promise<{ orderNumber: string }> };

/** Admin pending-order cancellation (DEC-042). */
export const POST = handle<Context>(async (_request, context) => {
  await requireAdmin();

  const { orderNumber } = await context.params;
  await cancelPendingOrderByAdmin(parseOrderNumberParam(orderNumber));

  return json({ success: true });
});
