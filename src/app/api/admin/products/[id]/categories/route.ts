import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody, parseUuidParam } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as productService from "@/modules/catalog/services/product-service";
import { linkCategorySchema } from "@/modules/catalog/validation";

type Context = { params: Promise<{ id: string }> };

export const POST = handle<Context>(async (request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "product id");
  const input = await parseBody(request, linkCategorySchema);
  await productService.linkCategory(id, input.categoryId);
  return json({ linked: true }, { status: 201 });
});
