-- Babies come free flag (public messaging). Does not alter bookings tables.

alter table public.events
  add column if not exists babies_come_free boolean not null default false;

comment on column public.events.babies_come_free is
  'When true, public event pages show that babies come free.';
