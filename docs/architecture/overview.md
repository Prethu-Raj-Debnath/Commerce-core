# System Overview

This document explains the high-level architecture of Commerce-Core and how
its major components collaborate. Project vision and goals are documented
in `vision.md`. Major architectural decisions are recorded in
`decisions.md` — this document reflects those decisions rather than
replacing them.

---

## High-Level Architecture

```mermaid
flowchart LR
    Client["Browser / Client"]

    subgraph App["Commerce-Core (modular monolith)"]
        Auth["Authentication & Access"]
        Catalog
        Cart
        Checkout
        Admin
        Customers
        Payments
        Orders
        Inventory
        Notifications
    end

    Postgres[("PostgreSQL")]
    Stripe["Stripe"]
    Cloudinary["Cloudinary"]
    Resend["Resend"]

    Client --> Auth
    Client --> Catalog
    Client --> Cart
    Client --> Checkout
    Client --> Admin
    Client --> Customers

    Catalog --> Auth
    Cart --> Catalog
    Customers --> Auth

    Checkout --> Cart
    Checkout --> Inventory
    Checkout --> Payments
    Checkout --> Orders
    Checkout --> Notifications

    Admin --> Auth
    Admin --> Catalog
    Admin --> Inventory
    Admin --> Orders
    Admin --> Customers

    Catalog --> Postgres
    Inventory --> Postgres
    Orders --> Postgres
    Customers --> Postgres

    Payments --> Stripe
    Notifications --> Resend
    Catalog --> Cloudinary
```

Notice Checkout and Admin are the only nodes with several outgoing edges —
everything else is called, not calling. That asymmetry is the point (see
DEC-006, modular monolith). Frontend/backend technology names are
intentionally generic here — locked in `tech-stack.md`, not this document.

---

## Major Components

Full detail, responsibilities, and dependencies for each are in
`modules.md`. Summary:

| Module | Purpose |
|---|---|
| Authentication & Access | Identity and role-based authorization |
| Catalog | What can be sold — products, variants, categories, browsing/search |
| Inventory | Stock tracking and checkout-time validation |
| Cart | Pre-checkout purchase intent |
| Checkout | Orchestrates cart → payment → order (primary orchestrator) |
| Payments | Isolated Stripe integration |
| Orders | Immutable record of completed purchases (passive data owner) |
| Customers | Profile and address data |
| Admin | Store-operator management surface (second orchestrator) |
| Notifications | Order confirmation email via Resend |
| Promotions *(Enhancement Backlog)* | Coupons and discounts — not built until after Core Release |

---

## Design Principles

- **Modular monolith, not microservices or undifferentiated CRUD.**
  Business logic is organized into modules with explicit ownership and
  dependencies, enforced by discipline rather than a network boundary.
  Preserves simplicity now while leaving a module extractable later if a
  requirement genuinely justifies it (DEC-006).
- **No abstraction without a concrete requirement.** Applies to payment
  providers, tax handling, and anything else that isn't a real, current
  need (`AGENTS.md`, YAGNI).
- **Isolation over pluggability for external integrations.** Payments
  wraps Stripe, Notifications wraps Resend, Catalog handles Cloudinary —
  each in a dedicated service module rather than a swappable-provider
  interface. Cheap now, refactorable later if a second provider becomes
  real (DEC-002).
- **Attribute-based catalog, not category-specific.** Justified by the
  actual goal of reuse across client verticals (DEC-003) — not a
  hypothetical future one.
- **Two orchestrators, everything else passive.** Checkout and Admin
  coordinate other modules; Orders, Payments, Notifications, and Inventory
  don't call each other — they're called (`modules.md`).
- **Phased delivery.** Core Release (Phases A–D) ships as a complete,
  deployable store before Enhancement Backlog work starts — nothing is cut,
  only sequenced (DEC-005, `scope.md`).

---

## Request Flow (short)

A representative flow — customer completing a purchase — described by what
happens, not which module does it:

```mermaid
flowchart LR
    A[Validate inventory] --> B[Create payment session]
    B --> C[Wait for payment confirmation]
    C --> D[Create order]
    D --> E[Trigger notification]
```

Checkout is the module performing every step here — consistent with the
orchestrator pattern above.

---

## Why This Architecture?

- **Modular monolith** — probably the single biggest architectural
  decision in this document. It keeps deployment and operations as simple
  as a single application while still forcing real module boundaries in
  code, so the system doesn't quietly become a pile of shared tables with
  no ownership.
- **Orchestrator pattern (Checkout, Admin) instead of peer-to-peer module
  calls** — keeps the dependency graph shallow and traceable. A tangle of
  modules calling each other directly is harder to reason about and change
  than a small number of coordinators calling passive data owners.
- **Payments isolated rather than abstracted** — protects the rest of the
  system from Stripe-specific detail without paying for flexibility (a
  second provider) that isn't a real requirement yet.
- **Attribute-based catalog** — the one place extra upfront complexity was
  accepted deliberately, because reusability across verticals is a stated
  project goal, not a guess about the future.
- **Phased build (Core Release → Enhancement Backlog)** — the single
  biggest risk on this project's timeline is not finishing, not missing a
  feature. Architecture and scope both protect against the same failure
  mode.