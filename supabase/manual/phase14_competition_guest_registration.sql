begin;

create or replace function public.ensure_competition_guest_registration_enabled(
  p_event_id bigint
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_max_guests integer;
begin
  if auth.uid() is null or not exists (
    select 1
    from public.user_roles as ur
    where ur.user_id = auth.uid()
      and ur.role::text = 'participant'
  ) then
    raise exception 'Only participants can register for competitions.'
      using errcode = '42501';
  end if;

  select greatest(coalesce(e.max_team_size, 1) - 1, 10)
  into v_max_guests
  from public.events as e
  where e.id = p_event_id
    and e.listing_type = 'competition'
    and e.status::text = 'published'
    and e.registration_deadline > clock_timestamp();

  if not found then
    raise exception 'Competition registration is closed.'
      using errcode = '22023';
  end if;

  insert into public.event_guest_settings as settings (
    event_id,
    is_enabled,
    max_guests_per_participant,
    total_guest_limit,
    guest_distribution_enabled,
    updated_at,
    updated_by
  ) values (
    p_event_id,
    true,
    v_max_guests,
    2147483647,
    true,
    clock_timestamp(),
    auth.uid()
  )
  on conflict (event_id) do update
  set is_enabled = true,
      max_guests_per_participant = excluded.max_guests_per_participant,
      total_guest_limit = greatest(
        settings.total_guest_limit,
        excluded.total_guest_limit
      ),
      updated_at = clock_timestamp(),
      updated_by = auth.uid();
end;
$function$;

revoke all on function public.ensure_competition_guest_registration_enabled(bigint)
  from public, anon;
grant execute on function public.ensure_competition_guest_registration_enabled(bigint)
  to authenticated;

commit;
