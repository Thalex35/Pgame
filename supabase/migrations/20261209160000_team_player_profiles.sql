-- Optional team logos and player profile details/media.
-- Run once after 20261209143000_guided_match_workflow.sql.
begin;

alter table public.teams
  add column if not exists logo_url text;

alter table public.players
  add column if not exists photo_url text,
  add column if not exists position text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'football-media',
  'football-media',
  true,
  5242880,
  array['image/jpeg','image/png','image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Approved admins upload football media" on storage.objects;
create policy "Approved admins upload football media"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'football-media' and public.is_approved_admin());

drop policy if exists "Approved admins update football media" on storage.objects;
create policy "Approved admins update football media"
  on storage.objects for update to authenticated
  using (bucket_id = 'football-media' and public.is_approved_admin())
  with check (bucket_id = 'football-media' and public.is_approved_admin());

drop policy if exists "Approved admins delete football media" on storage.objects;
create policy "Approved admins delete football media"
  on storage.objects for delete to authenticated
  using (bucket_id = 'football-media' and public.is_approved_admin());

commit;
