import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody, parseUuidParam } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as collectionService from "@/modules/catalog/services/collection-service";
import { updateCollectionSchema } from "@/modules/catalog/collection-validation";

type Context = { params: Promise<{ id: string }> };

export const GET = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "collection id");
  return json(await collectionService.getCollectionAdmin(id));
});

export const PATCH = handle<Context>(async (request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "collection id");
  const input = await parseBody(request, updateCollectionSchema);
  return json(await collectionService.updateCollection(id, input));
});

export const DELETE = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "collection id");
  await collectionService.deleteCollection(id);
  return json({ deleted: true });
});
