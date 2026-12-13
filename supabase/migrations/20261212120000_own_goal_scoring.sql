begin;

alter table public.scoring_settings
  add column if not exists own_goal_points numeric(8,2) not null default -2
  check (own_goal_points between -10000 and 10000);

alter table public.match_events
  drop constraint if exists match_events_goal_details_check;

alter table public.match_events
  add constraint match_events_goal_details_check
  check (
    (event_type = 'goal' and related_goal_id is null
      and (goal_type is null or goal_type in ('open_play','penalty','free_kick','corner','own_goal')))
    or (event_type = 'assist' and goal_type is null)
    or (event_type in ('yellow_card','red_card','clean_sheet')
      and goal_type is null and related_goal_id is null)
  ) not valid;

alter table public.match_events
  validate constraint match_events_goal_details_check;

create or replace function public.validate_guided_match_event()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  goal_match uuid;
  goal_player uuid;
  goal_team uuid;
  goal_type text;
  goal_home_team uuid;
  goal_away_team uuid;
  assist_team uuid;
  home_team uuid;
  away_team uuid;
  home_score integer;
  away_score integer;
  event_player_team uuid;
begin
  if new.event_type = 'goal' then
    if new.related_goal_id is not null then
      raise exception 'A goal cannot reference another goal.';
    end if;
    if new.goal_type is not null and new.goal_type not in ('open_play','penalty','free_kick','corner','own_goal') then
      raise exception 'Unsupported goal type.';
    end if;

    select m.home_team_id, m.away_team_id, player.team_id
      into home_team, away_team, event_player_team
      from public.matches m
      join public.players player on player.id = new.player_id
      where m.id = new.match_id;

    if not found or event_player_team not in (home_team, away_team) then
      raise exception 'Goal scorer must belong to one of the match teams.';
    end if;
    return new;
  end if;

  if new.goal_type is not null then
    raise exception 'Only goal events can have a goal type.';
  end if;

  if new.event_type in ('yellow_card','red_card','clean_sheet') then
    if new.related_goal_id is not null then
      raise exception 'A card or clean-sheet event cannot reference a goal.';
    end if;

    select m.home_team_id, m.away_team_id,
      m.expected_home_score, m.expected_away_score, player.team_id
      into home_team, away_team, home_score, away_score, event_player_team
      from public.matches m
      join public.players player on player.id = new.player_id
      where m.id = new.match_id;

    if not found or event_player_team not in (home_team, away_team) then
      raise exception 'Event player must belong to one of the match teams.';
    end if;

    if new.event_type = 'clean_sheet' then
      if home_score is null or away_score is null then
        raise exception 'Save the final score before recording a clean sheet.';
      end if;
      if (event_player_team = home_team and away_score <> 0)
        or (event_player_team = away_team and home_score <> 0) then
        raise exception 'A clean sheet can only be awarded to a team that conceded no goals.';
      end if;
    end if;
    return new;
  end if;

  if new.related_goal_id is null then
    return new;
  end if;

  select event.match_id, event.player_id, event.goal_type,
      case when event.goal_type = 'own_goal'
        then case when scorer.team_id = m.home_team_id then m.away_team_id else m.home_team_id end
        else scorer.team_id
      end,
      m.home_team_id, m.away_team_id
    into goal_match, goal_player, goal_type, goal_team, goal_home_team, goal_away_team
    from public.match_events event
    join public.players scorer on scorer.id = event.player_id
    join public.matches m on m.id = event.match_id
    where event.id = new.related_goal_id
      and event.event_type = 'goal';

  if not found or goal_match <> new.match_id then
    raise exception 'Assist must reference a goal from the same match.';
  end if;
  if goal_type = 'own_goal' then
    raise exception 'An own goal cannot have an assist.';
  end if;
  if goal_player = new.player_id then
    raise exception 'A goal scorer cannot assist their own goal.';
  end if;

  select team_id into assist_team
    from public.players
    where id = new.player_id;
  if assist_team not in (goal_home_team, goal_away_team)
    or assist_team is distinct from goal_team then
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
  if exists (
    select 1
      from public.match_events event
      join public.players player on player.id = event.player_id
      where event.match_id = new.id
        and event.event_type in ('yellow_card','red_card','clean_sheet')
        and (
          player.team_id not in (new.home_team_id, new.away_team_id)
          or (
            event.event_type = 'clean_sheet'
            and (
              new.expected_home_score is null
              or new.expected_away_score is null
              or (player.team_id = new.home_team_id and new.expected_away_score <> 0)
              or (player.team_id = new.away_team_id and new.expected_home_score <> 0)
            )
          )
        )
  ) then
    raise exception 'Scoring events must belong to a match team, and clean sheets require a shutout.';
  end if;

  if new.status <> 'published' or new.expected_home_score is null then
    return new;
  end if;

  select
    count(*) filter (where case when event.goal_type = 'own_goal'
      then player.team_id = new.away_team_id
      else player.team_id = new.home_team_id
    end)::integer,
    count(*) filter (where case when event.goal_type = 'own_goal'
      then player.team_id = new.home_team_id
      else player.team_id = new.away_team_id
    end)::integer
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
  before update of status, home_team_id, away_team_id, expected_home_score, expected_away_score
  on public.matches
  for each row
  execute function public.validate_guided_match_score();

commit;
