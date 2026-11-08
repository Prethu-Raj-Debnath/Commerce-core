import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as homepageService from "@/modules/content/services/homepage-service";
import { updateHomepageSchema } from "@/modules/content/validation";

export const GET = handle(async () => {
  await requireAdmin();
  return json(await homepageService.getHomepageContentAdmin());
});

export const PUT = handle(async (request) => {
  await requireAdmin();
  const input = await parseBody(request, updateHomepageSchema);
  return json(await homepageService.updateHomepageContent(input));
});
