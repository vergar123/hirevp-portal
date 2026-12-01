-- VP dashboard (secure link), clock in/out without login, and time off / leave.
-- Additive only. Safe to re-run: every step skips what already exists.
--
-- How the public side stays safe:
--   * The browser never talks to these tables. Next.js (on the server) hashes the VP's secret
--     link and calls the vp_* functions below with the HASH only.
--   * Each function looks up the VP from that hash and only ever touches that VP's own rows.
--   * The tables themselves stay closed to the public (anon) key.

/* ------------------------------------------------------------------ */
/* 1) Time off: credits per VP + leave requests                        */
/* ------------------------------------------------------------------ */

alter table public.vps
  add column if not exists leave_credits numeric(5,1) not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vps_leave_credits_range') then
    alter table public.vps
      add constraint vps_leave_credits_range check (leave_credits >= 0 and leave_credits <= 365);
  end if;
end $$;

comment on column public.vps.leave_credits is
  'Total leave days the VP is allowed (set by an admin). Used = approved requests.';

create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  vp_id uuid not null references public.vps(id) on delete cascade,
  start_date date not null,
  end_date date not null,
  days numeric(5,1) not null check (days >= 0),
  leave_type text not null default 'vacation'
    check (leave_type in ('vacation', 'sick', 'emergency', 'other')),
  reason text check (reason is null or char_length(reason) <= 500),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'declined', 'cancelled')),
  decided_by uuid references public.admin_profiles(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  constraint leave_dates_valid check (end_date >= start_date and end_date - start_date <= 60)
);

create index if not exists idx_leave_requests_vp_start on public.leave_requests (vp_id, start_date desc);
create index if not exists idx_leave_requests_status on public.leave_requests (status) where status = 'pending';

alter table public.leave_requests enable row level security;
revoke all on public.leave_requests from anon;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'leave_requests' and policyname = 'admins full access'
  ) then
    create policy "admins full access" on public.leave_requests
      for all to authenticated
      using ((select public.is_admin())) with check ((select public.is_admin()));
  end if;
end $$;

-- How many of the VP's work days fall between two dates (inclusive)
create or replace function public.count_work_days(p_start date, p_end date, p_work_days smallint[])
returns integer
language sql
immutable
set search_path = ''
as $$
  select count(*)::integer
  from generate_series(p_start, p_end, interval '1 day') as d
  where extract(isodow from d)::smallint = any (p_work_days);
$$;

/* ------------------------------------------------------------------ */
/* 2) Secure link -> VP (internal helper, not callable from outside)   */
/* ------------------------------------------------------------------ */

create or replace function public.vp_from_token(p_token_hash text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.vp_id
  from public.access_tokens t
  join public.vps v on v.id = t.vp_id
  where t.token_hash = p_token_hash
    and t.vp_id is not null
    and t.revoked_at is null
    and (t.expires_at is null or t.expires_at > now())
    and v.status = 'active'
  limit 1;
$$;

revoke execute on function public.vp_from_token(text) from public, anon, authenticated;

/* ------------------------------------------------------------------ */
/* 3) What the VP dashboard shows                                       */
/* ------------------------------------------------------------------ */

create or replace function public.vp_portal_get(p_token_hash text, p_since timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_since timestamptz := greatest(coalesce(p_since, now()), now() - interval '60 days');
  v_result jsonb;
begin
  v_id := public.vp_from_token(p_token_hash);
  if v_id is null then
    return null;
  end if;

  update public.access_tokens set last_used_at = now() where token_hash = p_token_hash;

  select jsonb_build_object(
    'vp', (
      select jsonb_build_object(
        'id', v.id,
        'full_name', v.full_name,
        'timezone', v.timezone,
        'work_days', v.work_days,
        'shift_start', v.shift_start,
        'shift_end', v.shift_end,
        'created_at', v.created_at,
        'leave_credits', v.leave_credits
      )
      from public.vps v where v.id = v_id
    ),
    'clients', coalesce((
      select jsonb_agg(jsonb_build_object('company_name', c.company_name, 'started_at', a.started_at)
                       order by a.started_at)
      from public.client_vp_assignments a
      join public.clients c on c.id = a.client_id
      where a.vp_id = v_id and a.ended_at is null
    ), '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object('clock_in_at', r.clock_in_at, 'clock_out_at', r.clock_out_at)
                       order by r.clock_in_at)
      from public.attendance_records r
      where r.vp_id = v_id and (r.clock_out_at is null or r.clock_in_at >= v_since)
    ), '[]'::jsonb),
    'leave', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', l.id, 'start_date', l.start_date, 'end_date', l.end_date, 'days', l.days,
               'leave_type', l.leave_type, 'reason', l.reason, 'status', l.status, 'created_at', l.created_at)
             order by l.start_date desc)
      from public.leave_requests l
      where l.vp_id = v_id and l.end_date >= current_date - 400
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

/* ------------------------------------------------------------------ */
/* 4) Clock in / clock out                                              */
/* ------------------------------------------------------------------ */

create or replace function public.vp_clock(p_token_hash text, p_action text, p_ip inet)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_open uuid;
  v_now timestamptz := now();
begin
  v_id := public.vp_from_token(p_token_hash);
  if v_id is null then
    raise exception 'link_invalid';
  end if;

  select id into v_open
  from public.attendance_records
  where vp_id = v_id and clock_out_at is null
  for update;

  if p_action = 'in' then
    if v_open is not null then
      raise exception 'already_in';
    end if;
    insert into public.attendance_records (vp_id, clock_in_at, clock_in_ip) values (v_id, v_now, p_ip);
  elsif p_action = 'out' then
    if v_open is null then
      raise exception 'not_in';
    end if;
    update public.attendance_records
       set clock_out_at = greatest(v_now, clock_in_at + interval '1 second'), clock_out_ip = p_ip
     where id = v_open;
  else
    raise exception 'bad_action';
  end if;

  return v_now;
end;
$$;

/* ------------------------------------------------------------------ */
/* 5) Leave requests from the VP                                        */
/* ------------------------------------------------------------------ */

create or replace function public.vp_request_leave(
  p_token_hash text,
  p_start date,
  p_end date,
  p_type text,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_work_days smallint[];
  v_days integer;
  v_new uuid;
begin
  v_id := public.vp_from_token(p_token_hash);
  if v_id is null then
    raise exception 'link_invalid';
  end if;

  if p_start is null or p_end is null or p_end < p_start then
    raise exception 'leave_bad_dates';
  end if;
  if p_end - p_start > 60 then
    raise exception 'leave_too_long';
  end if;
  if p_start < current_date - 14 or p_start > current_date + 365 then
    raise exception 'leave_out_of_range';
  end if;
  if p_type not in ('vacation', 'sick', 'emergency', 'other') then
    raise exception 'leave_bad_type';
  end if;

  if (select count(*) from public.leave_requests where vp_id = v_id and status = 'pending') >= 10 then
    raise exception 'leave_too_many';
  end if;

  if exists (
    select 1 from public.leave_requests
    where vp_id = v_id
      and status in ('pending', 'approved')
      and daterange(start_date, end_date, '[]') && daterange(p_start, p_end, '[]')
  ) then
    raise exception 'leave_overlap';
  end if;

  select work_days into v_work_days from public.vps where id = v_id;
  v_days := public.count_work_days(p_start, p_end, v_work_days);
  if v_days = 0 then
    raise exception 'leave_no_work_days';
  end if;

  insert into public.leave_requests (vp_id, start_date, end_date, days, leave_type, reason)
  values (v_id, p_start, p_end, v_days, p_type, nullif(left(trim(coalesce(p_reason, '')), 500), ''))
  returning id into v_new;

  return v_new;
end;
$$;

create or replace function public.vp_cancel_leave(p_token_hash text, p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  v_id := public.vp_from_token(p_token_hash);
  if v_id is null then
    raise exception 'link_invalid';
  end if;

  update public.leave_requests
     set status = 'cancelled'
   where id = p_request_id and vp_id = v_id and status = 'pending';

  if not found then
    raise exception 'leave_not_found';
  end if;
end;
$$;

/* ------------------------------------------------------------------ */
/* 6) Who may call what                                                 */
/* ------------------------------------------------------------------ */

revoke execute on function public.vp_portal_get(text, timestamptz) from public;
revoke execute on function public.vp_clock(text, text, inet) from public;
revoke execute on function public.vp_request_leave(text, date, date, text, text) from public;
revoke execute on function public.vp_cancel_leave(text, uuid) from public;

grant execute on function public.vp_portal_get(text, timestamptz) to anon, authenticated;
grant execute on function public.vp_clock(text, text, inet) to anon, authenticated;
grant execute on function public.vp_request_leave(text, date, date, text, text) to anon, authenticated;
grant execute on function public.vp_cancel_leave(text, uuid) to anon, authenticated;
