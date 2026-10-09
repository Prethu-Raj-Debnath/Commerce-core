import type { ZodType } from "zod";

import { BadRequestError } from "./errors";

export async function parseBody<T>(
  request: Request,
  schema: ZodType<T>,
): Promise<T> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    throw new BadRequestError("Request body must be valid JSON.");
  }

  const result = schema.safeParse(payload);
  if (!result.success) {
    throw new BadRequestError("Validation failed.", result.error.issues);
  }
  return result.data;
}

export function parseQuery<T>(request: Request, schema: ZodType<T>): T {
  const url = new URL(request.url);
  const params = Object.fromEntries(url.searchParams.entries());

  const result = schema.safeParse(params);
  if (!result.success) {
    throw new BadRequestError("Invalid query parameters.", result.error.issues);
  }
  return result.data;
}
