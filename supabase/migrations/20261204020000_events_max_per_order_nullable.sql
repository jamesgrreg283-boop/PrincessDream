-- Allow unlimited max-per-order (NULL = no max).
-- Also repair adult ticket types demoted to kind=child by admin edits.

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
  add constraint events_adult_max_per_order_check
  check (adult_max_per_order is null or adult_max_per_order >= 1);

-- Re-kind orphan "Adult ticket" rows that lost kind=adult when edited
-- via the child ticket-type form (no other adult-kind row exists yet).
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
