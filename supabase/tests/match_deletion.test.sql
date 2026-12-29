begin;

select plan(23);

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) values (
  '10000000-0000-0000-0000-000000000001',
  'authenticated',
  'authenticated',
  'match-deletion-test@example.invalid',
  '',
  now(),
  now(),
  now(),
  '{}'::jsonb,
  '{}'::jsonb
);

insert into public.admin_users(user_id, role, approved)
values ('10000000-0000-0000-0000-000000000001', 'admin', true);

insert into public.teams(id, name, short_name) values
  ('20000000-0000-0000-0000-000000000001', 'Deletion Test Home', 'DTH'),
  ('20000000-0000-0000-0000-000000000002', 'Deletion Test Away', 'DTA');

insert into public.players(id, team_id, name) values
  ('21000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Deletion Scorer A'),
  ('21000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 'Deletion Scorer B'),
  ('21000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000002', 'Deletion Scorer C'),
  ('21000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000002', 'Deletion Scorer D');

insert into public.matches(id, played_at, home_team_id, away_team_id, status) values
  ('30000000-0000-0000-0000-000000000001', '2026-10-10', '20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'draft'),
  ('30000000-0000-0000-0000-000000000002', '2026-11-15', '20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'draft'),
  ('30000000-0000-0000-0000-000000000003', '2026-11-22', '20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'draft');

insert into public.match_participants(match_id, player_id) values
  ('30000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000001'),
  ('30000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000002'),
  ('30000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000001'),
  ('30000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000002'),
  ('30000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000003'),
  ('30000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000004'),
  ('30000000-0000-0000-0000-000000000003', '21000000-0000-0000-0000-000000000001'),
  ('30000000-0000-0000-0000-000000000003', '21000000-0000-0000-0000-000000000002');

insert into public.match_events(id, match_id, player_id, event_type, goal_type, related_goal_id) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000001', 'goal', 'open_play', null),
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000002', 'assist', null, '40000000-0000-0000-0000-000000000001'),
  ('40000000-0000-0000-0000-000000000010', '30000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000001', 'goal', 'open_play', null),
  ('40000000-0000-0000-0000-000000000011', '30000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000001', 'goal', 'open_play', null),
  ('40000000-0000-0000-0000-000000000012', '30000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000002', 'goal', 'open_play', null),
  ('40000000-0000-0000-0000-000000000013', '30000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000003', 'goal', 'open_play', null),
  ('40000000-0000-0000-0000-000000000020', '30000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000002', 'assist', null, '40000000-0000-0000-0000-000000000010'),
  ('40000000-0000-0000-0000-000000000021', '30000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000001', 'assist', null, '40000000-0000-0000-0000-000000000012'),
  ('40000000-0000-0000-0000-000000000022', '30000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000004', 'assist', null, '40000000-0000-0000-0000-000000000013'),
  ('40000000-0000-0000-0000-000000000030', '30000000-0000-0000-0000-000000000003', '21000000-0000-0000-0000-000000000001', 'goal', 'open_play', null),
  ('40000000-0000-0000-0000-000000000031', '30000000-0000-0000-0000-000000000003', '21000000-0000-0000-0000-000000000002', 'assist', null, '40000000-0000-0000-0000-000000000030');

insert into public.match_views(match_id, visitor_id)
values ('30000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001');

update public.matches
set status = 'published', expected_home_score = 1, expected_away_score = 0,
    mvp_player_id = '21000000-0000-0000-0000-000000000001'
where id = '30000000-0000-0000-0000-000000000001';

update public.matches
set status = 'published', expected_home_score = 3, expected_away_score = 1,
    mvp_player_id = '21000000-0000-0000-0000-000000000001'
where id = '30000000-0000-0000-0000-000000000002';

update public.matches
set status = 'published', expected_home_score = 1, expected_away_score = 0,
    mvp_player_id = '21000000-0000-0000-0000-000000000002'
where id = '30000000-0000-0000-0000-000000000003';

insert into public.monthly_award_selections(
  month_start, best_player_ids, top_scorer_ids, top_assister_ids
) values
  ('2026-11-01', array['21000000-0000-0000-0000-000000000001'::uuid], array['21000000-0000-0000-0000-000000000001'::uuid], array['21000000-0000-0000-0000-000000000002'::uuid]),
  ('2026-10-01', array['21000000-0000-0000-0000-000000000001'::uuid], array['21000000-0000-0000-0000-000000000001'::uuid], array['21000000-0000-0000-0000-000000000002'::uuid]);

insert into public.monthly_summary_publications(month_start)
values ('2026-11-01'), ('2026-10-01');

select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);

select lives_ok(
  $$select public.delete_match('30000000-0000-0000-0000-000000000002')$$,
  'approved admin atomically deletes a published match'
);

select is((select count(*) from public.matches where id = '30000000-0000-0000-0000-000000000002'), 0::bigint, 'deleted match is absent');
select is((select count(*) from public.match_events where match_id = '30000000-0000-0000-0000-000000000002'), 0::bigint, 'all goals and assists for the match cascade');
select is((select count(*) from public.match_participants where match_id = '30000000-0000-0000-0000-000000000002'), 0::bigint, 'match participation cascades');
select is((select count(*) from public.match_views where match_id = '30000000-0000-0000-0000-000000000002'), 0::bigint, 'match view records cascade');
select is((select count(*) from public.match_events where player_id = '21000000-0000-0000-0000-000000000001' and event_type = 'goal'), 2::bigint, 'player goal totals preserve only the two remaining matches');
select is((select count(*) from public.match_events where player_id = '21000000-0000-0000-0000-000000000002' and event_type = 'assist'), 2::bigint, 'assists from other matches are preserved');
select is((select count(distinct match_id) from public.match_participants where player_id = '21000000-0000-0000-0000-000000000001'), 2::bigint, 'appearances from other matches are preserved');
select is((select count(*) from public.matches where mvp_player_id = '21000000-0000-0000-0000-000000000001'), 1::bigint, 'player-of-the-match award from the unrelated match remains');
select is(
  (with match_scores as (
    select m.home_team_id, m.away_team_id,
      count(*) filter (where p.team_id = m.home_team_id)::integer as home_goals,
      count(*) filter (where p.team_id = m.away_team_id)::integer as away_goals
    from public.matches m
    left join public.match_events e on e.match_id = m.id and e.event_type = 'goal'
    left join public.players p on p.id = e.player_id
    where m.status = 'published'
    group by m.id
  )
  select jsonb_build_object(
    'played', count(*),
    'wins', count(*) filter (where home_goals > away_goals),
    'goals_for', coalesce(sum(home_goals), 0)
  )
  from match_scores where home_team_id = '20000000-0000-0000-0000-000000000001'),
  '{"played":2,"wins":2,"goals_for":2}'::jsonb,
  'team standings are recalculated from the remaining matches'
);
select is((select count(*) from public.match_events e join public.matches m on m.id=e.match_id where m.status='published' and m.played_at >= '2026-11-01' and m.played_at < '2026-12-01' and e.event_type='goal'), 1::bigint, 'monthly goals exclude the deleted match');
select is((select count(*) from public.match_events e join public.matches m on m.id=e.match_id where m.status='published' and m.played_at >= '2026-11-01' and m.played_at < '2026-12-01' and e.event_type='assist'), 1::bigint, 'monthly assists exclude the deleted match');
select is((select count(*) from public.monthly_award_selections where month_start='2026-11-01'), 0::bigint, 'confirmed awards for the affected month are invalidated');
select is((select count(*) from public.monthly_summary_publications where month_start='2026-11-01'), 0::bigint, 'publication for the affected month is invalidated');
select is((select count(*) from public.monthly_award_selections where month_start='2026-10-01'), 1::bigint, 'unrelated monthly awards are preserved');
select is((select count(*) from public.monthly_summary_publications where month_start='2026-10-01'), 1::bigint, 'unrelated monthly publication is preserved');
select is((select count(*) from public.matches where id='30000000-0000-0000-0000-000000000003'), 1::bigint, 'other match involving the same players is preserved');
select is((select count(*) from public.match_events e left join public.matches m on m.id=e.match_id where m.id is null), 0::bigint, 'no orphan match events remain');
select is((select count(*) from public.match_participants p left join public.matches m on m.id=p.match_id where m.id is null), 0::bigint, 'no orphan match participation remains');
select is((select count(*) from public.match_views v left join public.matches m on m.id=v.match_id where m.id is null), 0::bigint, 'no orphan match views remain');
select throws_ok(
  $$select public.delete_match('30000000-0000-0000-0000-000000000002')$$,
  'P0001',
  'Match not found',
  'a second deletion fails without changing unrelated data'
);
select is((select count(*) from public.match_events where player_id='21000000-0000-0000-0000-000000000001' and event_type='goal'), 2::bigint, 'repeated deletion leaves player statistics unchanged');
select is((select count(*) from public.matches where status='published' and id in ('30000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000003')), 2::bigint, 'repeated deletion preserves both unrelated matches');

select * from finish();
rollback;
