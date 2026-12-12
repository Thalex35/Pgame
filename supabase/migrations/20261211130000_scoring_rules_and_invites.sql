begin;

create table if not exists public.scoring_settings (
  id boolean primary key default true check (id),
  goal_points numeric(8,2) not null default 2 check (goal_points between -10000 and 10000),
  assist_points numeric(8,2) not null default 1.5 check (assist_points between -10000 and 10000),
  mvp_points numeric(8,2) not null default 5 check (mvp_points between -10000 and 10000),
  penalty_points numeric(8,2) not null default 2 check (penalty_points between -10000 and 10000),
  free_kick_points numeric(8,2) not null default 2 check (free_kick_points between -10000 and 10000),
  corner_points numeric(8,2) not null default 1 check (corner_points between -10000 and 10000),
  yellow_card_points numeric(8,2) not null default -1 check (yellow_card_points between -10000 and 10000),
  red_card_points numeric(8,2) not null default -2 check (red_card_points between -10000 and 10000),
  clean_sheet_points numeric(8,2) not null default 1.5 check (clean_sheet_points between -10000 and 10000),
  max_points numeric(8,2) not null default 10 check (max_points between 0 and 10000),
  updated_at timestamptz not null default now()
);

insert into public.scoring_settings (id)
values (true)
on conflict (id) do nothing;

alter table public.scoring_settings enable row level security;

drop policy if exists "Public can read scoring settings" on public.scoring_settings;
create policy "Public can read scoring settings"
  on public.scoring_settings for select to anon, authenticated
  using (true);

drop policy if exists "Owner updates scoring settings" on public.scoring_settings;
create policy "Owner updates scoring settings"
  on public.scoring_settings for update to authenticated
  using (public.is_owner())
  with check (public.is_owner());

grant select on public.scoring_settings to anon, authenticated;
grant update on public.scoring_settings to authenticated;

create or replace function public.touch_scoring_settings_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists touch_scoring_settings_updated_at on public.scoring_settings;
create trigger touch_scoring_settings_updated_at
  before update on public.scoring_settings
  for each row
  execute function public.touch_scoring_settings_updated_at();

alter table public.match_events
  drop constraint if exists match_events_event_type_check,
  drop constraint if exists match_events_goal_details_check;

alter table public.match_events
  add constraint match_events_event_type_check
  check (event_type in ('goal','assist','yellow_card','red_card','clean_sheet')),
  add constraint match_events_goal_details_check
  check (
    (event_type = 'goal' and related_goal_id is null
      and (goal_type is null or goal_type in ('open_play','penalty','free_kick','corner')))
    or (event_type = 'assist' and goal_type is null)
    or (event_type in ('yellow_card','red_card','clean_sheet')
      and goal_type is null and related_goal_id is null)
  );

alter table public.match_events
  validate constraint match_events_event_type_check,
  validate constraint match_events_goal_details_check;

create unique index if not exists match_events_one_clean_sheet_per_player_uidx
  on public.match_events (match_id, player_id)
  where event_type = 'clean_sheet';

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
    if new.goal_type is not null and new.goal_type not in ('open_play','penalty','free_kick','corner') then
      raise exception 'Unsupported goal type.';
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
        and event.event_type = 'clean_sheet'
        and (
          new.expected_home_score is null
          or new.expected_away_score is null
          or (player.team_id = new.home_team_id and new.expected_away_score <> 0)
          or (player.team_id = new.away_team_id and new.expected_home_score <> 0)
        )
  ) then
    raise exception 'A clean sheet must belong to a team that conceded no goals.';
  end if;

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

commit;
