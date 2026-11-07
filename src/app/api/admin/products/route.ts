import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody, parseQuery } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";
import * as productService from "@/modules/catalog/services/product-service";
import {
  createProductSchema,
  listProductsQuerySchema,
} from "@/modules/catalog/validation";

export const GET = handle(async (request) => {
  await requireAdmin();
  const query = parseQuery(request, listProductsQuerySchema);
  return json(await productService.listProducts(query.status, query.q));
});

export const POST = handle(async (request) => {
  await requireAdmin();
  const input = await parseBody(request, createProductSchema);
  return json(await productService.createProduct(input), { status: 201 });
});
