-- A PRIVATE bucket for VP photos, client logos and time-off attachments.
-- It has no policies on purpose: the browser can never touch it. Only the server (with the secret key) can,
-- and only through the portal's own routes, which check who is asking first.
insert into storage.buckets (id, name, public)
values ('hirevp-files', 'hirevp-files', false)
on conflict (id) do nothing;
