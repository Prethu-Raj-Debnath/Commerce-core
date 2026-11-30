import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody, parseUuidParam } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as optionService from "@/modules/catalog/services/option-service";
import { updateOptionValueSchema } from "@/modules/catalog/validation";

type Context = { params: Promise<{ id: string }> };

export const PATCH = handle<Context>(async (request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "option value id");
  const input = await parseBody(request, updateOptionValueSchema);
  return json(await optionService.updateOptionValue(id, input.value));
});

export const DELETE = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "option value id");
  await optionService.deleteOptionValue(id);
  return json({ deleted: true });
});
