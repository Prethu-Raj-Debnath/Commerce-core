import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody, parseUuidParam } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as variantService from "@/modules/catalog/services/variant-service";
import { updateVariantSchema } from "@/modules/catalog/validation";

type Context = { params: Promise<{ id: string }> };

export const GET = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "variant id");
  return json(await variantService.getVariant(id));
});

export const PATCH = handle<Context>(async (request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "variant id");
  const input = await parseBody(request, updateVariantSchema);
  return json(await variantService.updateVariant(id, input));
});

export const DELETE = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "variant id");
  await variantService.deleteVariant(id);
  return json({ deleted: true });
});
