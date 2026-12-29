begin;

create or replace function public.invalidate_monthly_records_after_match_deletion()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  affected_month date;
begin
  if old.status <> 'published' then
    return old;
  end if;

  -- Month-level awards and publication status must be reconfirmed after their match data changes.
  affected_month := date_trunc('month', old.played_at::timestamp)::date;

  delete from public.monthly_award_selections
  where month_start = affected_month;

  delete from public.monthly_summary_publications
  where month_start = affected_month;

  return old;
end;
$$;

drop trigger if exists invalidate_monthly_records_after_match_deletion on public.matches;
create trigger invalidate_monthly_records_after_match_deletion
  after delete on public.matches
  for each row
  execute function public.invalidate_monthly_records_after_match_deletion();

commit;
