import { z } from "zod";

import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody, parseUuidParam } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as imageService from "@/modules/catalog/services/image-service";

const directImageSchema = z.object({
  publicId: z.string().trim().min(1).max(500),
  url: z.string().trim().min(1).max(2048),
  altText: z.string().trim().max(500).optional(),
});

type Context = { params: Promise<{ id: string }> };

/** Persist metadata for a product-bound, browser-direct Cloudinary upload. */
export const POST = handle<Context>(async (request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "product id");
  const input = await parseBody(request, directImageSchema);
  return json(await imageService.addDirectProductImage(id, input), {
    status: 201,
  });
});
