# Events & ticket booking

Public ticketed events are **separate** from private party bookings. No existing `bookings` / `blocked_slots` tables are altered.

## Apply the migration (required once)

In the Supabase SQL editor (or CLI), run:

`supabase/migrations/20261203120000_events_ticketing.sql`

This creates **new** tables only:

- `events`
- `event_ticket_types`
- `event_orders`
- `event_tickets`
- `event_expenses`

It also seeds a **draft** Princess Christmas Party (22 Dec 2026, Coventry, £20 child tickets, capacity 40) — unpublished until you set venue + start time in admin and publish.

## Admin

- Party bookings: `/admin/bookings`
- Events: `/admin/events` (linked from party bookings)

Same `ADMIN_PASSWORD` session.

## Public routes

- `/events` — list (published upcoming only)
- `/events/:slug` — detail + checkout
- `/event-success` — post-payment confirmation

## APIs

| Endpoint | Purpose |
| --- | --- |
| `GET /api/events` | Public list |
| `GET /api/events?slug=` | Public detail |
| `POST /api/create-event-checkout` | Reserve inventory + Stripe Checkout (rewrites to `/api/events`) |
| `GET /api/event-order-status?session_id=` | Poll after payment (rewrites to `/api/events`) |
| `GET/POST /api/admin/events` | Admin CRUD, check-in, expenses, export |

Event + checkout + order-status share one serverless function; admin login/me/logout share one. This stays within Vercel Hobby’s **12 function** limit.

Stripe webhook (`api/stripe-webhook.mjs`) branches on `metadata.checkout_type === "event_ticket"` so party deposit flow is unchanged.

## Env (optional additions)

Already using Stripe + Resend + Supabase service role.

```
# Separate Google Ads conversion for event tickets (not party deposits)
NEXT_PUBLIC_GOOGLE_ADS_EVENT_CONVERSION_LABEL=

# Optional event order inbox (defaults to ADMIN_BOOKING_EMAIL)
ADMIN_EVENT_EMAIL=
```

## Inventory & safety

- Prices and capacity come from the database only (never trusted from the client).
- **Only paid orders reduce remaining tickets.** Abandoned Stripe checkouts do not lock seats.
- Pending checkout rows still expire for cleanup (`EVENT_HOLD_MINUTES`); they no longer affect availability.
- Checkout uses idempotency keys; webhook marks orders paid once and emails once.
- RLS enabled with no anon policies — all access via service role on the server.

## Confirmation emails (parents)

After a successful Stripe payment, the webhook automatically emails:

1. **The buyer** (parent) — event details, order summary, child/adult ticket refs
2. **Admin inbox** — `ADMIN_EVENT_EMAIL` or `ADMIN_BOOKING_EMAIL` / `NOTIFY_EMAIL_TO`

Requires Vercel env:

- `RESEND_API_KEY`
- `RESEND_FROM_EMAIL` (verified sender/domain in Resend)

You can also **Resend email** from Admin → Events → Orders for any paid order.

## Publishing checklist

1. Apply migration.
2. Open `/admin/events` → select Princess Christmas Party.
3. Set venue, start/end time, age guidance, banner image URL, FAQs as needed.
4. Confirm ticket type (£20 / 40 capacity).
5. **Publish** only when ready (blocked until venue + start time are set).
