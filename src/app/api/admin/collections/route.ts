import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as collectionService from "@/modules/catalog/services/collection-service";
import { createCollectionSchema } from "@/modules/catalog/collection-validation";

export const GET = handle(async () => {
  await requireAdmin();
  return json(await collectionService.listCollectionsAdmin());
});

export const POST = handle(async (request) => {
  await requireAdmin();
  const input = await parseBody(request, createCollectionSchema);
  return json(await collectionService.createCollection(input), { status: 201 });
});
