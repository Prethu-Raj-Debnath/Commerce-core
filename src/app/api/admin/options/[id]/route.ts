import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody, parseUuidParam } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as optionService from "@/modules/catalog/services/option-service";
import { updateOptionSchema } from "@/modules/catalog/validation";

type Context = { params: Promise<{ id: string }> };

export const PATCH = handle<Context>(async (request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "option id");
  const input = await parseBody(request, updateOptionSchema);
  return json(await optionService.updateOption(id, input.name));
});

export const DELETE = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const id = parseUuidParam((await context.params).id, "option id");
  await optionService.deleteOption(id);
  return json({ deleted: true });
});
