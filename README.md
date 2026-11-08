# Commerce-Core

Commerce-Core is a production-oriented e-commerce foundation for small and
medium-sized businesses. It is being built as a modular Next.js application
with PostgreSQL as its single database.

Phases A (Foundation), B (Storefront), C (Commerce), and D (Admin) are
implemented, and Enhancement Backlog Stage 1 is implemented (storefront product
sorting, collections, homepage content management, basic admin analytics —
DEC-043 to DEC-048). What remains: Enhancement Backlog option filters
(pending) and Stage 2 items deferred (rate limiting, Redis caching, media
management UI, wishlist, coupons). Product scope, architecture, and accepted
decisions are documented in [`docs/`](docs/).

## Local development

### Prerequisites

- Node.js 20 or later
- pnpm 10 or later

### Start the application

1. Copy `.env.example` to `.env.local`.
2. Run `pnpm install`.
3. Run `pnpm dev`.
4. Open [http://localhost:3000](http://localhost:3000).

## Running payments locally

Payments require these variables in `.env.local`:

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `RESEND_API_KEY`
- `EMAIL_FROM`

Locally, `STRIPE_WEBHOOK_SECRET` comes from the Stripe CLI listener:

```sh
stripe listen --events checkout.session.completed,checkout.session.expired,checkout.session.async_payment_failed --forward-to localhost:3000/api/webhooks/stripe
```

Restart the server after editing `.env.local`.

Resend's sandbox sender `onboarding@resend.dev` delivers only to the Resend
account's own address.

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start the local development server |
| `pnpm lint` | Run ESLint |
| `pnpm build` | Create a production build |
| `pnpm start` | Start a production build locally |
| `pnpm db:generate` | Generate migrations from the Drizzle schema |
| `pnpm db:migrate` | Apply pending migrations to the configured database |
| `pnpm db:studio` | Open Drizzle Studio for the configured database |
| `pnpm db:seed` | Run the seed entry point |
| `pnpm db:check-test` | Verify the separate test-database connection without changing data |

For database work, put the Neon development connection string in
`.env.local` as `NEON_DATABASE_URL`. Configure `TEST_DATABASE_URL` with a
separate Neon branch before adding integration tests; it must never target the
development or production database.

## Project structure

- `src/app/` — Next.js routes, layouts, and route handlers.
- `src/components/` — reusable UI components; `ui/` contains shadcn/ui
  primitives.
- `src/lib/` — small shared, framework-neutral utilities.
- `src/modules/` — business-module boundaries; implementations are added
  issue by issue.
- `src/test/` — test support and tests as they are introduced.
- `docs/` — product scope, architecture, technology decisions, and roadmap.

The module directories reserve the boundaries defined in
[`docs/architecture/modules.md`](docs/architecture/modules.md); this avoids
mixing domain logic while still keeping each implementation incremental.

## Documentation

- [`docs/prd.md`](docs/prd.md) — product requirements
- [`docs/scope.md`](docs/scope.md) — phase boundaries and exclusions
- [`docs/roadmap.md`](docs/roadmap.md) — delivery sequence
- [`docs/tech-stack.md`](docs/tech-stack.md) — selected technologies
- [`docs/architecture/overview.md`](docs/architecture/overview.md) — system overview
- [`docs/decisions.md`](docs/decisions.md) — accepted engineering decisions
