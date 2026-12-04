-- Optional: update Christmas party cancellation copy in Supabase
update public.events
set
  cancellation_policy = 'Tickets are not refundable. If we cancel the event, ticket holders will receive a full refund of the ticket price paid.',
  updated_at = now()
where slug = 'princess-christmas-party-coventry-2026';
