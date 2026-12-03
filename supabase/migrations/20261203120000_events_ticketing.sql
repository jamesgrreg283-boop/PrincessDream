-- Public ticketed events (NEW tables only — does not alter bookings / blocked_slots).
-- Apply via Supabase SQL editor or CLI. Server uses service role (bypasses RLS).

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  summary text,
  description text,
  banner_image_url text,
  location_city text not null,
  venue_name text,
  venue_address text,
  event_date date not null,
  start_time text,
  end_time text,
  duration_minutes integer not null default 120,
  age_guidance text,
  adults_required boolean not null default true,
  adult_admission_notes text,
  activities jsonb not null default '[]'::jsonb,
  faqs jsonb not null default '[]'::jsonb,
  terms text,
  cancellation_policy text,
  status text not null default 'draft'
    check (status in ('draft', 'published', 'cancelled', 'completed')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_events_date_status on public.events (event_date, status);
create index if not exists idx_events_status on public.events (status);

create table if not exists public.event_ticket_types (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null,
  description text,
  price_pence integer not null check (price_pence >= 0),
  capacity integer not null check (capacity >= 0),
  max_per_order integer not null default 10 check (max_per_order >= 1),
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_event_ticket_types_event
  on public.event_ticket_types (event_id);

create table if not exists public.event_orders (
  id uuid primary key default gen_random_uuid(),
  order_ref text not null unique,
  event_id uuid not null references public.events (id) on delete restrict,
  ticket_type_id uuid not null references public.event_ticket_types (id) on delete restrict,
  buyer_name text not null,
  email text not null,
  phone text not null,
  quantity integer not null check (quantity >= 1),
  unit_price_pence integer not null check (unit_price_pence >= 0),
  total_pence integer not null check (total_pence >= 0),
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'cancelled', 'refunded', 'expired')),
  stripe_session_id text unique,
  stripe_payment_intent_id text,
  stripe_fee_pence integer,
  refund_pence integer default 0,
  hold_expires_at timestamptz,
  confirmation_emails_sent_at timestamptz,
  idempotency_key text unique,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_event_orders_event_status
  on public.event_orders (event_id, status);
create index if not exists idx_event_orders_stripe
  on public.event_orders (stripe_session_id)
  where stripe_session_id is not null;

create table if not exists public.event_tickets (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.event_orders (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete restrict,
  ticket_type_id uuid not null references public.event_ticket_types (id) on delete restrict,
  ticket_ref text not null unique,
  attendee_name text,
  attendee_age text,
  status text not null default 'reserved'
    check (status in ('reserved', 'valid', 'used', 'cancelled', 'refunded')),
  checked_in_at timestamptz,
  checked_in_by text,
  created_at timestamptz not null default now()
);

create index if not exists idx_event_tickets_event_status
  on public.event_tickets (event_id, status);
create index if not exists idx_event_tickets_order
  on public.event_tickets (order_id);

create table if not exists public.event_expenses (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  label text not null,
  amount_pence integer not null check (amount_pence >= 0),
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_event_expenses_event on public.event_expenses (event_id);

alter table public.events enable row level security;
alter table public.event_ticket_types enable row level security;
alter table public.event_orders enable row level security;
alter table public.event_tickets enable row level security;
alter table public.event_expenses enable row level security;

-- No anon policies: all access via service role on the server (same pattern as bookings).

comment on table public.events is 'Public ticketed events; draft until published. Separate from private party bookings.';
comment on table public.event_orders is 'Event ticket purchases; pending holds inventory until paid or hold expires.';

-- Draft seed: Princess Christmas Party 2026 (unpublished — venue/time/ages TBC in admin).
insert into public.events (
  slug,
  title,
  summary,
  description,
  location_city,
  venue_name,
  venue_address,
  event_date,
  start_time,
  end_time,
  duration_minutes,
  age_guidance,
  adults_required,
  adult_admission_notes,
  activities,
  faqs,
  terms,
  cancellation_policy,
  status
) values (
  'princess-christmas-party-coventry-2026',
  'Princess Christmas Party',
  'A festive afternoon of princess magic in Coventry — meet & greet, games, crafts and more.',
  'Join us for a magical Princess Christmas Party in Coventry. Enjoy a meet & greet with four princesses, live sing-alongs, face painting, crafts, games, dancing and festive photo opportunities. Exact venue, start time and age guidance will be confirmed before tickets go on sale.',
  'Coventry',
  null,
  null,
  '2026-12-22',
  null,
  null,
  120,
  null,
  true,
  'Accompanying adults are required to stay for the duration of the event. Adult admission rules will be confirmed before tickets go on sale.',
  '[
    "Meet & greet with four princesses",
    "Live princess sing-alongs",
    "Face painting",
    "Mini Princess Makeover",
    "Christmas themed crafts & activities",
    "Festive party games",
    "Dancing with princesses",
    "Magical Christmas wish",
    "Photo opportunities",
    "Complimentary self-service tea and coffee for accompanying adults"
  ]'::jsonb,
  '[]'::jsonb,
  'Tickets are for this event only and are non-transferable without our written agreement. Full event terms will be confirmed before publication.',
  'If we cancel the event, ticket holders will receive a full refund of the ticket price paid. Customer-requested cancellations and refunds are subject to the published policy at purchase time.',
  'draft'
)
on conflict (slug) do nothing;

insert into public.event_ticket_types (
  event_id, name, description, price_pence, capacity, max_per_order, sort_order, active
)
select e.id,
  'Child ticket',
  'Admission for one child. Accompanying adults are required to stay — adult admission details TBC.',
  2000,
  40,
  6,
  0,
  true
from public.events e
where e.slug = 'princess-christmas-party-coventry-2026'
  and not exists (
    select 1 from public.event_ticket_types t where t.event_id = e.id
  );
