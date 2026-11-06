# Checkout Flow — Order State Machine and Transactions

Operational contract for how an order moves from `pending` to a terminal state, where the
transaction boundaries sit, and how concurrent checkout and payment events are ordered.
The schema-level contract is `docs/architecture/erd.md` (Phase C). The decisions behind
this flow are DEC-031…DEC-038.

## Stock invariant

Stock is decremented if and only if
`orders.status IN ('pending', 'paid', 'shipped', 'delivered')`. `cancelled` means the
reservation was released exactly once. There is no reservation table; `orders` and
`order_items` are the record of what is held (DEC-032).

## States

| State | Meaning | Stock |
|---|---|---|
| `pending` | Order created; Stripe session created or being created; payment not confirmed | **Reserved** — units were decremented at creation |
| `paid` | Stripe confirms the payment | **Kept** — already decremented; never decremented again |
| `cancelled` | Session expired, payment failed, or session creation was compensated | **Released** — units incremented back exactly once |
| `shipped` | Admin fulfilled (Phase D — not implemented in Phase C) | Kept |
| `delivered` | Admin marked delivered (Phase D) | Kept |

`shipped` and `delivered` keep the state machine complete so Phase D does not need a
redesign; Phase C creates no route that performs them.

## Allowed transitions

| From | To | Trigger | Actor | Stock action |
|---|---|---|---|---|
| — | `pending` | `POST /api/checkout` succeeds inside one DB transaction | Checkout | **Decrement** once, same transaction as the order insert |
| `pending` | `paid` | `checkout.session.completed` with `payment_status = 'paid'`, and amount/currency matching the order (DEC-038) | Stripe webhook → Checkout | **Keep**; set `paid_at`, payment `succeeded`; clear purchased cart lines; send confirmation email after commit |
| `pending` | `cancelled` | `checkout.session.expired` | Stripe webhook → Checkout | **Release** once; payment `expired` |
| `pending` | `cancelled` | `checkout.session.async_payment_failed` (defensive; card-only V1) | Stripe webhook → Checkout | **Release** once; payment `failed` |
| `pending` | `cancelled` | Stripe session creation or session-id persistence fails | Checkout compensation | **Release** once; payment `failed` |
| `pending` | `cancelled` | Re-checkout supersedes the pending order (DEC-037) | Checkout → Payments | **Release** once; payment `expired` |
| `pending` | `cancelled` | Admin cancels pending order (Phase D — DEC-042) | Admin -> Checkout/Payments | **Release** once; payment expired |
| `paid` | `shipped` | Admin action (Phase D) | Admin | Keep |
| `shipped` | `delivered` | Admin action (Phase D) | Admin | Keep |
| `paid` | `cancelled` | Not allowed in V1 — refunds are out of scope | — | Would require a Stripe refund and a stock decision; deliberately absent |
| `cancelled` | any | Terminal | — | — |
| `delivered` | any | Terminal | — | — |
| `paid` | `paid` | Duplicate webhook | — | No-op (status guard) |

The event names and `payment_status` values above are Stripe-facing.
UNCERTAIN: verify in Stripe docs.

## Transition mechanics

- Every transition starts with `SELECT … FROM orders WHERE id = ? FOR UPDATE` (or an
  `UPDATE … WHERE id = ? AND status = <expected> RETURNING id` guard) and proceeds only if
  the current state allows it. The row lock serializes competing `paid` and `cancelled`
  handlers for the same order.
- Stock release happens in the **same transaction** as the status change and only when the
  guard wins. That makes `checkout.session.expired`, compensation, and re-checkout
  cancellation idempotent even if more than one is attempted.
- `paid` is accepted only from `pending`. A `checkout.session.completed` for an order
  already `cancelled` must not mark it paid and must not re-reserve stock: log a critical
  reconciliation error (money captured after a release) and leave the order cancelled. V1
  has no refund path; this is a manual resolution case. This is expected to be impossible
  for card-only Checkout because Stripe does not expire a completed session — UNCERTAIN:
  verify in Stripe docs.
- Before `markOrderPaid` runs, the event's `amount_total` must equal `orders.total` and
  its lowercased currency must equal the configured currency; a null amount or currency
  counts as a mismatch (DEC-038). On a mismatch nothing is marked paid: the order stays
  `pending`, stock stays reserved, and a fixed "Reconciliation required" message is
  logged with no ids or payloads.
- Price is read live at creation and frozen in `order_items`; a status transition never
  recalculates totals (DEC-034).
- On `pending → paid`, delete only the cart lines that were ordered, matched by
  `orders.cart_id` and the order's `variant_id`s. Lines added after checkout are not
  touched. If `cart_id` was nulled (guest cart merged/deleted between checkout and payment),
  clearing is skipped — cosmetic, not a correctness issue.
- The confirmation email is sent **after** the transaction commits. A failed send does not
  roll back a payment; it is logged and the order remains `paid`. There is no outbox or
  queue in V1; Phase D admin resend is the recovery path (DEC-010).

## Re-checkout (DEC-037)

A pending order holds its reservation until the Stripe session expires. Without
supersede, a customer who leaves the hosted payment page and retries would be blocked by
that pending order. The sequence is Stripe first, local second, so a customer can never pay
for an order already cancelled.

1. `POST /api/checkout` finds a pending order for the cart.
2. Payments expires the old Stripe session through the Stripe API. UNCERTAIN: verify in
   Stripe docs that an open Checkout Session can be expired via the API and what error is
   returned if it already completed.
3. If Stripe reports the session already completed, or the expire call fails, return 409
   "payment in progress" and change nothing.
4. If the pending order has no `payments.provider_session_id`, `SESSION_TTL` decides. Let
   `SESSION_TTL` be the lifetime passed to Stripe as the session expiry (30 minutes;
   UNCERTAIN: verify in Stripe docs the minimum allowed `expires_at`).
   - `now - orders.created_at < SESSION_TTL + 5 minutes`: return 409 "payment in progress"
     and change nothing; a session may exist whose id was not persisted.
   - Otherwise any session for that order has expired by Stripe's own clock.
   Age is measured with the database clock. `SESSION_TTL` is one constant in the payments
   module configuration, never duplicated.
5. After Stripe confirms expiry, a short local transaction locks the old order row, applies
   the guarded `pending → cancelled` transition, releases its stock, sets its payment
   record to `expired`, and commits.
6. Only then does the new T1 open for the new order. The later
   `checkout.session.expired` webhook is a no-op via the status guard.

## Transaction boundaries

**T1 — order creation (`POST /api/checkout`)**

1. Resolve cart identity (session `user_id` or hashed guest token).
2. `SELECT … FROM carts WHERE id = ? FOR UPDATE` — serializes simultaneous checkouts from
   the same cart.
3. **Pre-T1 supersede, then an in-T1 re-check (DEC-037).** If a pending order exists for
   the cart, the DEC-037 supersede procedure runs before T1 opens (see "Re-checkout");
   T1 proceeds only once the old order is cancelled or none was pending. After step 2
   takes the cart row lock, T1 re-checks whether a pending order exists for the cart. If
   one exists, return 409 "checkout in progress" and change nothing — do not supersede
   inside T1. This closes the race where two simultaneous requests both pass the pre-T1
   supersede and would otherwise both create a pending order for the same cart.
4. Read cart lines joined to `variants` / `products`; verify every line is purchasable
   using the existing `purchasableCondition()` (DEC-015) and read live prices.
5. Compute subtotal, flat shipping (DEC-012, DEC-031), and total.
6. Reserve stock: for each line in **ascending `variant_id` order**, run the guarded
   decrement `UPDATE inventory SET quantity = quantity - n WHERE variant_id = ? AND
   quantity >= n RETURNING …`. No row ⇒ insufficient stock (or no inventory row, which
   means 0) ⇒ `InvariantError`; the transaction rolls back all prior decrements.
7. Insert `orders` (pending), `order_items` snapshots, and `payments` (pending, amount =
   total).
8. Commit.

**T2 — Stripe session** (outside any transaction): create the Checkout Session with
`customer_email` and `client_reference_id = order.id`, metadata
`{ orderId, orderNumber }`, a single line item for the order total, a short `expires_at`,
and success/cancel URLs on our domain (DEC-031). Then a short transaction writes
`payments.provider_session_id`. Failure to persist the id is logged and ignored; the
webhook repairs it from metadata.

**T3 — webhook** (one transaction): claim the event
(`INSERT … ON CONFLICT DO NOTHING` on `provider_event_id`) → lock the order row → apply the
transition and the stock/payment/cart changes → commit. Signature verification happens
before this, outside the transaction, in Payments (DEC-035).

**T4 — compensation** (one transaction): the same `pending → cancelled` transition as
expiry; used when T2 fails.

**Lock ordering:** carts → inventory rows (ascending `variant_id`) → orders. Webhook,
compensation, and the DEC-037 local cancellation lock orders → inventory rows (ascending
`variant_id`). No path acquires inventory before the cart, or the cart after inventory; no
path waits on an order lock while holding a cart lock, because the order does not exist
during T1. That prevents a deadlock cycle between a checkout and a webhook for the same or
overlapping items. Two concurrent checkouts with overlapping variants both acquire
inventory in ascending id order.

**Remaining races (accepted / mitigated):**
- Two simultaneous checkouts from the same cart → serialized by the cart row lock, and the
  in-T1 pending-order re-check guarantees at most one pending order per cart.
- Duplicate/out-of-order webhooks → unique event key + order row lock + status guards
  (DEC-035).
- Crash between T1 commit and T2 Stripe call → a `pending` order with stock reserved and no
  session. No cron is allowed (DEC-032). If the same cart checks out again, DEC-037's
  null-session age rule reclaims it after `SESSION_TTL + 5 minutes`; an order whose customer
  never returns stays stranded until Phase D admin cancellation (DEC-032, DEC-037).
- Price change between cart render and checkout → checkout charges the live price; the
  Stripe page shows the final amount. No client-supplied price is ever trusted.
- Stripe delivery, retry, and expiry behavior → UNCERTAIN: verify in Stripe docs.

## Not implemented in V1

- Refunds.
- Alerting for reconciliation cases.
