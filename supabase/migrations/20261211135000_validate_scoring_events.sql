begin;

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
  before update of status, home_team_id, away_team_id, expected_home_score, expected_away_score
  on public.matches
  for each row
  execute function public.validate_guided_match_score();

commit;
