import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody, parseUuidParam } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as variantService from "@/modules/catalog/services/variant-service";
import { createVariantSchema } from "@/modules/catalog/validation";

type Context = { params: Promise<{ id: string }> };

export const GET = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "product id");
  return json(await variantService.listVariants(id));
});

export const POST = handle<Context>(async (request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "product id");
  const input = await parseBody(request, createVariantSchema);
  return json(await variantService.createVariant(id, input), { status: 201 });
});
