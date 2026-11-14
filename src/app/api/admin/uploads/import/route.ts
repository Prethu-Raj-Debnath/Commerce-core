import { z } from "zod";

import { handle } from "@/lib/api/handler";
import { BadRequestError } from "@/lib/api/errors";
import { json } from "@/lib/api/responses";
import { parseBody } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import { getCloudinary } from "@/lib/cloudinary/client";

const MAX_URL_LENGTH = 2048;

const importInputSchema = z.object({
  url: z
    .string()
    .trim()
    .max(MAX_URL_LENGTH, "URL must be at most 2048 characters.")
    .refine((value) => {
      try {
        return new URL(value).protocol === "https:";
      } catch {
        return false;
      }
    }, "URL must be an https URL."),
  target: z.literal("homepage-hero"),
});

/**
 * Imports a remote image into the homepage hero folder by asking Cloudinary to
 * fetch it. The server never downloads the URL itself, so the request does not
 * touch arbitrary hosts directly.
 */
export const POST = handle(async (request) => {
  await requireAdmin();
  const { url } = await parseBody(request, importInputSchema);

  const cloudinary = getCloudinary();
  try {
    const result = await cloudinary.uploader.upload(url, {
      folder: "commerce-core/homepage",
      resource_type: "image",
    });

    return json({ publicId: result.public_id, url: result.secure_url });
  } catch {
    throw new BadRequestError(
      "That link couldn't be imported as an image.",
    );
  }
});
