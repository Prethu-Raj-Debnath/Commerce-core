import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { requireAdmin } from "@/lib/auth/server";
import * as imageService from "@/modules/catalog/services/image-service";

type Context = { params: Promise<{ id: string; imageId: string }> };

export const DELETE = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const { imageId } = await context.params;
  await imageService.deleteProductImage(imageId);
  return json({ deleted: true });
});
