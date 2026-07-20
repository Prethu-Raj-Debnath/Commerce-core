# Technology Stack — Commerce-Core Version 1

This document describes the current technology decisions for Commerce-Core.
These are the default choices unless an Architecture Decision Record (ADR)
supersedes them.

## Frontend

- Next.js (App Router)
- React
- TypeScript
- Tailwind CSS
- shadcn/ui

## Backend

- **Application Framework:** Next.js App Router (Route Handlers serve as the backend API)
- **Database:** PostgreSQL
- **ORM:** Drizzle ORM
- **Migrations:** Drizzle Kit
- **Search:** PostgreSQL Full-Text Search (V1)

## External Services

- **Media Storage:** Cloudinary
- **Payments:** Stripe (isolated in a dedicated service module — see DEC-002)
- **Email (Transactional):** Resend

## Testing

- Vitest

## Deployment

- Vercel (frontend + API)
- Neon PostgreSQL (managed database)
- Cloudinary (media CDN — configured separately)

## Explicitly Out of Scope for Version 1

| Technology | Reason |
|---|---|
| MongoDB | PostgreSQL is the single database. No dual-database requirement exists. |
| Express.js / Fastify | Next.js Route Handlers serve as the API layer. A separate backend framework adds operational overhead with no benefit for a modular monolith. |
| Redis | Not part of the Core Release. Will be introduced post-Core as an engineering enhancement for caching, rate limiting, and background jobs if justified by measured bottlenecks. |
| Elasticsearch / Meilisearch / Algolia | PostgreSQL Full-Text Search covers V1 search requirements. A dedicated search engine is a Version 2 consideration. |
| Multi-provider payment abstraction | Stripe only for V1 (see DEC-002). |

## AI Guidance

Unless explicitly discussing alternatives or evaluating architectural trade-offs,
assume this technology stack throughout the project.

If recommending a different technology, explain:

1. Why it is better.
2. What problems it solves.
3. Migration cost.
4. Whether the change is worthwhile for Commerce-Core.