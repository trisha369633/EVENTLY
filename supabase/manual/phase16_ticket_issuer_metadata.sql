-- Record the account that approved each paid ticket and expose that metadata
-- through narrowly scoped ticket lookup RPCs.

begin;

do $ticket_issuer_preflight$
begin
  if to_regclass('public.event_tickets') is null
    or to_regclass('public.event_registrations') is null
    or to_regclass('public.event_payment_submissions') is null
    or to_regclass('public.profiles') is null
    or to_regclass('public.user_roles') is null then
    raise exception 'Ticket issuer metadata requires the payment and ticket tables.';
  end if;
  if to_regprocedure('public.evently_ticket_is_super_admin()') is null then
    raise exception 'Apply the ticket access-control migration before ticket issuer metadata.';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'event_tickets'
      and column_name = 'issued_at'
  ) or not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'event_tickets'
      and column_name = 'participant_user_id'
  ) or not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'event_tickets'
      and column_name = 'attendee_type'
  ) or not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'event_tickets'
      and column_name = 'guest_id'
  ) then
    raise exception 'Apply the attendee ticket migrations before ticket issuer metadata.';
  end if;
end;
$ticket_issuer_preflight$;

alter table public.event_tickets
  add column if not exists issued_by uuid,
  add column if not exists issuer_name text,
  add column if not exists issuer_email text;

do $ticket_issuer_fk$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'event_tickets_issued_by_fkey'
      and conrelid = 'public.event_tickets'::regclass
  ) then
    alter table public.event_tickets
      add constraint event_tickets_issued_by_fkey
      foreign key (issued_by) references public.profiles(id) on delete set null;
  end if;
end;
$ticket_issuer_fk$;

with approved_payments as (
  select distinct on (p.registration_id)
    p.registration_id,
    p.reviewed_by,
    p.reviewed_at
  from public.event_payment_submissions as p
  where p.payment_status = 'approved'
  order by p.registration_id, p.reviewed_at desc nulls last, p.submitted_at desc, p.id desc
)
update public.event_tickets as t
set issued_by = p.reviewed_by,
    issuer_name = coalesce(
      nullif(btrim(issuer.full_name), ''),
      nullif(btrim(issuer.email), ''),
      nullif(btrim(auth_user.email), '')
    ),
    issuer_email = coalesce(
      nullif(btrim(issuer.email), ''),
      nullif(btrim(auth_user.email), '')
    ),
    issued_at = coalesce(p.reviewed_at, t.issued_at)
from approved_payments as p
left join public.profiles as issuer on issuer.id = p.reviewed_by
left join auth.users as auth_user on auth_user.id = p.reviewed_by
where t.registration_id = p.registration_id;

create or replace function public.evently_record_ticket_issuer_after_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_issuer_name text;
  v_issuer_email text;
begin
  if new.payment_status = 'approved'
    and old.payment_status is distinct from new.payment_status then
    select
      coalesce(
        nullif(btrim(profile.full_name), ''),
        nullif(btrim(profile.email), ''),
        nullif(btrim(auth_user.email), '')
      ),
      coalesce(nullif(btrim(profile.email), ''), nullif(btrim(auth_user.email), ''))
      into v_issuer_name, v_issuer_email
      from public.profiles as profile
      left join auth.users as auth_user on auth_user.id = profile.id
      where profile.id = new.reviewed_by;

    update public.event_tickets as ticket
      set issued_by = new.reviewed_by,
          issuer_name = v_issuer_name,
          issuer_email = v_issuer_email,
          issued_at = coalesce(new.reviewed_at, clock_timestamp())
      where ticket.registration_id = new.registration_id;
  end if;
  return new;
end;
$function$;

revoke all on function public.evently_record_ticket_issuer_after_approval()
  from public, anon, authenticated;

drop trigger if exists evently_record_ticket_issuer_after_approval
  on public.event_payment_submissions;
create trigger evently_record_ticket_issuer_after_approval
  after update of payment_status on public.event_payment_submissions
  for each row
  execute function public.evently_record_ticket_issuer_after_approval();

create or replace function public.get_ticket_issue_metadata(
  p_ticket_ids uuid[] default null,
  p_registration_ids bigint[] default null
)
returns table (
  ticket_id uuid,
  registration_id bigint,
  attendee_type text,
  attendee_name text,
  main_participant_name text,
  issued_at timestamptz,
  approved_at timestamptz,
  issued_by uuid,
  issuer_id uuid,
  issuer_name text,
  issuer_full_name text,
  issuer_email text,
  issued_by_email text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null then
    raise exception 'Sign in to view ticket issue details.' using errcode = '28000';
  end if;
  if coalesce(cardinality(p_ticket_ids), 0) = 0
    and coalesce(cardinality(p_registration_ids), 0) = 0 then
    raise exception 'Select at least one ticket or registration.' using errcode = '22023';
  end if;

  return query
    select
      ticket.id,
      ticket.registration_id,
      coalesce(ticket.attendee_type::text, 'participant'),
      coalesce(ticket.attendee_name_snapshot, registration.full_name),
      registration.full_name,
      ticket.issued_at,
      payment.reviewed_at,
      ticket.issued_by,
      ticket.issued_by,
      coalesce(
        nullif(btrim(ticket.issuer_name), ''),
        nullif(btrim(issuer.full_name), ''),
        nullif(btrim(issuer.email), ''),
        nullif(btrim(auth_user.email), '')
      ),
      coalesce(
        nullif(btrim(ticket.issuer_name), ''),
        nullif(btrim(issuer.full_name), ''),
        nullif(btrim(issuer.email), ''),
        nullif(btrim(auth_user.email), '')
      ),
      coalesce(
        nullif(btrim(ticket.issuer_email), ''),
        nullif(btrim(issuer.email), ''),
        nullif(btrim(auth_user.email), '')
      ),
      coalesce(
        nullif(btrim(ticket.issuer_email), ''),
        nullif(btrim(issuer.email), ''),
        nullif(btrim(auth_user.email), '')
      )
    from public.event_tickets as ticket
    join public.event_registrations as registration
      on registration.id = ticket.registration_id
    left join public.profiles as issuer on issuer.id = ticket.issued_by
    left join auth.users as auth_user on auth_user.id = ticket.issued_by
    left join lateral (
      select submission.reviewed_at
      from public.event_payment_submissions as submission
      where submission.registration_id = ticket.registration_id
        and submission.payment_status = 'approved'
      order by submission.reviewed_at desc nulls last,
        submission.submitted_at desc, submission.id desc
      limit 1
    ) as payment on true
    where (p_ticket_ids is null or ticket.id = any(p_ticket_ids))
      and (p_registration_ids is null or ticket.registration_id = any(p_registration_ids))
      and (
        ticket.participant_user_id = auth.uid()
        or public.evently_ticket_is_super_admin()
      )
      and (
        p_registration_ids is null
        or (ticket.guest_id is null and ticket.attendee_type::text is distinct from 'guest')
      )
    order by ticket.issued_at desc;
end;
$function$;

revoke all on function public.get_ticket_issue_metadata(uuid[], bigint[])
  from public, anon;
grant execute on function public.get_ticket_issue_metadata(uuid[], bigint[])
  to authenticated;

commit;
