begin;

alter table public.players
  add column if not exists is_starter boolean not null default false;

commit;
