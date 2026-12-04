-- Optional listing-card image (separate from detail banner).
alter table public.events
  add column if not exists card_image_url text;

comment on column public.events.card_image_url is
  'Image for /events listing cards. Falls back to banner_image_url when null.';

update public.events
set
  card_image_url = '/events/princess-christmas-party-2026-square.jpg',
  banner_image_url = '/events/princess-christmas-party-2026-hq.jpg',
  updated_at = now()
where slug = 'princess-christmas-party-coventry-2026';
