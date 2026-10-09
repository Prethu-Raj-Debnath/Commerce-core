import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as variantService from "@/modules/catalog/services/variant-service";
import { updateVariantSchema } from "@/modules/catalog/validation";

type Context = { params: Promise<{ id: string }> };

export const GET = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const { id } = await context.params;
  return json(await variantService.getVariant(id));
});

export const PATCH = handle<Context>(async (request, context) => {
  await requireAdmin();
  const { id } = await context.params;
  const input = await parseBody(request, updateVariantSchema);
  return json(await variantService.updateVariant(id, input));
});

export const DELETE = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const { id } = await context.params;
  await variantService.deleteVariant(id);
  return json({ deleted: true });
});
