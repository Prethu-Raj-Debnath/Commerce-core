import { z, type ZodType } from "zod";

import { BadRequestError } from "./errors";

const uuidSchema = z.uuid();
const ORDER_NUMBER_PATTERN = /^[0-9]{1,9}$/;

export function parseUuidParam(value: string, label = "ID"): string {
  if (!uuidSchema.safeParse(value).success) {
    throw new BadRequestError(`Invalid ${label}.`);
  }
  return value;
}

export function parseOrderNumberParam(value: string): number {
  if (!ORDER_NUMBER_PATTERN.test(value)) {
    throw new BadRequestError("Invalid order number.");
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new BadRequestError("Invalid order number.");
  }
  return parsed;
}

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
