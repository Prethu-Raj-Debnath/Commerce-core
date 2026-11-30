import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody, parseUuidParam } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as collectionService from "@/modules/catalog/services/collection-service";
import { setCollectionProductsSchema } from "@/modules/catalog/collection-validation";

type Context = { params: Promise<{ id: string }> };

export const PUT = handle<Context>(async (request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "collection id");
  const { productIds } = await parseBody(request, setCollectionProductsSchema);
  return json(await collectionService.setCollectionProducts(id, productIds));
});
