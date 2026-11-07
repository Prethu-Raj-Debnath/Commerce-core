import { z } from "zod";

import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import { getCloudinary } from "@/lib/cloudinary/client";
import * as productService from "@/modules/catalog/services/product-service";

const signatureInputSchema = z.object({
  productId: z.uuid(),
});

/**
 * Creates a product-bound, short-lived Cloudinary upload signature (DEC-041).
 * The product id is validated before signing so an admin cannot create signed
 * uploads for arbitrary folders, and the provider secret never leaves here.
 */
export const POST = handle(async (request) => {
  await requireAdmin();
  const { productId } = await parseBody(request, signatureInputSchema);
  await productService.getProduct(productId);

  const cloudinary = getCloudinary();
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  if (!apiSecret || !apiKey || !cloudName) {
    throw new Error("Cloudinary is not configured.");
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const folder = `commerce-core/products/${productId}`;
  const signature = cloudinary.utils.api_sign_request(
    { folder, timestamp },
    apiSecret,
  );

  return json({ signature, timestamp, apiKey, cloudName, folder });
});
