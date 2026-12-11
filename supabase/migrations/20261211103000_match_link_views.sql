begin;

create table if not exists public.match_views (
  match_id uuid not null references public.matches(id) on delete cascade,
  visitor_id uuid not null,
  first_viewed_at timestamptz not null default now(),
  primary key (match_id, visitor_id)
);

alter table public.match_views enable row level security;

create or replace function public.record_match_view(target_match_id uuid, visitor_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if target_match_id is null or visitor_id is null then
    return;
  end if;
  if not exists (
    select 1
    from public.matches
    where id=target_match_id and status='published'
  ) then
    return;
  end if;
  insert into public.match_views(match_id, visitor_id)
  values(target_match_id, visitor_id)
  on conflict do nothing;
end;
$$;

create or replace function public.get_match_view_count(target_match_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
  from public.match_views
  where match_id=target_match_id
    and public.is_approved_admin();
$$;

grant execute on function public.record_match_view(uuid,uuid) to anon, authenticated;
grant execute on function public.get_match_view_count(uuid) to authenticated;

commit;
