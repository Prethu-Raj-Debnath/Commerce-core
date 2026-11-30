import { BadRequestError } from "@/lib/api/errors";
import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseUuidParam } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as imageService from "@/modules/catalog/services/image-service";

type Context = { params: Promise<{ id: string }> };

export const GET = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "product id");
  return json(await imageService.listProductImages(id));
});

export const POST = handle<Context>(async (request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "product id");

  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    throw new BadRequestError('Expected a "file" field in the form data.');
  }

  const altText = formData.get("altText");
  const image = await imageService.addProductImage(
    id,
    {
      data: Buffer.from(await file.arrayBuffer()),
      mimetype: file.type,
      size: file.size,
    },
    typeof altText === "string" ? altText : undefined,
  );

  return json(image, { status: 201 });
});
