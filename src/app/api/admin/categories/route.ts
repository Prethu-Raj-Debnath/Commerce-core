import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as categoryService from "@/modules/catalog/services/category-service";
import { createCategorySchema } from "@/modules/catalog/validation";

export const GET = handle(async () => {
  await requireAdmin();
  return json(await categoryService.listCategories());
});

export const POST = handle(async (request) => {
  await requireAdmin();
  const input = await parseBody(request, createCategorySchema);
  return json(await categoryService.createCategory(input), { status: 201 });
});
