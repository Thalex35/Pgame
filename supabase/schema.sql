-- Football Pisale — Supabase schema
-- Run once in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  short_name text,
  created_at timestamptz not null default now()
);

insert into public.teams(name, short_name)
values ('CLEETEAM','CLEE'), ('CHATEAM','CHA')
on conflict (name) do nothing;

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','admin')),
  approved boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.access_requests (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now()
);

create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id),
  name text not null,
  number integer check (number is null or number between 0 and 99),
  active boolean not null default true,
  is_starter boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  played_at date not null,
  home_team_id uuid not null references public.teams(id),
  away_team_id uuid not null references public.teams(id),
  venue text,
  summary text,
  status text not null default 'draft' check (status in ('draft','published')),
  mvp_player_id uuid references public.players(id) on delete set null,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  constraint different_teams check (home_team_id <> away_team_id)
);

create table if not exists public.scoring_settings (
  id boolean primary key default true check (id),
  presence_points numeric(8,2) not null default 6 check (presence_points between -10000 and 10000),
  goal_points numeric(8,2) not null default 2 check (goal_points between -10000 and 10000),
  assist_points numeric(8,2) not null default 1.5 check (assist_points between -10000 and 10000),
  mvp_points numeric(8,2) not null default 5 check (mvp_points between -10000 and 10000),
  penalty_points numeric(8,2) not null default 2 check (penalty_points between -10000 and 10000),
  free_kick_points numeric(8,2) not null default 2 check (free_kick_points between -10000 and 10000),
  corner_points numeric(8,2) not null default 1 check (corner_points between -10000 and 10000),
  own_goal_points numeric(8,2) not null default -2 check (own_goal_points between -10000 and 10000),
  yellow_card_points numeric(8,2) not null default -1 check (yellow_card_points between -10000 and 10000),
  red_card_points numeric(8,2) not null default -2 check (red_card_points between -10000 and 10000),
  clean_sheet_points numeric(8,2) not null default 1.5 check (clean_sheet_points between -10000 and 10000),
  max_points numeric(8,2) not null default 10 check (max_points between 0 and 10000),
  updated_at timestamptz not null default now()
);

insert into public.scoring_settings (id)
values (true)
on conflict (id) do nothing;

create table if not exists public.match_events (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  player_id uuid not null references public.players(id),
  event_type text not null check (event_type in ('goal','assist','yellow_card','red_card','clean_sheet')),
  created_at timestamptz not null default now()
);

create table if not exists public.match_participants (
  match_id uuid not null references public.matches(id) on delete cascade,
  player_id uuid not null references public.players(id),
  created_at timestamptz not null default now(),
  primary key (match_id, player_id)
);

create index if not exists players_team_idx on public.players(team_id);
create index if not exists matches_played_at_idx on public.matches(played_at desc);
create index if not exists match_events_match_idx on public.match_events(match_id);
create index if not exists match_events_player_idx on public.match_events(player_id);
create unique index if not exists match_events_one_clean_sheet_per_player_uidx
  on public.match_events(match_id, player_id)
  where event_type = 'clean_sheet';
create index if not exists match_participants_player_idx on public.match_participants(player_id);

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

create or replace function public.is_approved_admin()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.admin_users
    where user_id = auth.uid() and approved = true
  );
$$;

create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.admin_users
    where user_id = auth.uid() and approved = true and role = 'owner'
  );
$$;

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

create or replace function public.approve_admin_request(request_id uuid, requested_email text)
returns void language plpgsql security definer set search_path = public, auth
as $$
begin
  if not public.is_owner() then
    raise exception 'Only the owner can approve administrators';
  end if;
  update public.access_requests
    set status = 'approved'
    where id = request_id and lower(email) = lower(requested_email);
  if not found then raise exception 'Access request not found'; end if;

  -- Approve the matching Supabase Auth user if the owner has already invited/created it.
  insert into public.admin_users(user_id, role, approved)
    select u.id, 'admin', true
    from auth.users u
    where lower(u.email) = lower(requested_email)
    on conflict (user_id) do update set role = 'admin', approved = true;
end;
$$;

alter table public.teams enable row level security;
alter table public.admin_users enable row level security;
alter table public.access_requests enable row level security;
alter table public.players enable row level security;
alter table public.matches enable row level security;
alter table public.match_events enable row level security;
alter table public.scoring_settings enable row level security;
alter table public.match_participants enable row level security;

-- Public read access for website content. Draft matches remain private.
drop policy if exists "Public can read teams" on public.teams;
create policy "Public can read teams" on public.teams for select using (true);
drop policy if exists "Public can read scoring settings" on public.scoring_settings;
create policy "Public can read scoring settings" on public.scoring_settings for select to anon, authenticated using (true);
drop policy if exists "Owner updates scoring settings" on public.scoring_settings;
create policy "Owner updates scoring settings" on public.scoring_settings for update to authenticated using (public.is_owner()) with check (public.is_owner());
drop policy if exists "Public can read active players" on public.players;
create policy "Public can read active players" on public.players for select using (active = true);
drop policy if exists "Public can read published matches" on public.matches;
create policy "Public can read published matches" on public.matches for select using (status = 'published' or public.is_approved_admin());
drop policy if exists "Public can read events for published matches" on public.match_events;
create policy "Public can read events for published matches" on public.match_events for select using (
  exists (select 1 from public.matches m where m.id = match_id and (m.status = 'published' or public.is_approved_admin()))
);

-- Approved admins can manage content.
drop policy if exists "Admins manage teams" on public.teams;
create policy "Admins manage teams" on public.teams for all using (public.is_approved_admin()) with check (public.is_approved_admin());
drop policy if exists "Admins manage players" on public.players;
create policy "Admins manage players" on public.players for all using (public.is_approved_admin()) with check (public.is_approved_admin());
drop policy if exists "Admins manage matches" on public.matches;
create policy "Admins manage matches" on public.matches for all using (public.is_approved_admin()) with check (public.is_approved_admin());
drop policy if exists "Admins manage match events" on public.match_events;
create policy "Admins manage match events" on public.match_events for all using (public.is_approved_admin()) with check (public.is_approved_admin());
drop policy if exists "Public can read published match participants" on public.match_participants;
create policy "Public can read published match participants" on public.match_participants for select using (
  exists (
    select 1
    from public.matches m
    where m.id = match_id and m.status = 'published'
  )
);
drop policy if exists "Admins manage match participants" on public.match_participants;
create policy "Admins manage match participants" on public.match_participants for all using (public.is_approved_admin()) with check (public.is_approved_admin());

-- A visitor may submit an access request. Only owner can read/manage requests.
drop policy if exists "Anyone can request access" on public.access_requests;
create policy "Anyone can request access" on public.access_requests for insert with check (status = 'pending');
drop policy if exists "Owner manages access requests" on public.access_requests;
create policy "Owner manages access requests" on public.access_requests for all using (public.is_owner()) with check (public.is_owner());

-- Admins can only read their own role row; owner can inspect all.
drop policy if exists "Admins read own admin row" on public.admin_users;
create policy "Admins read own admin row" on public.admin_users for select using (user_id = auth.uid() or public.is_owner());
drop policy if exists "Owner manages admin users" on public.admin_users;
create policy "Owner manages admin users" on public.admin_users for all using (public.is_owner()) with check (public.is_owner());

grant usage on schema public to anon, authenticated;
grant select on public.teams, public.players, public.matches, public.match_events to anon, authenticated;
grant select on public.scoring_settings to anon, authenticated;
grant update on public.scoring_settings to authenticated;
grant select on public.match_participants to anon, authenticated;
grant insert on public.access_requests to anon, authenticated;
grant all on public.teams, public.players, public.matches, public.match_events to authenticated;
grant select, insert, update, delete on public.match_participants to authenticated;
grant select, insert, update, delete on public.access_requests, public.admin_users to authenticated;
grant execute on function public.is_approved_admin() to anon, authenticated;
grant execute on function public.is_owner() to anon, authenticated;
grant execute on function public.approve_admin_request(uuid,text) to authenticated;
