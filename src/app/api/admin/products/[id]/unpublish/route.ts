import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { requireAdmin } from "@/lib/auth/server";
import * as productService from "@/modules/catalog/services/product-service";

type Context = { params: Promise<{ id: string }> };

export const POST = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const { id } = await context.params;
  return json(await productService.unpublishProduct(id));
});
