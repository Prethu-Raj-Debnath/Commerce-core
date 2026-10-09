import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import { getVariantOrThrow } from "@/modules/catalog/services/shared";
import * as inventoryService from "@/modules/inventory/service";
import { updateInventorySchema } from "@/modules/catalog/validation";

type Context = { params: Promise<{ id: string }> };

export const GET = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const { id } = await context.params;
  await getVariantOrThrow(id);
  return json(await inventoryService.getStock(id));
});

export const PATCH = handle<Context>(async (request, context) => {
  await requireAdmin();
  const { id } = await context.params;
  await getVariantOrThrow(id);

  const input = await parseBody(request, updateInventorySchema);

  let level = await inventoryService.getStock(id);
  if (input.quantity !== undefined) {
    level = await inventoryService.setQuantity(id, input.quantity);
  } else if (input.delta !== undefined) {
    level = await inventoryService.adjustQuantity(id, input.delta);
  }
  if (input.lowStockThreshold !== undefined) {
    level = await inventoryService.setLowStockThreshold(
      id,
      input.lowStockThreshold,
    );
  }

  return json(level);
});
