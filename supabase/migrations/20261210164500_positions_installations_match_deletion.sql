begin;

create table if not exists public.player_positions (
  player_id uuid not null references public.players(id) on delete cascade,
  position text not null check (position in (
    'Gardien de but',
    'Défenseur central',
    'Latéral droit',
    'Latéral gauche',
    'Milieu défensif (6)',
    'Milieu droit',
    'Milieu gauche',
    'Ailier droit',
    'Ailier gauche',
    'Attaquant'
  )),
  primary key (player_id, position)
);

alter table public.player_positions enable row level security;

insert into public.player_positions(player_id, position)
select id, position
from public.players
where position is not null
  and position in (
    'Gardien de but','Défenseur central','Latéral droit','Latéral gauche',
    'Milieu défensif (6)','Milieu droit','Milieu gauche',
    'Ailier droit','Ailier gauche','Attaquant'
  )
on conflict do nothing;

drop policy if exists "Public can read player positions" on public.player_positions;
create policy "Public can read player positions" on public.player_positions
  for select using (true);

drop policy if exists "Admins manage player positions" on public.player_positions;
create policy "Admins manage player positions" on public.player_positions
  for all using (public.is_approved_admin())
  with check (public.is_approved_admin());

grant select on public.player_positions to anon, authenticated;
grant all on public.player_positions to authenticated;

create table if not exists public.app_installations (
  id uuid primary key default gen_random_uuid(),
  installation_id text not null unique,
  platform text not null check (platform in ('android','ios','desktop','other')),
  confirmed_at timestamptz not null default now()
);

alter table public.app_installations enable row level security;

drop policy if exists "Anyone can confirm an installation" on public.app_installations;
create policy "Anyone can confirm an installation" on public.app_installations
  for insert to anon, authenticated
  with check (installation_id <> '' and length(installation_id) <= 128);

drop policy if exists "Admins read installation analytics" on public.app_installations;
create policy "Admins read installation analytics" on public.app_installations
  for select using (public.is_approved_admin());

grant insert on public.app_installations to anon, authenticated;
grant select on public.app_installations to authenticated;

create or replace function public.delete_match(match_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_approved_admin() then
    raise exception 'Only approved administrators can delete matches';
  end if;
  delete from public.matches where id = match_id;
  if not found then
    raise exception 'Match not found';
  end if;
end;
$$;

grant execute on function public.delete_match(uuid) to authenticated;

commit;
