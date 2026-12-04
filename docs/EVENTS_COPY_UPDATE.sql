-- ============================================================
-- PrincessDream — Events copy + max-per-order fixes
-- Paste into Supabase → SQL Editor → Run
-- Safe to re-run.
-- ============================================================

-- Optional listing-card image (separate from detail banner)
alter table public.events
  add column if not exists card_image_url text;

-- Refunds copy + distinct card vs banner images
update public.events
set
  cancellation_policy = 'Tickets are not refundable. If we cancel the event, ticket holders will receive a full refund of the ticket price paid.',
  banner_image_url = '/events/princess-christmas-party-2026-hq.jpg',
  card_image_url = '/events/princess-christmas-party-2026-square.jpg',
  updated_at = now()
where slug = 'princess-christmas-party-coventry-2026';

-- Allow unlimited max-per-order (NULL = no max)
alter table public.event_ticket_types
  alter column max_per_order drop not null;

do $$
declare
  r record;
begin
  for r in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'event_ticket_types'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%max_per_order%'
  loop
    execute format(
      'alter table public.event_ticket_types drop constraint %I',
      r.conname
    );
  end loop;
end $$;

alter table public.event_ticket_types
  drop constraint if exists event_ticket_types_max_per_order_check;

alter table public.event_ticket_types
  add constraint event_ticket_types_max_per_order_check
  check (max_per_order is null or max_per_order >= 1);

alter table public.events
  alter column adult_max_per_order drop not null;

do $$
declare
  r record;
begin
  for r in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'events'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%adult_max_per_order%'
  loop
    execute format('alter table public.events drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.events
  drop constraint if exists events_adult_max_per_order_check;

alter table public.events
  add constraint events_adult_max_per_order_check
  check (adult_max_per_order is null or adult_max_per_order >= 1);

-- Repair adult ticket types demoted to kind=child by editing them
-- in the child ticket-type form (caused wrong public booker rules).
update public.event_ticket_types t
set kind = 'adult'
where coalesce(t.kind, 'child') = 'child'
  and lower(t.name) like 'adult%'
  and not exists (
    select 1
    from public.event_ticket_types t2
    where t2.event_id = t.event_id
      and t2.kind = 'adult'
      and t2.id <> t.id
  );

comment on column public.event_ticket_types.max_per_order is
  'Max tickets of this type per order. NULL = no maximum (capacity still applies).';

comment on column public.events.adult_max_per_order is
  'Max adult tickets per order. NULL = no maximum (adult capacity still applies).';
