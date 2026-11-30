import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseUuidParam } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as imageService from "@/modules/catalog/services/image-service";

type Context = { params: Promise<{ id: string; imageId: string }> };

export const DELETE = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const params = await context.params;
  const productId = parseUuidParam(params.id, "product id");
  const imageId = parseUuidParam(params.imageId, "image id");
  await imageService.deleteProductImage(productId, imageId);
  return json({ deleted: true });
});
