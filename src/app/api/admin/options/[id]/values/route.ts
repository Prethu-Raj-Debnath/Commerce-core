import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody, parseUuidParam } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as optionService from "@/modules/catalog/services/option-service";
import { createOptionValueSchema } from "@/modules/catalog/validation";

type Context = { params: Promise<{ id: string }> };

export const POST = handle<Context>(async (request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "option id");
  const input = await parseBody(request, createOptionValueSchema);
  return json(await optionService.createOptionValue(id, input.value), {
    status: 201,
  });
});
