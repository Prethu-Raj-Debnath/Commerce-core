# Backend Architecture & Conventions

Source of truth for how request-handling code is organized. `modules.md`
defines *what* each module owns; this document defines *how* it is laid out in
code. See DEC-027 for why these conventions exist.

---

## Layering

```
Route Handler (src/app/api/**/route.ts)
  → auth guard (src/lib/auth/server.ts)
  → validation (zod, module-owned schemas)
  → module service (src/modules/<module>/services/*.ts)
  → Drizzle (src/lib/db)
```

- **Route Handlers are thin.** They authenticate, validate, delegate, and
  return. No business rules, no SQL.
- **Module services hold the logic.** They own their module's data and are the
  only place that module's tables are written.
- **`db` is the only data-access layer** (DEC-007). No raw SQL outside services
  unless a query genuinely can't be expressed through Drizzle.

## Module folder convention

```
src/modules/<module>/
  validation.ts          # zod input schemas for this module
  queries.ts             # shared query fragments (e.g. purchasable check)
  services/
    <resource>-service.ts
```

## Route Handler pattern

```ts
import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { parseBody } from "@/lib/api/validation";
import { requireAdmin } from "@/lib/auth/server";

export const POST = handle(async (request) => {
  await requireAdmin();
  const input = await parseBody(request, createThingSchema);
  return json(await thingService.create(input), { status: 201 });
});
```

Dynamic segments receive `params` as a promise (Next 15+):

```ts
type Context = { params: Promise<{ id: string }> };
export const GET = handle<Context>(async (_request, context) => {
  await requireAdmin();
  const { id } = await context.params;
  return json(await thingService.get(id));
});
```

## Authentication & authorization

- Server-side session access goes through `src/lib/auth/server.ts`
  (`getSession`, `requireSession`, `requireRole`, `requireAdmin`) — never
  `auth.api` directly.
- `requireSession()` throws `UnauthorizedError` (401); `requireRole()` throws
  `ForbiddenError` (403).
- Middleware (`src/middleware.ts`) only does an optimistic session-cookie check
  for `/admin/*` and redirects to `/sign-in`. The authoritative role check
  always happens in the handler via `requireAdmin()`. Guest/storefront routes
  stay public (PRD requires guest browsing and checkout).

## Validation

- Each module owns its own zod schemas (`validation.ts`). Validation is not
  centralized, per `modules.md` — the rules belong to the module that owns the
  data.
- `parseBody` / `parseQuery` (in `src/lib/api/validation.ts`) turn invalid
  input into a `BadRequestError` with issue details.

## Error handling & response shape

- Services throw typed errors from `src/lib/api/errors.ts`: `BadRequestError`,
  `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`,
  `InvariantError` (422, business-rule failures).
- `handle()` (`src/lib/api/handler.ts`) is the single place errors become HTTP
  responses. Unexpected errors are logged and returned as a generic 500 without
  leaking internals.
- Success responses are resource-shaped (no `{ data }` wrapper).
- Error responses use one envelope:

  ```json
  { "error": { "code": "CONFLICT", "message": "…", "details": "…" } }
  ```

- Raw Postgres constraint violations are translated in services using
  `src/lib/db/errors.ts` (unique → `ConflictError`, FK/RESTRICT →
  `NotFoundError`/`ConflictError`) — driver detail never reaches the API layer.

## Rate limiting

- Public mutation routes call `enforceRateLimit(request, tier)` from
  `src/lib/rate-limit/index.ts` before body/DB reads (DEC-056): `checkout`
  (5/60s), `cartWrite` (30/60s), `orderLookup` (5/15m), and `authWrite`
  (10/60s on auth POSTs).
- Rejections use `TooManyRequestsError` → `429 RATE_LIMITED` with a
  `Retry-After` header in the standard error envelope.
- With both `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` set, limits
  are enforced across instances; otherwise a per-process in-memory window is
  used. Tests bypass limiting unless `RATE_LIMIT_FORCE_ENABLE=1`.

## Module boundaries (as applied)

- **Inventory owns stock; Catalog does not depend on it.** An `inventory` row
  is materialised lazily on the first write (a missing row means quantity 0).
  Creating a variant therefore does not create an inventory row — this keeps
  the documented dependency graph (`Catalog → Auth` only) intact. Stock is set
  through the inventory endpoint. See `src/modules/inventory/service.ts`.
- **Commerce invariants live in services, not the schema** where a minimum
  count is involved: publish-time completeness (DEC-019) and post-publish
  delete/unlink guards (DEC-019a).

## Testing

- Vitest, integration-first, against a dedicated `TEST_DATABASE_URL` branch
  (never the dev/production database).
- `src/test/setup.ts` points the app DB client at the test branch; a guard
  (`src/test/db-identity.ts`, also applied before the migration in
  `global-setup.ts`) refuses to run unless the dev and test URLs resolve to
  different databases — comparing normalized endpoint identity and database
  name, so Neon pooled/direct endpoint pairs of the same branch are rejected.
- `src/test/global-setup.ts` applies migrations; `src/test/db.ts` truncates
  between tests.
- Scope: critical business rules (catalog invariants, inventory, auth guards) —
  not exhaustive coverage (PRD non-functional requirements).
