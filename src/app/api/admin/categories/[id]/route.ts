import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody, parseUuidParam } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as categoryService from "@/modules/catalog/services/category-service";
import { updateCategorySchema } from "@/modules/catalog/validation";

type Context = { params: Promise<{ id: string }> };

export const GET = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "category id");
  return json(await categoryService.getCategory(id));
});

export const PATCH = handle<Context>(async (request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "category id");
  const input = await parseBody(request, updateCategorySchema);
  return json(await categoryService.updateCategory(id, input));
});

export const DELETE = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "category id");
  await categoryService.deleteCategory(id);
  return json({ deleted: true });
});
