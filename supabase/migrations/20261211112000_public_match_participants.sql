begin;

drop policy if exists "Public can read published match participants" on public.match_participants;
create policy "Public can read published match participants"
  on public.match_participants for select
  using (
    exists (
      select 1
      from public.matches m
      where m.id = match_id
        and m.status = 'published'
    )
  );

grant select on public.match_participants to anon, authenticated;

commit;
