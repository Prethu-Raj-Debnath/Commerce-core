import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { requireAdmin } from "@/lib/auth/server";
import * as productService from "@/modules/catalog/services/product-service";

type Context = { params: Promise<{ id: string; categoryId: string }> };

export const DELETE = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const { id, categoryId } = await context.params;
  await productService.unlinkCategory(id, categoryId);
  return json({ unlinked: true });
});
