BEGIN;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  installation_id text not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  unsubscribe_token text,
  platform text not null default 'other'
    check (platform in ('android','ios','desktop','other')),
  user_agent text,
  enabled boolean not null default true,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_enabled_idx
  on public.push_subscriptions(enabled, last_seen_at desc);
create index if not exists push_subscriptions_installation_idx
  on public.push_subscriptions(installation_id);

create extension if not exists pgcrypto;

update public.push_subscriptions
set unsubscribe_token = encode(gen_random_bytes(32), 'hex')
where unsubscribe_token is null;

alter table public.push_subscriptions
  alter column unsubscribe_token set not null;

create unique index if not exists push_subscriptions_unsubscribe_token_uidx
  on public.push_subscriptions(unsubscribe_token);

create table if not exists public.notification_campaigns (
  id uuid primary key default gen_random_uuid(),
  campaign_key text not null unique,
  notification_type text not null
    check (notification_type in ('match_published','player_created','monthly_summary')),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending'
    check (status in ('pending','sending','sent','partial','failed')),
  match_id uuid references public.matches(id) on delete set null,
  player_id uuid references public.players(id) on delete set null,
  month_start date,
  created_by uuid references auth.users(id),
  attempted_at timestamptz,
  sent_at timestamptz,
  claim_token uuid,
  claim_expires_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.notification_campaigns
  add column if not exists claim_token uuid,
  add column if not exists claim_expires_at timestamptz;

create table if not exists public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.notification_campaigns(id) on delete cascade,
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  status text not null
    check (status in ('sent','failed','expired','skipped')),
  http_status integer,
  error text,
  attempted_at timestamptz not null default now(),
  unique (campaign_id, subscription_id)
);

create table if not exists public.notification_delivery_attempts (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.notification_campaigns(id) on delete cascade,
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  status text not null check (status in ('sent','failed','expired')),
  http_status integer,
  error text,
  attempted_at timestamptz not null default now()
);

create index if not exists notification_deliveries_campaign_idx
  on public.notification_deliveries(campaign_id, attempted_at desc);
create index if not exists notification_deliveries_status_idx
  on public.notification_deliveries(status, attempted_at desc);
create index if not exists notification_delivery_attempts_campaign_idx
  on public.notification_delivery_attempts(campaign_id, attempted_at desc);

create table if not exists public.monthly_summary_publications (
  month_start date primary key
    check (month_start = date_trunc('month', month_start::timestamp)::date),
  published_at timestamptz not null default now(),
  published_by uuid references auth.users(id)
);

alter table public.push_subscriptions enable row level security;
alter table public.notification_campaigns enable row level security;
alter table public.notification_deliveries enable row level security;
alter table public.notification_delivery_attempts enable row level security;
alter table public.monthly_summary_publications enable row level security;

drop policy if exists "Public can read monthly publications" on public.monthly_summary_publications;
create policy "Public can read monthly publications"
  on public.monthly_summary_publications for select to anon, authenticated using (true);

drop policy if exists "Owner or admin reads notification campaigns" on public.notification_campaigns;
create policy "Owner or admin reads notification campaigns"
  on public.notification_campaigns for select to authenticated
  using (public.is_approved_admin());

drop policy if exists "Owner or admin reads notification deliveries" on public.notification_deliveries;
create policy "Owner or admin reads notification deliveries"
  on public.notification_deliveries for select to authenticated
  using (public.is_approved_admin());

drop policy if exists "Owner or admin reads notification delivery attempts" on public.notification_delivery_attempts;
create policy "Owner or admin reads notification delivery attempts"
  on public.notification_delivery_attempts for select to authenticated
  using (public.is_approved_admin());

grant select on public.monthly_summary_publications to anon, authenticated;
grant select on public.notification_campaigns, public.notification_deliveries to authenticated;
grant select on public.notification_delivery_attempts to authenticated;
grant all on public.notification_delivery_attempts to service_role;

create or replace function public.claim_notification_campaign(
  target_campaign_key text,
  target_notification_type text,
  target_payload jsonb,
  target_match_id uuid,
  target_player_id uuid,
  target_month_start date,
  target_created_by uuid,
  target_claim_token uuid
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  claimed_campaign_id uuid;
begin
  if target_campaign_key is null or btrim(target_campaign_key) = ''
     or target_claim_token is null
     or target_notification_type not in ('match_published', 'player_created', 'monthly_summary') then
    raise exception 'Invalid notification campaign claim.';
  end if;

  insert into public.notification_campaigns (
    campaign_key,
    notification_type,
    payload,
    status,
    match_id,
    player_id,
    month_start,
    created_by,
    attempted_at,
    sent_at,
    claim_token,
    claim_expires_at
  )
  values (
    target_campaign_key,
    target_notification_type,
    coalesce(target_payload, '{}'::jsonb),
    'sending',
    target_match_id,
    target_player_id,
    target_month_start,
    target_created_by,
    now(),
    null,
    target_claim_token,
    now() + interval '10 minutes'
  )
  on conflict (campaign_key) do update
  set notification_type = excluded.notification_type,
      payload = excluded.payload,
      status = 'sending',
      match_id = excluded.match_id,
      player_id = excluded.player_id,
      month_start = excluded.month_start,
      created_by = excluded.created_by,
      attempted_at = now(),
      sent_at = null,
      claim_token = excluded.claim_token,
      claim_expires_at = now() + interval '10 minutes'
  where public.notification_campaigns.status in ('pending', 'failed')
     or (
       public.notification_campaigns.status = 'sending'
       and (
         public.notification_campaigns.claim_expires_at is null
         or public.notification_campaigns.claim_expires_at <= now()
       )
     )
  returning id into claimed_campaign_id;

  return claimed_campaign_id;
end;
$$;

revoke all on function public.claim_notification_campaign(text, text, jsonb, uuid, uuid, date, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.claim_notification_campaign(text, text, jsonb, uuid, uuid, date, uuid, uuid)
  to service_role;
comment on function public.claim_notification_campaign(text, text, jsonb, uuid, uuid, date, uuid, uuid)
  is 'Atomically claims a campaign. Failed campaigns can retry; sent and partial campaigns are terminal. Failed subscriptions retry only while active, prior successful/expired deliveries are not retried, and all attempts are retained in notification_delivery_attempts. Sending claims expire after ten minutes and are renewed during delivery.';

create or replace function public.renew_notification_campaign_claim(
  target_campaign_id uuid,
  target_claim_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  renewed_count integer;
begin
  update public.notification_campaigns
  set claim_expires_at = now() + interval '10 minutes'
  where id = target_campaign_id
    and status = 'sending'
    and claim_token = target_claim_token
    and claim_expires_at > now();
  get diagnostics renewed_count = row_count;
  return renewed_count = 1;
end;
$$;

revoke all on function public.renew_notification_campaign_claim(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.renew_notification_campaign_claim(uuid, uuid)
  to service_role;

create or replace function public.disable_push_subscription(
  target_installation_id text,
  target_endpoint text,
  target_unsubscribe_token text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  disabled_count integer;
begin
  if target_installation_id is null or btrim(target_installation_id) = ''
     or length(target_installation_id) > 128 then
    raise exception 'Invalid installation identifier.';
  end if;
  if target_endpoint is null or btrim(target_endpoint) = ''
     or target_unsubscribe_token is null or length(target_unsubscribe_token) <> 64 then
    raise exception 'Invalid unsubscribe credentials.';
  end if;
  update public.push_subscriptions
    set enabled = false, last_seen_at = now()
    where installation_id = target_installation_id
      and endpoint = target_endpoint
      and unsubscribe_token = target_unsubscribe_token;
  get diagnostics disabled_count = row_count;
  return disabled_count > 0;
end;
$$;

revoke all on function public.disable_push_subscription(text, text, text) from public, anon, authenticated;
grant execute on function public.disable_push_subscription(text, text, text) to service_role;

create or replace function public.publish_monthly_summary(target_month date)
returns date
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  month_key date;
begin
  if not public.is_owner() then
    raise exception 'Only the owner can publish the monthly summary.';
  end if;
  if target_month is null
     or target_month <> date_trunc('month', target_month::timestamp)::date then
    raise exception 'The target month must be the first day of a month.';
  end if;

  month_key := target_month;
  if month_key >= date_trunc('month', timezone('Europe/Paris', now()))::date then
    raise exception 'The monthly summary cannot be published for the current or a future month.';
  end if;
  if not exists (
    select 1
    from public.matches
    where status = 'published'
      and played_at >= month_key
      and played_at < (month_key + interval '1 month')::date
  ) then
    raise exception 'The monthly summary requires at least one published match.';
  end if;

  insert into public.monthly_summary_publications(month_start, published_by)
  values (month_key, auth.uid())
  on conflict (month_start) do update
    set published_at = excluded.published_at,
        published_by = excluded.published_by;
  return month_key;
end;
$$;

revoke all on function public.publish_monthly_summary(date) from public, anon;
grant execute on function public.publish_monthly_summary(date) to authenticated;

create or replace function public.last_match_month_publication_date(target_month date)
returns date
language sql
immutable
as $$
  with candidates as (
    select (target_month + offset_day::integer)::date as candidate
    from generate_series(
      0,
      extract(day from ((target_month + interval '1 month' - interval '1 day')::date))::integer - 1
    ) as offset_day
  )
  select max(candidate)
  from candidates
  where extract(isodow from candidate) in (2,4,6);
$$;

grant execute on function public.last_match_month_publication_date(date) to anon, authenticated;

COMMIT;
