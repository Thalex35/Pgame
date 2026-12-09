-- Football Pisale Phase 1: match drafts, event participants, POTM and player uniqueness.
-- Run once in Supabase SQL Editor after schema.sql. This migration preserves existing records.
begin;

do $$
begin
  if exists (
    select 1
    from public.players
    where length(btrim(name)) = 0
  ) then
    raise exception 'Phase 1 migration stopped: a player has an empty name.';
  end if;

  if exists (
    select 1
    from public.players
    group by team_id, lower(btrim(name))
    having count(*) > 1
  ) then
    raise exception 'Phase 1 migration stopped: duplicate player names exist within a team.';
  end if;

  if exists (
    select 1
    from public.players
    where number is not null
    group by team_id, number
    having count(*) > 1
  ) then
    raise exception 'Phase 1 migration stopped: duplicate shirt numbers exist within a team.';
  end if;

  if exists (
    select 1
    from public.match_events e
    join public.matches m on m.id = e.match_id
    join public.players p on p.id = e.player_id
    where p.team_id not in (m.home_team_id, m.away_team_id)
  ) then
    raise exception 'Phase 1 migration stopped: a match event belongs to a player outside the match teams.';
  end if;

  if exists (
    select 1
    from public.matches m
    join public.players p on p.id = m.mvp_player_id
    where m.mvp_player_id is not null
      and (
        p.team_id not in (m.home_team_id, m.away_team_id)
        or not exists (
          select 1
          from public.match_events e
          where e.match_id = m.id and e.player_id = p.id
        )
      )
  ) then
    raise exception 'Phase 1 migration stopped: a selected POTM is not a participant in its match.';
  end if;
end;
$$;

create unique index if not exists players_team_name_normalized_uidx
  on public.players (team_id, lower(btrim(name)));

create unique index if not exists players_team_number_uidx
  on public.players (team_id, number)
  where number is not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.players'::regclass
      and conname = 'players_name_nonempty_check'
  ) then
    alter table public.players
      add constraint players_name_nonempty_check
      check (length(btrim(name)) > 0) not valid;
  end if;
end;
$$;

alter table public.players validate constraint players_name_nonempty_check;

create or replace function public.validate_match_event_participant()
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

create trigger validate_match_event_participant
  before insert or update of match_id, player_id
  on public.match_events
  for each row
  execute function public.validate_match_event_participant();

create or replace function public.validate_match_integrity()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  mvp_team uuid;
begin
  if new.home_team_id = new.away_team_id then
    raise exception 'A match must have two different teams.';
  end if;

  if exists (
    select 1
    from public.match_events e
    join public.players p on p.id = e.player_id
    where e.match_id = new.id
      and p.team_id not in (new.home_team_id, new.away_team_id)
  ) then
    raise exception 'Match contains a player who is not a match participant.';
  end if;

  if new.mvp_player_id is not null then
    select p.team_id
      into mvp_team
      from public.players p
      where p.id = new.mvp_player_id;

    if not found or mvp_team not in (new.home_team_id, new.away_team_id)
      or not exists (
        select 1
        from public.match_events e
        where e.match_id = new.id and e.player_id = new.mvp_player_id
      ) then
      raise exception 'Selected POTM is not a POTM participant.';
    end if;
  end if;

  if new.status = 'published' then
    if tg_op = 'INSERT' then
      raise exception 'Create the match as a draft before publishing.';
    elsif old.status = 'draft' and (
      new.played_at is null
      or new.home_team_id is null
      or new.away_team_id is null
      or new.home_team_id = new.away_team_id
    ) then
      raise exception 'Invalid published match: date and two different teams are required.';
    end if;
  end if;

  return new;
end;
$$;

create trigger validate_match_integrity
  before insert or update of played_at, home_team_id, away_team_id, mvp_player_id, status
  on public.matches
  for each row
  execute function public.validate_match_integrity();

create or replace function public.prevent_player_team_history_corruption()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.team_id is distinct from old.team_id and (
    exists (
      select 1
      from public.match_events e
      where e.player_id = old.id
    )
    or exists (
      select 1
      from public.matches m
      where m.mvp_player_id = old.id
    )
  ) then
    raise exception 'A player with match history cannot be moved to another team.';
  end if;

  return new;
end;
$$;

create trigger prevent_player_team_history_corruption
  before update of team_id
  on public.players
  for each row
  execute function public.prevent_player_team_history_corruption();

create or replace function public.clear_mvp_when_participation_is_removed()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'INSERT' then
    return new;
  end if;

  if not exists (
    select 1
    from public.match_events e
    where e.match_id = old.match_id
      and e.player_id = old.player_id
  ) then
    update public.matches
      set mvp_player_id = null
      where id = old.match_id
        and mvp_player_id = old.player_id;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger clear_mvp_when_participation_is_removed
  after insert or update or delete
  on public.match_events
  for each row
  execute function public.clear_mvp_when_participation_is_removed();

commit;
