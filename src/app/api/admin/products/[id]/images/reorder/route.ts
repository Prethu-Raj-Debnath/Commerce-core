import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody, parseUuidParam } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as imageService from "@/modules/catalog/services/image-service";
import { reorderImagesSchema } from "@/modules/catalog/validation";

type Context = { params: Promise<{ id: string }> };

/** Reorder a product's persisted images through the Catalog service. */
export const PATCH = handle<Context>(async (request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "product id");
  const input = await parseBody(request, reorderImagesSchema);
  await imageService.reorderProductImages(id, input.imageIds);
  return json({ success: true });
});
