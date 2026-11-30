import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseUuidParam } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as productService from "@/modules/catalog/services/product-service";

type Context = { params: Promise<{ id: string }> };

export const POST = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "product id");
  return json(await productService.unpublishProduct(id));
});
