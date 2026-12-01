-- Backfill registration and participant identity organization values.
-- The base schema is managed outside this repository; optional text columns
-- are detected before they are read or updated.

begin;

do $registration_organization_preflight$
begin
  if to_regclass('public.event_registrations') is null
    or to_regclass('public.user_identities') is null
    or to_regclass('public.profiles') is null
    or to_regclass('public.user_roles') is null
    or to_regclass('public.institutions') is null
    or to_regclass('public.departments') is null then
    raise exception 'Registration organization backfill requires the existing registration and profile tables.';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'event_registrations'
      and column_name in ('user_id', 'institution_id', 'department_id', 'registered_at', 'id')
    group by table_name
    having count(*) = 5
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'user_identities'
      and column_name in ('user_id', 'institution_id', 'department_id')
    group by table_name
    having count(*) = 3
  ) then
    raise exception 'Registration organization backfill requires event_registrations and user_identities organization ID columns.';
  end if;
end;
$registration_organization_preflight$;

create or replace function public.admin_get_registration_organization_fallbacks(
  p_user_ids uuid[]
)
returns table (
  user_id uuid,
  institution_id text,
  department_id text,
  institution_name text,
  department_name text
)
language plpgsql
stable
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
    raise exception 'Only super admins can view registration organization details.'
      using errcode = '42501';
  end if;

  return query
    select
      requested.user_id,
      coalesce(
        institution.id::text,
        identity.institution_id::text
      ),
      coalesce(
        department.id::text,
        identity.department_id::text
      ),
      coalesce(
        nullif(btrim(profile_data.profile_json ->> 'university'), ''),
        nullif(btrim(profile_data.profile_json ->> 'institution'), ''),
        nullif(btrim(profile_data.profile_json ->> 'institution_name'), ''),
        institution.name
      ),
      coalesce(
        nullif(btrim(profile_data.profile_json ->> 'department'), ''),
        nullif(btrim(profile_data.profile_json ->> 'department_name'), ''),
        department.name
      )
    from (
      select distinct unnest(coalesce(p_user_ids, '{}'::uuid[])) as user_id
    ) as requested
    left join public.profiles as profile on profile.id = requested.user_id
    left join lateral (
      select to_jsonb(profile) as profile_json
    ) as profile_data on true
    left join public.user_identities as identity on identity.user_id = requested.user_id
    left join lateral (
      select organization.id, organization.name
      from public.institutions as organization
      where organization.id::text = coalesce(
          nullif(profile_data.profile_json ->> 'institution_id', ''),
          identity.institution_id::text
        )
        or lower(btrim(organization.name)) = lower(btrim(coalesce(
          nullif(profile_data.profile_json ->> 'university', ''),
          nullif(profile_data.profile_json ->> 'institution', '')
        )))
      order by case
        when organization.id::text = coalesce(
          nullif(profile_data.profile_json ->> 'institution_id', ''),
          identity.institution_id::text
        ) then 0 else 1
      end
      limit 1
    ) as institution on true
    left join lateral (
      select organization_department.id, organization_department.name
      from public.departments as organization_department
      where organization_department.id::text = coalesce(
          nullif(profile_data.profile_json ->> 'department_id', ''),
          identity.department_id::text
        )
        or (
          lower(btrim(organization_department.name)) = lower(btrim(coalesce(
            nullif(profile_data.profile_json ->> 'department', ''),
            nullif(profile_data.profile_json ->> 'department_name', '')
          )))
          and (
            institution.id is null
            or organization_department.institution_id = institution.id
          )
        )
      order by case
        when organization_department.id::text = coalesce(
          nullif(profile_data.profile_json ->> 'department_id', ''),
          identity.department_id::text
        ) then 0 else 1
      end
      limit 1
    ) as department on true;
end;
$function$;

revoke all on function public.admin_get_registration_organization_fallbacks(uuid[])
  from public, anon;
grant execute on function public.admin_get_registration_organization_fallbacks(uuid[])
  to authenticated;

with profile_names as (
  select
    profile.id as user_id,
    coalesce(
      nullif(btrim(to_jsonb(profile) ->> 'university'), ''),
      nullif(btrim(to_jsonb(profile) ->> 'institution'), '')
    ) as institution_name,
    nullif(btrim(to_jsonb(profile) ->> 'department'), '') as department_name,
    identity.institution_id as existing_institution_id
  from public.profiles as profile
  left join public.user_identities as identity on identity.user_id = profile.id
), matched_profile_values as (
  select
    profile_names.user_id,
    institution.id as institution_id,
    department.id as department_id
  from profile_names
  left join public.institutions as institution
    on lower(btrim(institution.name)) = lower(profile_names.institution_name)
  left join public.departments as department
    on lower(btrim(department.name)) = lower(profile_names.department_name)
    and department.institution_id = coalesce(institution.id, profile_names.existing_institution_id)
)
update public.user_identities as identity
set institution_id = coalesce(identity.institution_id, matched.institution_id),
    department_id = coalesce(identity.department_id, matched.department_id)
from matched_profile_values as matched
where identity.user_id = matched.user_id
  and (identity.institution_id is null or identity.department_id is null);

with profile_names as (
  select
    profile.id as user_id,
    coalesce(
      nullif(btrim(to_jsonb(profile) ->> 'university'), ''),
      nullif(btrim(to_jsonb(profile) ->> 'institution'), '')
    ) as institution_name,
    nullif(btrim(to_jsonb(profile) ->> 'department'), '') as department_name,
    identity.institution_id as existing_institution_id
  from public.profiles as profile
  left join public.user_identities as identity on identity.user_id = profile.id
), matched_profile_values as (
  select
    profile_names.user_id,
    institution.id as institution_id,
    department.id as department_id
  from profile_names
  left join public.institutions as institution
    on lower(btrim(institution.name)) = lower(profile_names.institution_name)
  left join public.departments as department
    on lower(btrim(department.name)) = lower(profile_names.department_name)
    and department.institution_id = coalesce(institution.id, profile_names.existing_institution_id)
)
update public.event_registrations as registration
set institution_id = coalesce(registration.institution_id, matched.institution_id),
    department_id = coalesce(registration.department_id, matched.department_id)
from matched_profile_values as matched
where registration.user_id = matched.user_id
  and (registration.institution_id is null or registration.department_id is null);

with registration_names as (
  select
    registration.id,
    nullif(btrim(coalesce(
      nullif(to_jsonb(registration) ->> 'university', ''),
      nullif(to_jsonb(registration) ->> 'institution', '')
    )), '') as institution_name,
    nullif(btrim(to_jsonb(registration) ->> 'department'), '') as department_name
  from public.event_registrations as registration
), matched_registration_values as (
  select
    registration_names.id,
    institution.id as institution_id,
    department.id as department_id
  from registration_names
  left join public.institutions as institution
    on lower(btrim(institution.name)) = lower(registration_names.institution_name)
  left join public.departments as department
    on lower(btrim(department.name)) = lower(registration_names.department_name)
    and (institution.id is null or department.institution_id = institution.id)
)
update public.event_registrations as registration
set institution_id = coalesce(registration.institution_id, matched.institution_id),
    department_id = coalesce(registration.department_id, matched.department_id)
from matched_registration_values as matched
where registration.id = matched.id
  and (registration.institution_id is null or registration.department_id is null);

with latest_registration as (
  select distinct on (registration.user_id)
    registration.user_id,
    registration.institution_id,
    registration.department_id
  from public.event_registrations as registration
  where registration.user_id is not null
    and (registration.institution_id is not null or registration.department_id is not null)
  order by registration.user_id, registration.registered_at desc, registration.id desc
)
update public.user_identities as identity
set institution_id = coalesce(identity.institution_id, latest_registration.institution_id),
    department_id = coalesce(identity.department_id, latest_registration.department_id)
from latest_registration
where identity.user_id = latest_registration.user_id
  and (identity.institution_id is null or identity.department_id is null);

update public.event_registrations as registration
set institution_id = coalesce(registration.institution_id, identity.institution_id),
    department_id = coalesce(registration.department_id, identity.department_id)
from public.user_identities as identity
where registration.user_id = identity.user_id
  and (registration.institution_id is null or registration.department_id is null);

do $registration_organization_text_backfill$
declare
  target_table text;
  target_column text;
  target_type text;
begin
  foreach target_table in array array['profiles', 'event_registrations']
  loop
    foreach target_column in array array['university', 'institution', 'department']
    loop
      select data_type into target_type
      from information_schema.columns
      where table_schema = 'public'
        and table_name = target_table
        and column_name = target_column;

      if target_type in ('text', 'character varying', 'character') then
        if target_table = 'profiles' and target_column = 'department' then
          execute format(
            'update public.profiles as profile
             set %1$I = department.name
             from public.user_identities as identity
             join public.departments as department on department.id = identity.department_id
             where profile.id = identity.user_id
               and nullif(btrim(profile.%1$I), '''') is null',
            target_column
          );
        elsif target_table = 'profiles' then
          execute format(
            'update public.profiles as profile
             set %1$I = institution.name
             from public.user_identities as identity
             join public.institutions as institution on institution.id = identity.institution_id
             where profile.id = identity.user_id
               and nullif(btrim(profile.%1$I), '''') is null',
            target_column
          );
        elsif target_column = 'department' then
          execute format(
            'update public.event_registrations as registration
             set %1$I = department.name
             from public.departments as department
             where department.id = registration.department_id
               and nullif(btrim(registration.%1$I), '''') is null',
            target_column
          );
        else
          execute format(
            'update public.event_registrations as registration
             set %1$I = institution.name
             from public.institutions as institution
             where institution.id = registration.institution_id
               and nullif(btrim(registration.%1$I), '''') is null',
            target_column
          );
        end if;
      end if;
    end loop;
  end loop;
end;
$registration_organization_text_backfill$;

commit;
