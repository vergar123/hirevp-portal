-- Everything the admin screens need that the database doesn't have yet.
-- Additive only: no existing column, table or policy is changed or removed.
-- Safe to re-run: every step skips what already exists.

-- Helper: add a CHECK constraint only if a constraint with that name isn't there yet
create or replace function pg_temp.add_check_if_missing(p_table regclass, p_name text, p_check text)
returns void
language plpgsql
as $$
begin
  if not exists (
    select 1 from pg_constraint where conrelid = p_table and conname = p_name
  ) then
    execute format('alter table %s add constraint %I check (%s)', p_table, p_name, p_check);
  end if;
end;
$$;

-- 1) VPs: phone (for the WhatsApp follow-up) and shift schedule (for late / not-clocked-in detection)
alter table public.vps
  add column if not exists phone text,
  add column if not exists work_days smallint[] not null default '{1,2,3,4,5}',
  add column if not exists shift_start time,
  add column if not exists shift_end time;

-- International format only, digits after the +, no spaces: +639171234567
select pg_temp.add_check_if_missing('public.vps', 'vps_phone_e164',
  $c$phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'$c$);
select pg_temp.add_check_if_missing('public.vps', 'vps_work_days_valid',
  $c$work_days <@ array[1,2,3,4,5,6,7]::smallint[]$c$);
select pg_temp.add_check_if_missing('public.vps', 'vps_shift_both_or_neither',
  $c$(shift_start is null) = (shift_end is null)$c$);
select pg_temp.add_check_if_missing('public.vps', 'vps_shift_not_zero_length',
  $c$shift_start is null or shift_start <> shift_end$c$);

comment on column public.vps.shift_start is
  'Wall-clock shift start in the VP''s own timezone (vps.timezone). If shift_end is earlier, the shift crosses midnight.';
comment on column public.vps.work_days is
  'ISO weekdays (1=Mon .. 7=Sun) on which a shift STARTS, in the VP''s own timezone.';

-- 2) Clients: contact phone
alter table public.clients
  add column if not exists contact_phone text;

select pg_temp.add_check_if_missing('public.clients', 'clients_contact_phone_len',
  $c$contact_phone is null or char_length(contact_phone) <= 40$c$);

-- 3) Assignments: no duplicate active link between the same client and VP, and sane dates
create unique index if not exists one_active_assignment_per_pair
  on public.client_vp_assignments (client_id, vp_id) where ended_at is null;

select pg_temp.add_check_if_missing('public.client_vp_assignments', 'assignment_dates_valid',
  $c$ended_at is null or ended_at >= started_at$c$);

-- 4) Create a client together with its VPs in ONE step (the "Add new client" window).
--    security invoker: runs as the logged-in admin, so row-level security still applies.
create or replace function public.create_client_with_vps(
  p_company_name text,
  p_contact_name text,
  p_contact_email text,
  p_contact_phone text,
  p_vp_ids uuid[]
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_client_id uuid;
begin
  insert into public.clients (company_name, contact_name, contact_email, contact_phone)
  values (p_company_name, p_contact_name, p_contact_email, p_contact_phone)
  returning id into v_client_id;

  insert into public.client_vp_assignments (client_id, vp_id)
  select v_client_id, v.vp_id
  from (select distinct unnest(coalesce(p_vp_ids, '{}'::uuid[])) as vp_id) v;

  return v_client_id;
end;
$$;

-- 5) Edit a client and its VP list in ONE step (the "Edit client" window).
--    VPs taken off the client are not deleted: their assignment is ended today, so history is kept.
create or replace function public.update_client_with_vps(
  p_client_id uuid,
  p_company_name text,
  p_contact_name text,
  p_contact_email text,
  p_contact_phone text,
  p_vp_ids uuid[]
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ids uuid[] := coalesce(p_vp_ids, '{}'::uuid[]);
begin
  update public.clients
     set company_name = p_company_name,
         contact_name = p_contact_name,
         contact_email = p_contact_email,
         contact_phone = p_contact_phone
   where id = p_client_id;

  -- Not found, or row-level security hid it from this user: same answer either way
  if not found then
    raise exception 'client not found' using errcode = 'P0002';
  end if;

  update public.client_vp_assignments
     set ended_at = current_date
   where client_id = p_client_id
     and ended_at is null
     and not (vp_id = any (v_ids));

  insert into public.client_vp_assignments (client_id, vp_id)
  select p_client_id, x.vp_id
  from (select distinct unnest(v_ids) as vp_id) x
  where not exists (
    select 1 from public.client_vp_assignments a
     where a.client_id = p_client_id and a.vp_id = x.vp_id and a.ended_at is null
  );
end;
$$;

revoke execute on function public.create_client_with_vps(text, text, text, text, uuid[]) from public, anon;
revoke execute on function public.update_client_with_vps(uuid, text, text, text, text, uuid[]) from public, anon;
grant execute on function public.create_client_with_vps(text, text, text, text, uuid[]) to authenticated;
grant execute on function public.update_client_with_vps(uuid, text, text, text, text, uuid[]) to authenticated;
