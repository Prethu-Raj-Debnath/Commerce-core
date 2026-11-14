import { z } from "zod";

import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import { getCloudinary } from "@/lib/cloudinary/client";
import * as productService from "@/modules/catalog/services/product-service";

const signatureInputSchema = z.union([
  z.object({ productId: z.uuid() }),
  z.object({ target: z.literal("homepage-hero") }),
]);

/**
 * Creates a short-lived Cloudinary upload signature for a product or the
 * homepage hero (DEC-041). A product id is validated before signing so an
 * admin cannot create signed uploads for arbitrary folders, and the provider
 * secret never leaves here.
 */
export const POST = handle(async (request) => {
  await requireAdmin();
  const input = await parseBody(request, signatureInputSchema);

  let folder: string;
  if ("productId" in input) {
    await productService.getProduct(input.productId);
    folder = `commerce-core/products/${input.productId}`;
  } else {
    folder = "commerce-core/homepage";
  }

  const cloudinary = getCloudinary();
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  if (!apiSecret || !apiKey || !cloudName) {
    throw new Error("Cloudinary is not configured.");
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const signature = cloudinary.utils.api_sign_request(
    { folder, timestamp },
    apiSecret,
  );

  return json({ signature, timestamp, apiKey, cloudName, folder });
});
