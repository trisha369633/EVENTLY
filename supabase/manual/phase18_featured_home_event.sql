begin;

do $featured_home_event_preflight$
begin
  if to_regclass('public.events') is null or to_regclass('public.user_roles') is null then
    raise exception 'Home event featuring requires the existing events and user_roles tables.';
  end if;
end;
$featured_home_event_preflight$;

alter table public.events
  add column if not exists is_featured boolean not null default false;

update public.events
set is_featured = false
where is_featured is null;

alter table public.events
  alter column is_featured set default false,
  alter column is_featured set not null;

with chosen_feature as (
  select event.id
  from public.events as event
  where event.is_featured
    and lower(event.status::text) = 'published'
  order by event.created_at desc nulls last, event.id desc
  limit 1
)
update public.events as event
set is_featured = false
where event.is_featured
  and event.id not in (select chosen_feature.id from chosen_feature);

create unique index if not exists events_single_featured_home_event_idx
  on public.events (is_featured)
  where is_featured;

create or replace function public.clear_featured_for_unpublished_event()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if lower(new.status::text) <> 'published' then
    new.is_featured := false;
  end if;
  return new;
end;
$function$;

drop trigger if exists clear_featured_for_unpublished_event on public.events;
create trigger clear_featured_for_unpublished_event
before insert or update of status, is_featured on public.events
for each row
execute function public.clear_featured_for_unpublished_event();

create or replace function public.admin_set_featured_event(p_event_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not exists (
    select 1
    from public.user_roles as role_row
    where role_row.user_id = auth.uid()
      and role_row.role::text = 'super_admin'
  ) then
    raise exception 'Only super admins can feature a home event.'
      using errcode = '42501';
  end if;

  if p_event_id is null or not exists (
    select 1
    from public.events as event
    where event.id = p_event_id
      and lower(event.status::text) = 'published'
  ) then
    raise exception 'Choose a published event to feature.'
      using errcode = '22023';
  end if;

  update public.events as event
  set is_featured = false,
      updated_at = clock_timestamp()
  where event.is_featured
    and event.id <> p_event_id;

  update public.events as event
  set is_featured = true,
      updated_at = clock_timestamp()
  where event.id = p_event_id
    and lower(event.status::text) = 'published';

  return p_event_id;
end;
$function$;

revoke all on function public.admin_set_featured_event(bigint) from public, anon;
grant execute on function public.admin_set_featured_event(bigint) to authenticated;

commit;
