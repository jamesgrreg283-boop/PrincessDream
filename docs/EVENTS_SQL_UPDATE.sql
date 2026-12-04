-- ============================================================
-- PrincessDream — Events update (adults, promo consent, banner,
-- babies come free)
-- Paste into Supabase → SQL Editor → Run
-- Does NOT change bookings / blocked_slots
-- Safe to re-run (IF NOT EXISTS).
-- ============================================================

-- If you already ran the earlier adults/consent SQL, you only need:
--   alter table public.events
--     add column if not exists babies_come_free boolean not null default false;

alter table public.events
  add column if not exists adult_tickets_enabled boolean not null default false,
  add column if not exists adult_price_pence integer
    check (adult_price_pence is null or adult_price_pence >= 0),
  add column if not exists adult_capacity integer
    check (adult_capacity is null or adult_capacity >= 0),
  add column if not exists adult_max_per_order integer not null default 6
    check (adult_max_per_order >= 1),
  add column if not exists babies_come_free boolean not null default false;

alter table public.event_ticket_types
  add column if not exists kind text not null default 'child'
    check (kind in ('child', 'adult'));

alter table public.event_orders
  add column if not exists promo_consent boolean not null default false,
  add column if not exists adult_quantity integer not null default 0
    check (adult_quantity >= 0),
  add column if not exists adult_unit_price_pence integer not null default 0
    check (adult_unit_price_pence >= 0);

alter table public.event_tickets
  add column if not exists attendee_kind text not null default 'child'
    check (attendee_kind in ('child', 'adult'));

-- Christmas party banner (date/time stay editable in admin — overlaid in the website)
update public.events
set
  banner_image_url = '/events/princess-christmas-party-2026-hq.jpg',
  updated_at = now()
where slug = 'princess-christmas-party-coventry-2026';

insert into public.event_ticket_types (
  event_id, name, description, price_pence, capacity, max_per_order, sort_order, active, kind
)
select
  e.id,
  'Adult ticket',
  'Admission for one accompanying adult (optional — only charged when adult tickets are enabled).',
  coalesce(e.adult_price_pence, 0),
  coalesce(e.adult_capacity, 40),
  coalesce(e.adult_max_per_order, 6),
  10,
  false,
  'adult'
from public.events e
where e.slug = 'princess-christmas-party-coventry-2026'
  and not exists (
    select 1
    from public.event_ticket_types t
    where t.event_id = e.id and t.kind = 'adult'
  );
