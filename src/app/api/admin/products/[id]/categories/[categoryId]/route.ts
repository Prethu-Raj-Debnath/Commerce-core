import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseUuidParam } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as productService from "@/modules/catalog/services/product-service";

type Context = { params: Promise<{ id: string; categoryId: string }> };

export const DELETE = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const params = await context.params;
  const id = parseUuidParam(params.id, "product id");
  const categoryId = parseUuidParam(params.categoryId, "category id");
  await productService.unlinkCategory(id, categoryId);
  return json({ unlinked: true });
});
