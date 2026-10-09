import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as optionService from "@/modules/catalog/services/option-service";
import { createOptionSchema } from "@/modules/catalog/validation";

type Context = { params: Promise<{ id: string }> };

export const GET = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const { id } = await context.params;
  return json(await optionService.listOptions(id));
});

export const POST = handle<Context>(async (request, context) => {
  await requireAdmin();
  const { id } = await context.params;
  const input = await parseBody(request, createOptionSchema);
  return json(await optionService.createOption(id, input.name), { status: 201 });
});
