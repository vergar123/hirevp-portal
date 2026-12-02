-- Migration 6: archive (VPs + clients), full-time / part-time, per-VP time-off switch, new leave types with paid/unpaid,
-- leave credit periods + ledger (history survives every reset), delete requests, admin alerts, 24-hour auto clock-out.
-- Additive. Run AFTER migration 5. Replaces some functions from migrations 4 and 5 (same names; some gain parameters).

do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'vps' and column_name = 'archived_at') then
    raise exception 'Migration 6 is already applied (vps.archived_at exists). Nothing to do.';
  end if;
end $$;

/* ================================== columns ================================== */

alter table public.vps
  add column archived_at timestamptz,
  add column archived_by uuid references public.admin_profiles(id) on delete set null,
  add column employment_type text not null default 'full_time' check (employment_type in ('full_time', 'part_time')),
  add column hired_on date not null default current_date,
  add column time_off_enabled boolean not null default true;
update public.vps set hired_on = created_at::date;

alter table public.clients
  add column archived_at timestamptz,
  add column archived_by uuid references public.admin_profiles(id) on delete set null;

-- a clock-in that was never clocked out and was closed by the system at the 24-hour cap
alter table public.attendance_records add column no_clock_out boolean not null default false;
update public.attendance_records set no_clock_out = true where notes like 'Closed automatically at the next clock-in%';

-- paid / unpaid: 'client_choice' (Birthday) is decided by the client when approving
alter table public.leave_types
  add column pay_kind text not null default 'paid' check (pay_kind in ('paid', 'unpaid', 'client_choice'));

alter table public.leave_requests
  add column pay_kind text check (pay_kind in ('paid', 'unpaid')),
  add column delete_requested_at timestamptz,
  add column delete_request_note text check (delete_request_note is null or char_length(delete_request_note) <= 1000),
  add column deleted_at timestamptz,
  add column deleted_by uuid references public.admin_profiles(id) on delete set null,
  add column deleted_by_name text;
create index idx_leave_delete_requested on public.leave_requests (delete_requested_at) where delete_requested_at is not null and deleted_at is null;

/* ================================== leave types ================================== */

update public.leave_types set counts_against_balance = false, description = 'A company or public holiday. Does not use your time-off credits.' where name = 'Holiday Off';
update public.leave_types set description = 'Planned time off; uses your time-off credits.' where name = 'Vacation Leave';
update public.leave_types set description = 'Time off because you are unwell; uses your time-off credits.' where name = 'Sick Leave';
update public.leave_types set description = 'Urgent, unplanned time off; uses your time-off credits.' where name = 'Emergency Leave';
insert into public.leave_types (name, description, counts_against_balance, pay_kind, sort_order) values
  ('Maternity Leave', 'Does not use your time-off credits.', false, 'paid', 5),
  ('Paternity Leave', 'Does not use your time-off credits.', false, 'paid', 6),
  ('Bereavement Leave (Immediate Family)', 'Does not use your time-off credits.', false, 'paid', 7),
  ('Bereavement Leave (Other)', 'Does not use your time-off credits.', false, 'paid', 8),
  ('Birthday Leave', 'Your client chooses whether it is paid or unpaid when they approve it.', false, 'client_choice', 9),
  ('Unpaid Time Off', 'Unpaid. Does not use your time-off credits.', false, 'unpaid', 10);
update public.leave_types set sort_order = 1 where name = 'Vacation Leave';
update public.leave_types set sort_order = 2 where name = 'Sick Leave';
update public.leave_types set sort_order = 3 where name = 'Emergency Leave';
update public.leave_types set sort_order = 4 where name = 'Holiday Off';

-- existing requests: paid, except types that are unpaid; birthday (none yet) stays open
update public.leave_requests r set pay_kind = 'paid' from public.leave_types t where t.id = r.type_id and t.pay_kind = 'paid';
update public.leave_requests r set pay_kind = 'unpaid' from public.leave_types t where t.id = r.type_id and t.pay_kind = 'unpaid';

-- the overlap rule ignores deleted requests
create or replace function public.leave_no_overlap() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.deleted_at is null and new.status in ('pending', 'approved') and exists (
    select 1 from public.leave_requests o
     where o.vp_id = new.vp_id and o.id <> new.id and o.status in ('pending', 'approved') and o.deleted_at is null
       and daterange(o.start_date, o.end_date, '[]') && daterange(new.start_date, new.end_date, '[]')
  ) then
    raise exception 'these dates overlap another time-off request' using errcode = '23P01';
  end if;
  return new;
end $$;

/* ================== leave credits: periods (reset = close one, open the next) + ledger ================== */

create table public.leave_credit_periods (
  id uuid primary key default gen_random_uuid(),
  vp_id uuid not null references public.vps(id) on delete cascade,
  period_start date not null,
  period_end date,                       -- null = the current (open) period; otherwise the day the next one started
  closed_total int,                      -- snapshot when closed
  closed_used int,
  closed_at timestamptz,
  closed_by uuid references public.admin_profiles(id) on delete set null,
  closed_by_name text,
  reset_note text check (reset_note is null or char_length(reset_note) <= 1000),
  created_at timestamptz not null default now(),
  constraint period_dates_valid check (period_end is null or period_end > period_start)
);
create unique index one_open_credit_period on public.leave_credit_periods (vp_id) where period_end is null;
create index idx_credit_periods_vp on public.leave_credit_periods (vp_id, period_start desc);

create table public.leave_credit_entries (
  id uuid primary key default gen_random_uuid(),
  period_id uuid not null references public.leave_credit_periods(id) on delete cascade,
  vp_id uuid not null references public.vps(id) on delete cascade,
  days int not null check (days <> 0 and days between -366 and 366),
  reason text check (reason is null or char_length(reason) <= 300),
  created_by uuid references public.admin_profiles(id) on delete set null,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index idx_credit_entries_period on public.leave_credit_entries (period_id, created_at);

do $$
declare t text;
begin
  foreach t in array array['leave_credit_periods', 'leave_credit_entries']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('create policy "admins full access" on public.%I for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', t);
  end loop;
end $$;

-- one open period for every VP, starting on the hire date; the old yearly allowance (latest year) becomes its first credit entry
insert into public.leave_credit_periods (vp_id, period_start) select id, hired_on from public.vps;
insert into public.leave_credit_entries (period_id, vp_id, days, reason, created_by_name)
select p.id, p.vp_id, a.total_days, 'Imported from the yearly allowance (' || a.year || ')', 'System'
  from public.leave_credit_periods p
  join lateral (select * from public.vp_leave_allowances x where x.vp_id = p.vp_id order by x.year desc limit 1) a on true
 where a.total_days > 0;

-- every new VP starts with an open period
create function private.vp_new_credit_period() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.leave_credit_periods (vp_id, period_start) values (new.id, new.hired_on);
  return new;
end $$;
create trigger vps_new_credit_period after insert on public.vps for each row execute function private.vp_new_credit_period();

-- the credits and use of one period
create function private.period_numbers(p_period uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'total', coalesce((select sum(e.days) from public.leave_credit_entries e where e.period_id = p.id), 0)::int,
    'used', coalesce((select sum(r.days) from public.leave_requests r join public.leave_types t on t.id = r.type_id
                       where r.vp_id = p.vp_id and r.status = 'approved' and r.deleted_at is null and t.counts_against_balance
                         and r.start_date >= p.period_start and (p.period_end is null or r.start_date < p.period_end)), 0)::int,
    'pending', coalesce((select sum(r.days) from public.leave_requests r join public.leave_types t on t.id = r.type_id
                          where r.vp_id = p.vp_id and r.status = 'pending' and r.deleted_at is null and t.counts_against_balance
                            and r.start_date >= p.period_start and (p.period_end is null or r.start_date < p.period_end)), 0)::int)
    from public.leave_credit_periods p where p.id = p_period
$$;

/* ================== 24-hour cap: forgotten clock-outs are closed and marked ================== */

create function private.close_stale_sessions() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  -- a break that started after the cap never counted; a break open at the cap ends at the cap
  delete from public.attendance_breaks b using public.attendance_records r
   where b.attendance_id = r.id and r.clock_out_at is null and r.clock_in_at < now() - interval '24 hours'
     and b.started_at >= r.clock_in_at + interval '24 hours';
  update public.attendance_breaks b set ended_at = r.clock_in_at + interval '24 hours'
    from public.attendance_records r
   where b.attendance_id = r.id and r.clock_out_at is null and r.clock_in_at < now() - interval '24 hours' and b.ended_at is null;
  update public.attendance_records
     set clock_out_at = clock_in_at + interval '24 hours', no_clock_out = true,
         notes = trim(both ' ' from coalesce(notes || ' ', '') || 'Closed automatically after 24 hours (no clock-out was recorded).')
   where clock_out_at is null and clock_in_at < now() - interval '24 hours';
  get diagnostics n = row_count;
  return n;
end $$;

-- Admin pages and the optional cron call this
create function public.admin_close_stale_sessions() returns int
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return private.close_stale_sessions();
end $$;

/* ================== links stop working for archived VPs / clients ================== */

create or replace function private.vp_from_token(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_vp uuid; v_hash text;
begin
  if p_token is null or char_length(p_token) not between 20 and 200 then
    raise exception 'invalid link' using errcode = 'PT401';
  end if;
  v_hash := encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex');
  select t.vp_id into v_vp
    from public.access_tokens t join public.vps v on v.id = t.vp_id
   where t.token_hash = v_hash and t.vp_id is not null and t.revoked_at is null
     and (t.expires_at is null or t.expires_at > now()) and v.status = 'active' and v.archived_at is null;
  if v_vp is null then raise exception 'invalid link' using errcode = 'PT401'; end if;
  update public.access_tokens set last_used_at = now()
   where token_hash = v_hash and (last_used_at is null or last_used_at < now() - interval '1 minute');
  perform private.close_stale_sessions();
  return v_vp;
end $$;

create or replace function private.client_from_token(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_client uuid; v_hash text;
begin
  if p_token is null or char_length(p_token) not between 20 and 200 then
    raise exception 'invalid link' using errcode = 'PT401';
  end if;
  v_hash := encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex');
  select t.client_id into v_client
    from public.access_tokens t join public.clients c on c.id = t.client_id
   where t.token_hash = v_hash and t.client_id is not null and t.revoked_at is null
     and (t.expires_at is null or t.expires_at > now()) and c.status = 'active' and c.archived_at is null;
  if v_client is null then raise exception 'invalid link' using errcode = 'PT401'; end if;
  update public.access_tokens set last_used_at = now()
   where token_hash = v_hash and (last_used_at is null or last_used_at < now() - interval '1 minute');
  perform private.close_stale_sessions();
  return v_client;
end $$;

/* ================== leave overview: current credit period + history + pay labels ================== */

create or replace function private.leave_overview(p_vp uuid, p_admin boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_tz text; v_year int; v_cur public.leave_credit_periods; v_nums jsonb; v_enabled boolean;
begin
  select timezone, time_off_enabled into v_tz, v_enabled from public.vps where id = p_vp;
  v_year := extract(year from (now() at time zone v_tz))::int;
  select * into v_cur from public.leave_credit_periods where vp_id = p_vp and period_end is null;
  v_nums := case when v_cur.id is null then jsonb_build_object('total', 0, 'used', 0, 'pending', 0) else private.period_numbers(v_cur.id) end;
  return jsonb_build_object(
    'year', v_year, 'enabled', coalesce(v_enabled, true),
    'total', (v_nums ->> 'total')::int, 'used', (v_nums ->> 'used')::int, 'pending', (v_nums ->> 'pending')::int,
    'remaining', (v_nums ->> 'total')::int - (v_nums ->> 'used')::int,
    'period_start', v_cur.period_start,
    'requests', (select coalesce(jsonb_agg(x order by x.start_date desc, x.created_at desc), '[]'::jsonb) from (
        select r.id, r.vp_id, r.type_id, t.name as type_name, r.start_date, r.end_date, r.days, r.status, r.note,
               r.decision_note, r.decided_by_name, r.decided_at, r.created_at,
               r.pay_kind, case r.pay_kind when 'paid' then 'PTO' when 'unpaid' then 'UTO' else null end as pay_label,
               t.pay_kind = 'client_choice' as pay_by_client, t.counts_against_balance as uses_credits,
               r.delete_requested_at, r.delete_request_note,
               (select coalesce(jsonb_agg(
                  case when p_admin then jsonb_build_object('id', a.id, 'file_name', a.file_name, 'mime_type', a.mime_type, 'size_bytes', a.size_bytes, 'path', a.storage_path)
                       else jsonb_build_object('id', a.id, 'file_name', a.file_name, 'mime_type', a.mime_type, 'size_bytes', a.size_bytes) end
                  order by a.created_at), '[]'::jsonb) from public.leave_attachments a where a.request_id = r.id) as attachments
          from public.leave_requests r join public.leave_types t on t.id = r.type_id
         where r.vp_id = p_vp and r.deleted_at is null order by r.start_date desc, r.created_at desc limit 200) x)
  );
end $$;

-- every period of one VP (current + closed), with its credit entries and the requests that fall in it: the permanent record
create function public.admin_credit_history(p_vp_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'period_start', p.period_start, 'period_end', p.period_end, 'open', p.period_end is null,
      'closed_at', p.closed_at, 'closed_by_name', p.closed_by_name, 'reset_note', p.reset_note,
      'total', (private.period_numbers(p.id) ->> 'total')::int,
      'used', coalesce(p.closed_used, (private.period_numbers(p.id) ->> 'used')::int),
      'pending', (private.period_numbers(p.id) ->> 'pending')::int,
      'entries', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'days', e.days, 'reason', e.reason, 'by', e.created_by_name, 'at', e.created_at) order by e.created_at), '[]'::jsonb)
                    from public.leave_credit_entries e where e.period_id = p.id),
      'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'type_name', t.name, 'start_date', r.start_date, 'end_date', r.end_date,
                      'days', r.days, 'status', r.status, 'pay_kind', r.pay_kind, 'uses_credits', t.counts_against_balance,
                      'deleted_at', r.deleted_at, 'deleted_by_name', r.deleted_by_name) order by r.start_date desc), '[]'::jsonb)
                     from public.leave_requests r join public.leave_types t on t.id = r.type_id
                    where r.vp_id = p.vp_id and r.start_date >= p.period_start and (p.period_end is null or r.start_date < p.period_end))
    ) order by p.period_start desc), '[]'::jsonb)
    from public.leave_credit_periods p where p.vp_id = p_vp_id);
end $$;

/* ================== admin: credits (add / reset) ================== */

create function public.admin_add_leave_credits(p_vp_id uuid, p_days int, p_reason text) returns void
language plpgsql security invoker set search_path = '' as $$
declare v_period uuid; v_total int;
begin
  if p_days is null or p_days = 0 or p_days not between -366 and 366 then raise exception 'enter a number of days (not 0)' using errcode = '22023'; end if;
  select id into v_period from public.leave_credit_periods where vp_id = p_vp_id and period_end is null;
  if v_period is null then raise exception 'VP not found' using errcode = 'PT404'; end if;
  select coalesce(sum(days), 0) into v_total from public.leave_credit_entries where period_id = v_period;
  if v_total + p_days < 0 then raise exception 'the credits cannot go below 0' using errcode = '22023'; end if;
  insert into public.leave_credit_entries (period_id, vp_id, days, reason, created_by, created_by_name)
  values (v_period, p_vp_id, p_days, nullif(btrim(p_reason), ''), auth.uid(), (select full_name from public.admin_profiles where id = auth.uid()));
end $$;

-- the old "Adjust time off" form: set the CURRENT total (writes the difference to the ledger)
create or replace function public.admin_set_leave_allowance(p_vp_id uuid, p_year int, p_total int) returns void
language plpgsql security invoker set search_path = '' as $$
declare v_period uuid; v_total int;
begin
  if p_total is null or p_total not between 0 and 366 then raise exception 'the total must be between 0 and 366' using errcode = '22023'; end if;
  select id into v_period from public.leave_credit_periods where vp_id = p_vp_id and period_end is null;
  if v_period is null then raise exception 'VP not found' using errcode = 'PT404'; end if;
  select coalesce(sum(days), 0) into v_total from public.leave_credit_entries where period_id = v_period;
  if p_total <> v_total then
    insert into public.leave_credit_entries (period_id, vp_id, days, reason, created_by, created_by_name)
    values (v_period, p_vp_id, p_total - v_total, 'Total set to ' || p_total, auth.uid(), (select full_name from public.admin_profiles where id = auth.uid()));
  end if;
end $$;

-- RESET: closes the current period (its credits and use are saved forever) and opens a new one with 0 credits
create function public.admin_reset_leave_credits(p_vp_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_cur public.leave_credit_periods; v_nums jsonb; v_start date; v_new uuid;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into v_cur from public.leave_credit_periods where vp_id = p_vp_id and period_end is null for update;
  if not found then raise exception 'VP not found' using errcode = 'PT404'; end if;
  v_nums := private.period_numbers(v_cur.id);
  -- the new period starts on the 1-year anniversary when that has passed, otherwise today
  v_start := case when (v_cur.period_start + interval '1 year')::date <= current_date then (v_cur.period_start + interval '1 year')::date else current_date end;
  if v_start <= v_cur.period_start then v_start := v_cur.period_start + 1; end if;
  update public.leave_credit_periods
     set period_end = v_start, closed_total = (v_nums ->> 'total')::int, closed_used = (v_nums ->> 'used')::int,
         closed_at = now(), closed_by = auth.uid(), closed_by_name = (select full_name from public.admin_profiles where id = auth.uid()),
         reset_note = nullif(btrim(p_note), '')
   where id = v_cur.id;
  insert into public.leave_credit_periods (vp_id, period_start) values (p_vp_id, v_start) returning id into v_new;
  return jsonb_build_object('closed_period', v_cur.id, 'new_period', v_new, 'new_start', v_start, 'closed_total', v_nums -> 'total', 'closed_used', v_nums -> 'used');
end $$;

/* ================== admin: alerts (the notification menu) ================== */

create function public.admin_alerts() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  perform private.close_stale_sessions();
  return (select coalesce(jsonb_agg(a order by (a ->> 'sort')::int, a ->> 'when' desc), '[]'::jsonb) from (
    select jsonb_build_object('kind', 'delete_request', 'sort', 1, 'vp_id', v.id, 'vp_name', v.full_name, 'request_id', r.id,
             'title', v.full_name || ' asked to delete a leave',
             'body', t.name || ' · ' || to_char(r.start_date, 'Mon DD, YYYY') ||
                     case when r.end_date <> r.start_date then ' - ' || to_char(r.end_date, 'Mon DD, YYYY') else '' end ||
                     coalesce(' · "' || r.delete_request_note || '"', ''),
             'when', r.delete_requested_at) as a
      from public.leave_requests r join public.vps v on v.id = r.vp_id join public.leave_types t on t.id = r.type_id
     where r.delete_requested_at is not null and r.deleted_at is null and v.archived_at is null
    union all
    select jsonb_build_object('kind', 'reset_due', 'sort', 2, 'vp_id', v.id, 'vp_name', v.full_name,
             'title', v.full_name || ' reached 1 year: reset their time off',
             'body', 'Current period started ' || to_char(p.period_start, 'Mon DD, YYYY') || '.',
             'when', (p.period_start + interval '1 year')::date::text) as a
      from public.leave_credit_periods p join public.vps v on v.id = p.vp_id
     where p.period_end is null and v.archived_at is null and v.status = 'active' and (p.period_start + interval '1 year')::date <= current_date
    union all
    select jsonb_build_object('kind', 'credits_due', 'sort', 3, 'vp_id', v.id, 'vp_name', v.full_name,
             'title', v.full_name || case when (select count(*) from public.leave_credit_periods x where x.vp_id = v.id) = 1
                                          then ' reached 3 months: add time-off credits' else ': add time-off credits for the new period' end,
             'body', 'No credits yet in the current period (since ' || to_char(p.period_start, 'Mon DD, YYYY') || ').',
             'when', case when (select count(*) from public.leave_credit_periods x where x.vp_id = v.id) = 1
                          then (p.period_start + interval '3 months')::date::text else p.period_start::text end) as a
      from public.leave_credit_periods p join public.vps v on v.id = p.vp_id
     where p.period_end is null and v.archived_at is null and v.status = 'active'
       and not exists (select 1 from public.leave_credit_entries e where e.period_id = p.id)
       and ((select count(*) from public.leave_credit_periods x where x.vp_id = v.id) > 1 or (p.period_start + interval '3 months')::date <= current_date)
       and not ((p.period_start + interval '1 year')::date <= current_date)
  ) q);
end $$;

/* ================== delete a filed leave ================== */

create function private.notify_leave_removed(r public.leave_requests, p_title text, p_extra text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_type text; v_vp text; v_range text;
begin
  select name into v_type from public.leave_types where id = r.type_id;
  select full_name into v_vp from public.vps where id = r.vp_id;
  v_range := to_char(r.start_date, 'Mon DD, YYYY') || case when r.end_date <> r.start_date then ' - ' || to_char(r.end_date, 'Mon DD, YYYY') else '' end;
  insert into public.vp_notifications (vp_id, title, body) values (r.vp_id, p_title, v_type || ' · ' || v_range || coalesce(' · ' || p_extra, ''));
  if p_title = 'Time off removed' then
    insert into public.client_notifications (client_id, title, body)
    select a.client_id, 'Time off removed', v_vp || ' · ' || v_type || ' · ' || v_range
      from public.client_vp_assignments a join public.clients c on c.id = a.client_id
     where a.vp_id = r.vp_id and a.ended_at is null and c.archived_at is null;
  end if;
end $$;

-- the admin may delete any filed leave (pending, approved, denied); the row is kept for the record, hidden everywhere else
create function public.admin_delete_leave(p_request_id uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.leave_requests;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.leave_requests
     set deleted_at = now(), deleted_by = auth.uid(), deleted_by_name = (select full_name from public.admin_profiles where id = auth.uid()),
         delete_requested_at = null
   where id = p_request_id and deleted_at is null returning * into r;
  if not found then raise exception 'request not found' using errcode = 'PT404'; end if;
  perform private.notify_leave_removed(r, 'Time off removed', nullif(btrim(p_note), ''));
end $$;

-- the admin answers a VP's "request to delete": approve (= delete) or deny
create function public.admin_resolve_delete_request(p_request_id uuid, p_approve boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.leave_requests;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_approve then
    perform public.admin_delete_leave(p_request_id, p_note);
  else
    update public.leave_requests set delete_requested_at = null, delete_request_note = null
     where id = p_request_id and deleted_at is null and delete_requested_at is not null returning * into r;
    if not found then raise exception 'there is no delete request for this leave' using errcode = 'PT404'; end if;
    perform private.notify_leave_removed(r, 'Delete request denied', nullif(btrim(p_note), ''));
  end if;
end $$;

create function public.vp_request_delete_leave(p_token text, p_request_id uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token); v_id uuid;
begin
  update public.leave_requests set delete_requested_at = now(), delete_request_note = nullif(btrim(p_note), '')
   where id = p_request_id and vp_id = v and status = 'approved' and deleted_at is null and delete_requested_at is null
  returning id into v_id;
  if v_id is null then raise exception 'this leave cannot be deleted (it is not approved, or you already asked)' using errcode = 'PT409'; end if;
end $$;

-- VPs: cancel their own delete request
create function public.vp_cancel_delete_request(p_token text, p_request_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token); v_id uuid;
begin
  update public.leave_requests set delete_requested_at = null, delete_request_note = null
   where id = p_request_id and vp_id = v and deleted_at is null and delete_requested_at is not null returning id into v_id;
  if v_id is null then raise exception 'no delete request found' using errcode = 'PT404'; end if;
end $$;

/* ================== requesting and deciding leave (types, pay kind, per-VP switch) ================== */

drop function if exists public.vp_leave_overview(text);
create function public.vp_leave_overview(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token);
begin
  return private.leave_overview(v, false) || jsonb_build_object('types',
    (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'description', t.description,
              'uses_credits', t.counts_against_balance, 'pay_kind', t.pay_kind) order by t.sort_order, t.name), '[]'::jsonb)
       from public.leave_types t where t.is_active));
end $$;

create or replace function public.vp_request_leave(p_token text, p_type_id uuid, p_start date, p_end date, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token); v_days int; v_id uuid; v_name text; v_type text; v_pay text; v_enabled boolean;
begin
  select time_off_enabled, full_name into v_enabled, v_name from public.vps where id = v;
  if not v_enabled then raise exception 'time off is turned off for your account; please contact VP Care' using errcode = 'PT403'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'the end date must not be before the start date' using errcode = '22023'; end if;
  if p_start < current_date - 31 or p_end > current_date + 366 or p_end - p_start > 60 then raise exception 'those dates are out of range' using errcode = '22023'; end if;
  select name, case pay_kind when 'client_choice' then null else pay_kind end into v_type, v_pay from public.leave_types where id = p_type_id and is_active;
  if v_type is null then raise exception 'unknown type of time off' using errcode = '22023'; end if;
  v_days := private.count_leave_days(v, p_start, p_end);
  if v_days < 1 then raise exception 'there are no working days in that range' using errcode = '22023'; end if;
  insert into public.leave_requests (vp_id, type_id, start_date, end_date, days, note, pay_kind)
  values (v, p_type_id, p_start, p_end, v_days, nullif(btrim(p_note), ''), v_pay) returning id into v_id;

  insert into public.client_notifications (client_id, title, body)
  select a.client_id, 'Time off request',
         v_name || ' · ' || v_type || ' · ' || to_char(p_start, 'Mon DD, YYYY') ||
           case when p_end <> p_start then ' - ' || to_char(p_end, 'Mon DD, YYYY') else '' end
    from public.client_vp_assignments a join public.clients c on c.id = a.client_id
   where a.vp_id = v and a.ended_at is null and c.status = 'active' and c.archived_at is null;
  return jsonb_build_object('id', v_id, 'days', v_days);
end $$;

drop function if exists public.admin_decide_leave(uuid, boolean, text);
create function public.admin_decide_leave(p_request_id uuid, p_approve boolean, p_note text, p_pay_kind text default null) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare r public.leave_requests; v_type text; v_vp text; v_choice boolean; v_pay text;
begin
  select (t.pay_kind = 'client_choice') into v_choice from public.leave_requests q join public.leave_types t on t.id = q.type_id where q.id = p_request_id;
  if p_approve and coalesce(v_choice, false) then
    if p_pay_kind is null or p_pay_kind not in ('paid', 'unpaid') then raise exception 'choose Paid or Unpaid for a birthday leave' using errcode = '22023'; end if;
    v_pay := p_pay_kind;
  end if;
  update public.leave_requests
     set status = case when p_approve then 'approved' else 'denied' end, decided_by = auth.uid(), decided_at = now(),
         decided_by_name = (select full_name from public.admin_profiles where id = auth.uid()),
         decision_note = nullif(btrim(p_note), ''), pay_kind = coalesce(v_pay, pay_kind)
   where id = p_request_id and status = 'pending' and deleted_at is null returning * into r;
  if not found then raise exception 'request not found or already decided' using errcode = 'PT404'; end if;
  select name into v_type from public.leave_types where id = r.type_id;
  select full_name into v_vp from public.vps where id = r.vp_id;
  insert into public.vp_notifications (vp_id, title, body) values (
    r.vp_id, case when p_approve then 'Time off approved' else 'Time off denied' end,
    v_type || ' · ' || to_char(r.start_date, 'Mon DD, YYYY') ||
      case when r.end_date <> r.start_date then ' - ' || to_char(r.end_date, 'Mon DD, YYYY') else '' end ||
      case when v_pay is not null then ' · ' || case v_pay when 'paid' then 'Paid' else 'Unpaid' end else '' end ||
      coalesce(' · ' || r.decision_note, ''));
  insert into public.client_notifications (client_id, title, body)
  select a.client_id, case when p_approve then 'Time off approved' else 'Time off denied' end,
         v_vp || ' · ' || v_type || ' · ' || to_char(r.start_date, 'Mon DD, YYYY') ||
           case when r.end_date <> r.start_date then ' - ' || to_char(r.end_date, 'Mon DD, YYYY') else '' end || ' · by VP Care'
    from public.client_vp_assignments a where a.vp_id = r.vp_id and a.ended_at is null;
  return jsonb_build_object('id', r.id, 'vp_id', r.vp_id, 'status', r.status, 'type_name', v_type,
                            'start_date', r.start_date, 'end_date', r.end_date, 'days', r.days);
end $$;

drop function if exists public.client_decide_leave(text, uuid, boolean, text, text);
create function public.client_decide_leave(p_token text, p_request_id uuid, p_approve boolean, p_name text, p_note text, p_pay_kind text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c uuid := private.client_from_token(p_token); r public.leave_requests; v_name text := btrim(coalesce(p_name, '')); v_type text;
        v_choice boolean; v_pay text;
begin
  if char_length(v_name) < 1 or char_length(v_name) > 100 then raise exception 'enter your name (up to 100 characters)' using errcode = '22023'; end if;
  select (t.pay_kind = 'client_choice') into v_choice from public.leave_requests q join public.leave_types t on t.id = q.type_id where q.id = p_request_id;
  if p_approve and coalesce(v_choice, false) then
    if p_pay_kind is null or p_pay_kind not in ('paid', 'unpaid') then raise exception 'choose Paid or Unpaid for a birthday leave' using errcode = '22023'; end if;
    v_pay := p_pay_kind;
  end if;
  update public.leave_requests q
     set status = case when p_approve then 'approved' else 'denied' end, decided_at = now(),
         decided_by_client = c, decided_by_name = v_name, decision_note = nullif(btrim(p_note), ''), pay_kind = coalesce(v_pay, q.pay_kind)
   where q.id = p_request_id and q.status = 'pending' and q.deleted_at is null
     and exists (select 1 from public.client_vp_assignments a join public.vps v on v.id = a.vp_id
                  where a.client_id = c and a.vp_id = q.vp_id and a.ended_at is null and v.status = 'active' and v.archived_at is null)
  returning q.* into r;
  if not found then raise exception 'request not found or already decided' using errcode = 'PT404'; end if;
  select name into v_type from public.leave_types where id = r.type_id;
  insert into public.vp_notifications (vp_id, title, body) values (
    r.vp_id, case when p_approve then 'Time off approved' else 'Time off denied' end,
    v_type || ' · ' || to_char(r.start_date, 'Mon DD, YYYY') ||
      case when r.end_date <> r.start_date then ' - ' || to_char(r.end_date, 'Mon DD, YYYY') else '' end ||
      case when v_pay is not null then ' · ' || case v_pay when 'paid' then 'Paid' else 'Unpaid' end else '' end ||
      ' · by ' || v_name || coalesce(' · ' || r.decision_note, ''));
  return jsonb_build_object('id', r.id, 'vp_id', r.vp_id, 'status', r.status, 'type_name', v_type,
                            'start_date', r.start_date, 'end_date', r.end_date, 'days', r.days, 'decided_by_name', v_name);
end $$;

/* ================== clock-in: 24h cap + client chosen first ================== */

create or replace function public.vp_clock_in(p_token text, p_client_id uuid, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token); v_links int; v_client uuid; v_ip inet; v_row public.attendance_records;
begin
  perform private.close_stale_sessions();
  if exists (select 1 from public.attendance_records where vp_id = v and clock_out_at is null) then
    raise exception 'already clocked in' using errcode = 'PT409';
  end if;
  select count(*), min(a.client_id::text)::uuid into v_links, v_client
    from public.client_vp_assignments a join public.clients c on c.id = a.client_id
   where a.vp_id = v and a.ended_at is null and c.status = 'active' and c.archived_at is null;
  if p_client_id is not null then
    if not exists (select 1 from public.client_vp_assignments a join public.clients c on c.id = a.client_id
                    where a.vp_id = v and a.client_id = p_client_id and a.ended_at is null and c.archived_at is null) then
      raise exception 'that client is not assigned to you' using errcode = 'PT403';
    end if;
    v_client := p_client_id;
  elsif v_links > 1 then
    raise exception 'choose a client' using errcode = 'PT422';
  elsif v_links = 0 then
    v_client := null;
  end if;
  begin v_ip := nullif(p_ip, '')::inet; exception when others then v_ip := null; end;
  insert into public.attendance_records (vp_id, clock_in_at, clock_in_ip, client_id)
  values (v, now(), v_ip, v_client) returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'clock_in_at', v_row.clock_in_at, 'client_id', v_row.client_id);
end $$;

/* ================== what VPs and clients see (archived people and clients are hidden) ================== */

create or replace function public.vp_overview(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token);
begin
  return jsonb_build_object(
    'vp', (select jsonb_build_object('id', x.id, 'full_name', x.full_name, 'email', x.email, 'timezone', x.timezone,
             'photo_path', x.photo_path, 'work_days', x.work_days, 'shift_start', x.shift_start, 'shift_end', x.shift_end, 'created_at', x.created_at,
             'employment_type', x.employment_type, 'time_off_enabled', x.time_off_enabled)
            from public.vps x where x.id = v),
    'clients', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'company_name', c.company_name, 'contact_name', c.contact_name,
             'contact_email', c.contact_email, 'contact_phone', c.contact_phone, 'logo_path', c.logo_path, 'started_at', a.started_at)
             order by c.company_name), '[]'::jsonb)
            from public.client_vp_assignments a join public.clients c on c.id = a.client_id
           where a.vp_id = v and a.ended_at is null and c.status = 'active' and c.archived_at is null),
    'open_session', (select jsonb_build_object('id', r.id, 'clock_in_at', r.clock_in_at, 'client_id', r.client_id)
            from public.attendance_records r where r.vp_id = v and r.clock_out_at is null),
    'open_break', (select jsonb_build_object('started_at', b.started_at)
            from public.attendance_breaks b join public.attendance_records r on r.id = b.attendance_id
           where r.vp_id = v and b.ended_at is null),
    'unread', (select count(*) from public.vp_notifications where vp_id = v and read_at is null),
    'now', now()
  );
end $$;

create or replace function public.vp_sessions(p_token text, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'clock_in_at', s.clock_in_at, 'clock_out_at', s.clock_out_at,
                    'client_id', s.client_id, 'no_clock_out', s.no_clock_out) order by s.clock_in_at), '[]'::jsonb)
            from (select r.* from public.attendance_records r
                   where r.vp_id = v and (r.clock_out_at is null or (r.clock_in_at >= p_from and r.clock_in_at < p_to))
                   order by r.clock_in_at limit 2000) s);
end $$;

create or replace function public.client_overview(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c uuid := private.client_from_token(p_token);
begin
  return jsonb_build_object(
    'client', (select jsonb_build_object('id', x.id, 'company_name', x.company_name, 'contact_name', x.contact_name,
                 'contact_email', x.contact_email, 'contact_phone', x.contact_phone, 'logo_path', x.logo_path)
                 from public.clients x where x.id = c),
    'vps', (select coalesce(jsonb_agg(jsonb_build_object(
              'id', v.id, 'full_name', v.full_name, 'email', v.email, 'phone', v.phone, 'timezone', v.timezone, 'photo_path', v.photo_path,
              'work_days', v.work_days, 'shift_start', v.shift_start, 'shift_end', v.shift_end, 'created_at', v.created_at,
              'employment_type', v.employment_type,
              'hired_on', a.started_at,
              'open_session', (select jsonb_build_object('id', r.id, 'clock_in_at', r.clock_in_at)
                                 from public.attendance_records r
                                where r.vp_id = v.id and r.clock_out_at is null and (r.client_id = c or r.client_id is null)),
              'on_break', exists (select 1 from public.attendance_breaks b join public.attendance_records r on r.id = b.attendance_id
                                   where r.vp_id = v.id and b.ended_at is null and r.clock_out_at is null and (r.client_id = c or r.client_id is null))
            ) order by v.full_name), '[]'::jsonb)
            from public.client_vp_assignments a join public.vps v on v.id = a.vp_id
           where a.client_id = c and a.ended_at is null and v.status = 'active' and v.archived_at is null),
    'unread', (select count(*) from public.client_notifications where client_id = c and read_at is null),
    'now', now()
  );
end $$;

create or replace function public.client_sessions(p_token text, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c uuid := private.client_from_token(p_token);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('vp_id', s.vp_id, 'id', s.id, 'clock_in_at', s.clock_in_at, 'clock_out_at', s.clock_out_at,
                    'no_clock_out', s.no_clock_out) order by s.clock_in_at), '[]'::jsonb)
            from (select r.* from public.attendance_records r
                   where (r.client_id = c or r.client_id is null)
                     and exists (select 1 from public.client_vp_assignments a join public.vps v on v.id = a.vp_id
                                  where a.client_id = c and a.vp_id = r.vp_id and v.archived_at is null and a.started_at <= r.clock_in_at::date
                                    and (a.ended_at is null or a.ended_at >= r.clock_in_at::date))
                     and (r.clock_out_at is null or (r.clock_in_at >= p_from and r.clock_in_at < p_to))
                   order by r.clock_in_at limit 5000) s);
end $$;

create or replace function public.client_leave_overview(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c uuid := private.client_from_token(p_token);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('vp_id', v.id) || private.leave_overview_public(v.id) order by v.full_name), '[]'::jsonb)
            from public.client_vp_assignments a join public.vps v on v.id = a.vp_id
           where a.client_id = c and a.ended_at is null and v.status = 'active' and v.archived_at is null);
end $$;

/* ================== admin: VP create / update (new fields), archive, restore ================== */

drop function if exists public.create_vp_with_clients(text, text, text, text, smallint[], time, time, text, uuid[]);
create function public.create_vp_with_clients(
  p_full_name text, p_email text, p_phone text, p_timezone text, p_work_days smallint[],
  p_shift_start time, p_shift_end time, p_status text, p_client_ids uuid[],
  p_employment_type text default 'full_time', p_hired_on date default null, p_time_off_enabled boolean default true
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.vps (full_name, email, phone, timezone, work_days, shift_start, shift_end, status, employment_type, hired_on, time_off_enabled)
  values (p_full_name, p_email, p_phone, p_timezone, p_work_days, p_shift_start, p_shift_end, coalesce(p_status, 'active'),
          coalesce(p_employment_type, 'full_time'), coalesce(p_hired_on, current_date), coalesce(p_time_off_enabled, true))
  returning id into v_id;
  insert into public.client_vp_assignments (client_id, vp_id)
  select c.cid, v_id from (select distinct unnest(coalesce(p_client_ids, '{}'::uuid[])) as cid) c;
  return v_id;
end $$;

drop function if exists public.update_vp_with_clients(uuid, text, text, text, text, smallint[], time, time, text, uuid[]);
create function public.update_vp_with_clients(
  p_vp_id uuid, p_full_name text, p_email text, p_phone text, p_timezone text, p_work_days smallint[],
  p_shift_start time, p_shift_end time, p_status text, p_client_ids uuid[],
  p_employment_type text default null, p_hired_on date default null, p_time_off_enabled boolean default null
) returns void language plpgsql security invoker set search_path = '' as $$
declare v_ids uuid[] := coalesce(p_client_ids, '{}'::uuid[]);
begin
  update public.vps set full_name = p_full_name, email = p_email, phone = p_phone, timezone = p_timezone,
         work_days = p_work_days, shift_start = p_shift_start, shift_end = p_shift_end, status = coalesce(p_status, status),
         employment_type = coalesce(p_employment_type, employment_type), hired_on = coalesce(p_hired_on, hired_on),
         time_off_enabled = coalesce(p_time_off_enabled, time_off_enabled)
   where id = p_vp_id;
  if not found then raise exception 'VP not found' using errcode = 'PT404'; end if;
  -- a corrected hire date moves the FIRST credit period (never one that was already reset)
  if p_hired_on is not null and (select count(*) from public.leave_credit_periods where vp_id = p_vp_id) = 1 then
    update public.leave_credit_periods set period_start = p_hired_on where vp_id = p_vp_id and period_end is null;
  end if;
  update public.client_vp_assignments set ended_at = current_date
   where vp_id = p_vp_id and ended_at is null and not (client_id = any (v_ids));
  insert into public.client_vp_assignments (client_id, vp_id)
  select x.cid, p_vp_id from (select distinct unnest(v_ids) as cid) x
   where not exists (select 1 from public.client_vp_assignments a where a.vp_id = p_vp_id and a.client_id = x.cid and a.ended_at is null);
end $$;

create function public.admin_set_archived(p_kind text, p_id uuid, p_archived boolean) returns void
language plpgsql security invoker set search_path = '' as $$
declare n int;
begin
  if p_kind = 'vp' then
    update public.vps set archived_at = case when p_archived then now() else null end,
           archived_by = case when p_archived then auth.uid() else null end
     where id = p_id and (archived_at is null) = p_archived;
  elsif p_kind = 'client' then
    update public.clients set archived_at = case when p_archived then now() else null end,
           archived_by = case when p_archived then auth.uid() else null end
     where id = p_id and (archived_at is null) = p_archived;
  else
    raise exception 'unknown kind' using errcode = '22023';
  end if;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'not found (or already in that state)' using errcode = 'PT404'; end if;
end $$;

/* ================== who may call what ================== */

do $$
declare f text;
begin
  foreach f in array array[
    'vp_request_delete_leave(text,uuid,text)', 'vp_cancel_delete_request(text,uuid)', 'vp_leave_overview(text)',
    'client_decide_leave(text,uuid,boolean,text,text,text)'
  ] loop
    execute format('revoke execute on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
  foreach f in array array[
    'admin_close_stale_sessions()', 'admin_credit_history(uuid)', 'admin_add_leave_credits(uuid,int,text)', 'admin_reset_leave_credits(uuid,text)',
    'admin_alerts()', 'admin_delete_leave(uuid,text)', 'admin_resolve_delete_request(uuid,boolean,text)',
    'admin_decide_leave(uuid,boolean,text,text)', 'admin_set_archived(text,uuid,boolean)',
    'create_vp_with_clients(text,text,text,text,smallint[],time,time,text,uuid[],text,date,boolean)',
    'update_vp_with_clients(uuid,text,text,text,text,smallint[],time,time,text,uuid[],text,date,boolean)',
    'admin_set_leave_allowance(uuid,int,int)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
