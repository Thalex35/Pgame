begin;

alter table public.scoring_settings
  add column if not exists presence_points numeric(8,2) not null default 6
  check (presence_points between -10000 and 10000);

commit;
