import { NextResponse } from "next/server";

import type { ApiErrorCode } from "./errors";

export type ErrorPayload = {
  error: {
    code: ApiErrorCode;
    message: string;
    details?: unknown;
  };
};

export function json<T>(data: T, init?: ResponseInit): NextResponse<T> {
  return NextResponse.json(data, init);
}

/**
 * Single error envelope for every Route Handler, produced only by
 * `handle()`. Success responses stay resource-shaped (no `{ data: ... }`
 * wrapper) to keep payloads boring and predictable.
 */
export function errorResponse(
  status: number,
  code: ApiErrorCode,
  message: string,
  details?: unknown,
  headers?: HeadersInit,
): NextResponse<ErrorPayload> {
  return NextResponse.json(
    { error: { code, message, ...(details !== undefined ? { details } : {}) } },
    { status, ...(headers !== undefined ? { headers } : {}) },
  );
}
