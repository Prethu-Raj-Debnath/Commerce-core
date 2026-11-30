import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody, parseUuidParam } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as productService from "@/modules/catalog/services/product-service";
import { updateProductSchema } from "@/modules/catalog/validation";

type Context = { params: Promise<{ id: string }> };

export const GET = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "product id");
  return json(await productService.getProduct(id));
});

export const PATCH = handle<Context>(async (request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "product id");
  const input = await parseBody(request, updateProductSchema);
  return json(await productService.updateProduct(id, input));
});

export const DELETE = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "product id");
  await productService.deleteProduct(id);
  return json({ deleted: true });
});
