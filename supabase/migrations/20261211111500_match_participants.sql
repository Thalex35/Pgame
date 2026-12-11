begin;

create table if not exists public.match_participants (
  match_id uuid not null references public.matches(id) on delete cascade,
  player_id uuid not null references public.players(id),
  created_at timestamptz not null default now(),
  primary key (match_id, player_id)
);

create index if not exists match_participants_player_idx
  on public.match_participants(player_id);

alter table public.match_participants enable row level security;

drop policy if exists "Admins manage match participants" on public.match_participants;
create policy "Admins manage match participants"
  on public.match_participants for all
  using (public.is_approved_admin())
  with check (public.is_approved_admin());

create or replace function public.validate_match_participant()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  home_team uuid;
  away_team uuid;
  player_team uuid;
begin
  select m.home_team_id, m.away_team_id
    into home_team, away_team
    from public.matches m
    where m.id = new.match_id;

  if not found then
    raise exception 'Match does not exist.';
  end if;

  select p.team_id
    into player_team
    from public.players p
    where p.id = new.player_id;

  if not found then
    raise exception 'Player does not exist.';
  end if;

  if player_team not in (home_team, away_team) then
    raise exception 'Player is not a match participant.';
  end if;

  return new;
end;
$$;

drop trigger if exists validate_match_participant on public.match_participants;
create trigger validate_match_participant
  before insert or update of match_id, player_id
  on public.match_participants
  for each row
  execute function public.validate_match_participant();

grant select, insert, update, delete on public.match_participants to authenticated;

commit;
