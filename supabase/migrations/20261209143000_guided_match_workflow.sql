-- Guided match workflow: persist the intended score and detailed goal/assist data.
-- Run once after 20261209120000_phase1_integrity.sql.
begin;

alter table public.matches
  add column if not exists expected_home_score integer,
  add column if not exists expected_away_score integer;

alter table public.match_events
  add column if not exists goal_type text,
  add column if not exists related_goal_id uuid
    references public.match_events(id) on delete cascade;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.matches'::regclass
      and conname = 'matches_expected_score_pair_check'
  ) then
    alter table public.matches
      add constraint matches_expected_score_pair_check
      check (
        (expected_home_score is null and expected_away_score is null)
        or (
          expected_home_score is not null
          and expected_away_score is not null
          and expected_home_score between 0 and 99
          and expected_away_score between 0 and 99
        )
      ) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.match_events'::regclass
      and conname = 'match_events_goal_details_check'
  ) then
    alter table public.match_events
      add constraint match_events_goal_details_check
      check (
        (event_type = 'goal' and related_goal_id is null
          and (goal_type is null or goal_type in ('open_play','penalty','free_kick','corner')))
        or (event_type = 'assist' and goal_type is null)
      ) not valid;
  end if;
end;
$$;

alter table public.matches validate constraint matches_expected_score_pair_check;
alter table public.match_events validate constraint match_events_goal_details_check;

create unique index if not exists match_events_one_assist_per_goal_uidx
  on public.match_events (related_goal_id)
  where event_type = 'assist' and related_goal_id is not null;

create or replace function public.validate_guided_match_event()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  goal_match uuid;
  goal_player uuid;
  goal_team uuid;
  assist_team uuid;
begin
  if new.event_type = 'goal' then
    if new.related_goal_id is not null then
      raise exception 'A goal cannot reference another goal.';
    end if;
    if new.goal_type is not null and new.goal_type not in ('open_play','penalty','free_kick','corner') then
      raise exception 'Unsupported goal type.';
    end if;
    return new;
  end if;

  if new.goal_type is not null then
    raise exception 'Only goal events can have a goal type.';
  end if;

  if new.related_goal_id is null then
    return new;
  end if;

  select event.match_id, event.player_id, scorer.team_id
    into goal_match, goal_player, goal_team
    from public.match_events event
    join public.players scorer on scorer.id = event.player_id
    where event.id = new.related_goal_id
      and event.event_type = 'goal';

  if not found or goal_match <> new.match_id then
    raise exception 'Assist must reference a goal from the same match.';
  end if;
  if goal_player = new.player_id then
    raise exception 'A goal scorer cannot assist their own goal.';
  end if;

  select team_id into assist_team
    from public.players
    where id = new.player_id;
  if assist_team is distinct from goal_team then
    raise exception 'Assist provider must belong to the scoring team.';
  end if;

  return new;
end;
$$;

drop trigger if exists validate_guided_match_event on public.match_events;
create trigger validate_guided_match_event
  before insert or update of match_id, player_id, event_type, goal_type, related_goal_id
  on public.match_events
  for each row
  execute function public.validate_guided_match_event();

create or replace function public.validate_guided_match_score()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  actual_home integer;
  actual_away integer;
begin
  if new.status <> 'published' or new.expected_home_score is null then
    return new;
  end if;

  select
    count(*) filter (where player.team_id = new.home_team_id)::integer,
    count(*) filter (where player.team_id = new.away_team_id)::integer
    into actual_home, actual_away
    from public.match_events event
    join public.players player on player.id = event.player_id
    where event.match_id = new.id
      and event.event_type = 'goal';

  if actual_home <> new.expected_home_score or actual_away <> new.expected_away_score then
    raise exception 'Recorded goal events do not match the final score.';
  end if;

  return new;
end;
$$;

drop trigger if exists validate_guided_match_score on public.matches;
create trigger validate_guided_match_score
  before update of status, expected_home_score, expected_away_score
  on public.matches
  for each row
  execute function public.validate_guided_match_score();

commit;
