alter table public.events
  add column if not exists require_team_name boolean not null default true;
