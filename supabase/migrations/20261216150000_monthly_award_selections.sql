begin;

create table if not exists public.monthly_award_selections (
  month_start date primary key
    check (month_start = date_trunc('month', month_start::timestamp)::date),
  best_player_ids uuid[] not null default '{}'::uuid[],
  top_scorer_ids uuid[] not null default '{}'::uuid[],
  top_assister_ids uuid[] not null default '{}'::uuid[],
  confirmed_at timestamptz not null default now()
);

alter table public.monthly_award_selections enable row level security;

drop policy if exists "Public can read monthly award selections" on public.monthly_award_selections;
create policy "Public can read monthly award selections"
  on public.monthly_award_selections for select to anon, authenticated
  using (true);

drop policy if exists "Owner inserts monthly award selections" on public.monthly_award_selections;
create policy "Owner inserts monthly award selections"
  on public.monthly_award_selections for insert to authenticated
  with check (public.is_owner());

drop policy if exists "Owner updates monthly award selections" on public.monthly_award_selections;
create policy "Owner updates monthly award selections"
  on public.monthly_award_selections for update to authenticated
  using (public.is_owner())
  with check (public.is_owner());

grant select on public.monthly_award_selections to anon, authenticated;

create or replace function public.confirm_monthly_awards(
  target_month date,
  player_of_month_ids uuid[],
  top_scorer_ids uuid[],
  top_assister_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_owner() then
    raise exception 'Only the owner can confirm monthly awards.';
  end if;

  if target_month is null
    or target_month <> date_trunc('month', target_month::timestamp)::date then
    raise exception 'The award month must be the first day of a month.';
  end if;

  if target_month >= date_trunc('month', timezone('Europe/Paris', now()))::date then
    raise exception 'Awards can only be confirmed for completed months.';
  end if;

  if not exists (
    select 1
    from public.matches m
    where m.status = 'published'
      and m.played_at >= target_month
      and m.played_at < (target_month + interval '1 month')::date
  ) then
    raise exception 'There are no published matches for this month.';
  end if;

  if cardinality(coalesce(player_of_month_ids, '{}'::uuid[])) <>
      (select count(distinct selected.player_id) from unnest(coalesce(player_of_month_ids, '{}'::uuid[])) as selected(player_id))
    or cardinality(coalesce(top_scorer_ids, '{}'::uuid[])) <>
      (select count(distinct selected.player_id) from unnest(coalesce(top_scorer_ids, '{}'::uuid[])) as selected(player_id))
    or cardinality(coalesce(top_assister_ids, '{}'::uuid[])) <>
      (select count(distinct selected.player_id) from unnest(coalesce(top_assister_ids, '{}'::uuid[])) as selected(player_id)) then
    raise exception 'A monthly award cannot list the same player more than once.';
  end if;

  if exists (
    select 1
    from unnest(
      coalesce(player_of_month_ids, '{}'::uuid[])
      || coalesce(top_scorer_ids, '{}'::uuid[])
      || coalesce(top_assister_ids, '{}'::uuid[])
    ) as selected(player_id)
    where not exists (
      select 1
      from public.players p
      where p.id = selected.player_id
    )
    or not exists (
      select 1
      from public.matches m
      where m.status = 'published'
        and m.played_at >= target_month
        and m.played_at < (target_month + interval '1 month')::date
        and (
          m.mvp_player_id = selected.player_id
          or exists (
            select 1
            from public.match_participants mp
            where mp.match_id = m.id and mp.player_id = selected.player_id
          )
          or exists (
            select 1
            from public.match_events me
            where me.match_id = m.id and me.player_id = selected.player_id
          )
        )
    )
  ) then
    raise exception 'Award winners must be players who appeared in a published match that month.';
  end if;

  insert into public.monthly_award_selections (
    month_start,
    best_player_ids,
    top_scorer_ids,
    top_assister_ids,
    confirmed_at
  )
  values (
    target_month,
    coalesce(player_of_month_ids, '{}'::uuid[]),
    coalesce(top_scorer_ids, '{}'::uuid[]),
    coalesce(top_assister_ids, '{}'::uuid[]),
    now()
  )
  on conflict (month_start) do update
  set best_player_ids = excluded.best_player_ids,
      top_scorer_ids = excluded.top_scorer_ids,
      top_assister_ids = excluded.top_assister_ids,
      confirmed_at = excluded.confirmed_at;
end;
$$;

revoke all on function public.confirm_monthly_awards(date, uuid[], uuid[], uuid[]) from public, anon;
grant execute on function public.confirm_monthly_awards(date, uuid[], uuid[], uuid[]) to authenticated;

commit;
