-- Migrations 3 and 4 in ONE file, for the Supabase SQL Editor (use this if 'supabase db push' still fails).
-- Run it ONCE. If migration 3 was already applied, run only migration-4 instead.

-- Everything the admin screens need that the database doesn't have yet.
-- Additive only: no existing column, table or policy is changed or removed.

-- 1) VPs: phone (for the WhatsApp follow-up) and shift schedule (for late / not-clocked-in detection)
alter table public.vps
  add column phone text,
  add column work_days smallint[] not null default '{1,2,3,4,5}',
  add column shift_start time,
  add column shift_end time,
  -- International format only, digits after the +, no spaces: +639171234567
  add constraint vps_phone_e164 check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
  add constraint vps_work_days_valid check (work_days <@ array[1,2,3,4,5,6,7]::smallint[]),
  add constraint vps_shift_both_or_neither check ((shift_start is null) = (shift_end is null)),
  add constraint vps_shift_not_zero_length check (shift_start is null or shift_start <> shift_end);

comment on column public.vps.shift_start is
  'Wall-clock shift start in the VP''s own timezone (vps.timezone). If shift_end is earlier, the shift crosses midnight.';
comment on column public.vps.work_days is
  'ISO weekdays (1=Mon .. 7=Sun) on which a shift STARTS, in the VP''s own timezone.';

-- 2) Clients: contact phone
alter table public.clients
  add column contact_phone text,
  add constraint clients_contact_phone_len check (contact_phone is null or char_length(contact_phone) <= 40);

-- 3) Assignments: no duplicate active link between the same client and VP, and sane dates
create unique index one_active_assignment_per_pair
  on public.client_vp_assignments (client_id, vp_id) where ended_at is null;

alter table public.client_vp_assignments
  add constraint assignment_dates_valid check (ended_at is null or ended_at >= started_at);

-- 4) Create a client together with its VPs in ONE step (the "Add new client" window).
--    security invoker: runs as the logged-in admin, so row-level security still applies.
create function public.create_client_with_vps(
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
create function public.update_client_with_vps(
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


-- Migration 4: the VP dashboard, breaks, notifications, time off, file paths and admin tools.
-- Additive only: nothing that exists is changed or removed. Run AFTER migration 3.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

/* ============================== columns on existing tables ============================== */

alter table public.vps add column photo_path text;
alter table public.clients add column logo_path text;
-- which client the VP chose when clocking in (null = none or older records)
alter table public.attendance_records add column client_id uuid references public.clients(id) on delete set null;
-- an encrypted copy of the link, so admins can copy it again later (validation only ever uses token_hash)
alter table public.access_tokens add column token_enc text;

-- at most ONE live link per VP
create unique index one_active_vp_token on public.access_tokens (vp_id) where vp_id is not null and revoked_at is null;

/* ================================== new tables ================================== */

create table public.attendance_breaks (
  id uuid primary key default gen_random_uuid(),
  attendance_id uuid not null references public.attendance_records(id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  constraint break_end_after_start check (ended_at is null or ended_at > started_at)
);
create unique index one_open_break_per_session on public.attendance_breaks (attendance_id) where ended_at is null;
create index idx_breaks_attendance on public.attendance_breaks (attendance_id);

create table public.vp_notifications (
  id uuid primary key default gen_random_uuid(),
  vp_id uuid not null references public.vps(id) on delete cascade,
  title text not null check (char_length(title) <= 200),
  body text check (body is null or char_length(body) <= 1000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index idx_notifications_vp on public.vp_notifications (vp_id, created_at desc);

create table public.leave_types (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) <= 80),
  description text,
  counts_against_balance boolean not null default true,
  is_active boolean not null default true,
  sort_order int not null default 0
);
insert into public.leave_types (name, description, counts_against_balance, sort_order) values
  ('Vacation Leave', 'Planned time off; counts against your vacation balance.', true, 1),
  ('Holiday Off', 'A company or public holiday.', true, 2),
  ('Sick Leave', 'Time off because you are unwell.', true, 3),
  ('Emergency Leave', 'Urgent, unplanned time off.', true, 4);

create table public.vp_leave_allowances (
  vp_id uuid not null references public.vps(id) on delete cascade,
  year int not null check (year between 2000 and 2100),
  total_days int not null check (total_days between 0 and 366),
  primary key (vp_id, year)
);

create table public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  vp_id uuid not null references public.vps(id) on delete cascade,
  type_id uuid not null references public.leave_types(id),
  start_date date not null,
  end_date date not null,
  days int not null check (days > 0),
  note text check (note is null or char_length(note) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied', 'cancelled')),
  decided_by uuid references public.admin_profiles(id) on delete set null,
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 1000),
  created_at timestamptz not null default now(),
  constraint leave_dates_valid check (end_date >= start_date and end_date - start_date <= 60),
  constraint leave_decided_consistent check ((status in ('approved', 'denied')) = (decided_at is not null))
);
create index idx_leave_vp on public.leave_requests (vp_id, start_date desc);
create index idx_leave_pending on public.leave_requests (created_at) where status = 'pending';

create table public.leave_attachments (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.leave_requests(id) on delete cascade,
  storage_path text not null unique check (char_length(storage_path) <= 300),
  file_name text not null check (char_length(file_name) <= 200),
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  size_bytes int not null check (size_bytes between 1 and 10485760),
  created_at timestamptz not null default now()
);
create index idx_leave_attach_request on public.leave_attachments (request_id);

-- no two pending/approved requests for the same VP may overlap
create function public.leave_no_overlap() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status in ('pending', 'approved') and exists (
    select 1 from public.leave_requests o
     where o.vp_id = new.vp_id and o.id <> new.id and o.status in ('pending', 'approved')
       and daterange(o.start_date, o.end_date, '[]') && daterange(new.start_date, new.end_date, '[]')
  ) then
    raise exception 'these dates overlap another time-off request' using errcode = '23P01';
  end if;
  return new;
end $$;
create trigger leave_requests_no_overlap before insert or update on public.leave_requests
  for each row execute function public.leave_no_overlap();

-- at most 5 attachments per request
create function public.leave_attachment_limit() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.leave_attachments where request_id = new.request_id) >= 5 then
    raise exception 'a request can have at most 5 attachments' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger leave_attachments_limit before insert on public.leave_attachments
  for each row execute function public.leave_attachment_limit();

/* ===================== row-level security: admins only, nothing for the public key ===================== */

do $$
declare t text;
begin
  foreach t in array array['attendance_breaks', 'vp_notifications', 'leave_types', 'vp_leave_allowances', 'leave_requests', 'leave_attachments']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('create policy "admins full access" on public.%I for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', t);
  end loop;
end $$;

/* ====================== private helpers (not reachable through the API) ====================== */

-- link -> VP id. The only door for VPs: a 256-bit random link, compared by its SHA-256 hash.
create function private.vp_from_token(p_token text) returns uuid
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
     and (t.expires_at is null or t.expires_at > now()) and v.status = 'active';
  if v_vp is null then raise exception 'invalid link' using errcode = 'PT401'; end if;
  update public.access_tokens set last_used_at = now()
   where token_hash = v_hash and (last_used_at is null or last_used_at < now() - interval '1 minute');
  return v_vp;
end $$;

-- working days (per the VP's own work_days) between two dates, inclusive
create function private.count_leave_days(p_vp uuid, p_start date, p_end date) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int
    from public.vps v, generate_series(p_start::timestamp, p_end::timestamp, interval '1 day') d
   where v.id = p_vp and extract(isodow from d)::smallint = any (v.work_days)
$$;

-- balance + requests for one VP (this calendar year in the VP's own time zone)
create function private.leave_overview(p_vp uuid, p_admin boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_tz text; v_year int; v_total int; v_used int; v_pending int;
begin
  select timezone into v_tz from public.vps where id = p_vp;
  v_year := extract(year from (now() at time zone v_tz))::int;
  select total_days into v_total from public.vp_leave_allowances where vp_id = p_vp and year = v_year;
  v_total := coalesce(v_total, 0);
  select coalesce(sum(r.days) filter (where r.status = 'approved' and t.counts_against_balance), 0)::int,
         coalesce(sum(r.days) filter (where r.status = 'pending' and t.counts_against_balance), 0)::int
    into v_used, v_pending
    from public.leave_requests r join public.leave_types t on t.id = r.type_id
   where r.vp_id = p_vp and extract(year from r.start_date) = v_year;
  return jsonb_build_object(
    'year', v_year, 'total', v_total, 'used', v_used, 'pending', v_pending, 'remaining', v_total - v_used,
    'requests', (select coalesce(jsonb_agg(x order by x.start_date desc, x.created_at desc), '[]'::jsonb) from (
        select r.id, r.vp_id, r.type_id, t.name as type_name, r.start_date, r.end_date, r.days, r.status, r.note,
               r.decision_note, r.decided_at, r.created_at,
               (select coalesce(jsonb_agg(
                  case when p_admin then jsonb_build_object('id', a.id, 'file_name', a.file_name, 'mime_type', a.mime_type, 'size_bytes', a.size_bytes, 'path', a.storage_path)
                       else jsonb_build_object('id', a.id, 'file_name', a.file_name, 'mime_type', a.mime_type, 'size_bytes', a.size_bytes) end
                  order by a.created_at), '[]'::jsonb) from public.leave_attachments a where a.request_id = r.id) as attachments
          from public.leave_requests r join public.leave_types t on t.id = r.type_id
         where r.vp_id = p_vp order by r.start_date desc, r.created_at desc limit 50) x)
  );
end $$;

/* ============================ what a VP can do with their link ============================ */

create function public.vp_overview(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token);
begin
  return jsonb_build_object(
    'vp', (select jsonb_build_object('id', x.id, 'full_name', x.full_name, 'email', x.email, 'timezone', x.timezone,
             'photo_path', x.photo_path, 'work_days', x.work_days, 'shift_start', x.shift_start, 'shift_end', x.shift_end, 'created_at', x.created_at)
            from public.vps x where x.id = v),
    'clients', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'company_name', c.company_name, 'contact_name', c.contact_name,
             'contact_email', c.contact_email, 'contact_phone', c.contact_phone, 'logo_path', c.logo_path, 'started_at', a.started_at)
             order by c.company_name), '[]'::jsonb)
            from public.client_vp_assignments a join public.clients c on c.id = a.client_id
           where a.vp_id = v and a.ended_at is null and c.status = 'active'),
    'open_session', (select jsonb_build_object('id', r.id, 'clock_in_at', r.clock_in_at, 'client_id', r.client_id)
            from public.attendance_records r where r.vp_id = v and r.clock_out_at is null),
    'open_break', (select jsonb_build_object('started_at', b.started_at)
            from public.attendance_breaks b join public.attendance_records r on r.id = b.attendance_id
           where r.vp_id = v and b.ended_at is null),
    'unread', (select count(*) from public.vp_notifications where vp_id = v and read_at is null),
    'now', now()
  );
end $$;

create function public.vp_sessions(p_token text, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'clock_in_at', s.clock_in_at, 'clock_out_at', s.clock_out_at, 'client_id', s.client_id) order by s.clock_in_at), '[]'::jsonb)
            from (select r.* from public.attendance_records r
                   where r.vp_id = v and (r.clock_out_at is null or (r.clock_in_at >= p_from and r.clock_in_at < p_to))
                   order by r.clock_in_at limit 2000) s);
end $$;

create function public.vp_clock_in(p_token text, p_client_id uuid, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token); v_links int; v_client uuid; v_ip inet; v_row public.attendance_records;
begin
  -- an old forgotten session is closed (12h 1min after it started, so it stays flagged "no clock-out")
  update public.attendance_records
     set clock_out_at = clock_in_at + interval '12 hours 1 minute',
         notes = trim(both ' ' from coalesce(notes || ' ', '') || 'Closed automatically at the next clock-in (no clock-out was recorded).')
   where vp_id = v and clock_out_at is null and clock_in_at < now() - interval '12 hours';
  if exists (select 1 from public.attendance_records where vp_id = v and clock_out_at is null) then
    raise exception 'already clocked in' using errcode = 'PT409';
  end if;
  select count(*), min(a.client_id::text)::uuid into v_links, v_client
    from public.client_vp_assignments a join public.clients c on c.id = a.client_id
   where a.vp_id = v and a.ended_at is null and c.status = 'active';
  if p_client_id is not null then
    if not exists (select 1 from public.client_vp_assignments a where a.vp_id = v and a.client_id = p_client_id and a.ended_at is null) then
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

create function public.vp_clock_out(p_token text, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token); v_row public.attendance_records; v_ip inet;
begin
  select * into v_row from public.attendance_records where vp_id = v and clock_out_at is null for update;
  if not found then raise exception 'you are not clocked in' using errcode = 'PT409'; end if;
  begin v_ip := nullif(p_ip, '')::inet; exception when others then v_ip := null; end;
  update public.attendance_breaks set ended_at = greatest(now(), started_at + interval '1 millisecond')
   where attendance_id = v_row.id and ended_at is null;
  update public.attendance_records set clock_out_at = greatest(now(), clock_in_at + interval '1 millisecond'), clock_out_ip = v_ip
   where id = v_row.id returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'clock_out_at', v_row.clock_out_at);
end $$;

create function public.vp_break_start(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token); v_sess uuid; v_started timestamptz;
begin
  select id into v_sess from public.attendance_records where vp_id = v and clock_out_at is null;
  if v_sess is null then raise exception 'you are not clocked in' using errcode = 'PT409'; end if;
  if exists (select 1 from public.attendance_breaks where attendance_id = v_sess and ended_at is null) then
    raise exception 'you are already on a break' using errcode = 'PT409';
  end if;
  insert into public.attendance_breaks (attendance_id) values (v_sess) returning started_at into v_started;
  return jsonb_build_object('started_at', v_started);
end $$;

create function public.vp_break_end(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token); v_id uuid;
begin
  update public.attendance_breaks b set ended_at = greatest(now(), b.started_at + interval '1 millisecond')
    from public.attendance_records r
   where b.attendance_id = r.id and r.vp_id = v and r.clock_out_at is null and b.ended_at is null
  returning b.id into v_id;
  if v_id is null then raise exception 'you are not on a break' using errcode = 'PT409'; end if;
  return jsonb_build_object('ok', true);
end $$;

create function public.vp_notifications(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'title', n.title, 'body', n.body, 'created_at', n.created_at, 'read', n.read_at is not null) order by n.created_at desc), '[]'::jsonb)
            from (select * from public.vp_notifications where vp_id = v order by created_at desc limit 20) n);
end $$;

create function public.vp_mark_notifications_read(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token);
begin
  update public.vp_notifications set read_at = now() where vp_id = v and read_at is null;
end $$;

create function public.vp_leave_overview(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token);
begin
  return private.leave_overview(v, false) || jsonb_build_object('types',
    (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'description', t.description) order by t.sort_order, t.name), '[]'::jsonb)
       from public.leave_types t where t.is_active));
end $$;

create function public.vp_request_leave(p_token text, p_type_id uuid, p_start date, p_end date, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token); v_days int; v_id uuid;
begin
  if p_start is null or p_end is null or p_end < p_start then raise exception 'the end date must not be before the start date' using errcode = '22023'; end if;
  if p_start < current_date - 31 or p_end > current_date + 366 or p_end - p_start > 60 then raise exception 'those dates are out of range' using errcode = '22023'; end if;
  if not exists (select 1 from public.leave_types where id = p_type_id and is_active) then raise exception 'unknown type of time off' using errcode = '22023'; end if;
  v_days := private.count_leave_days(v, p_start, p_end);
  if v_days < 1 then raise exception 'there are no working days in that range' using errcode = '22023'; end if;
  insert into public.leave_requests (vp_id, type_id, start_date, end_date, days, note)
  values (v, p_type_id, p_start, p_end, v_days, nullif(btrim(p_note), '')) returning id into v_id;
  return jsonb_build_object('id', v_id, 'days', v_days);
end $$;

create function public.vp_cancel_leave(p_token text, p_request_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token); v_id uuid;
begin
  update public.leave_requests set status = 'cancelled' where id = p_request_id and vp_id = v and status = 'pending' returning id into v_id;
  if v_id is null then raise exception 'request not found or already decided' using errcode = 'PT404'; end if;
end $$;

create function public.vp_add_leave_attachment(p_token text, p_request_id uuid, p_path text, p_name text, p_mime text, p_size int) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token);
begin
  if not exists (select 1 from public.leave_requests where id = p_request_id and vp_id = v and status = 'pending') then
    raise exception 'request not found or already decided' using errcode = 'PT404';
  end if;
  insert into public.leave_attachments (request_id, storage_path, file_name, mime_type, size_bytes) values (p_request_id, p_path, p_name, p_mime, p_size);
end $$;

/* ================================ admin: VPs and links ================================ */

create function public.create_vp_with_clients(
  p_full_name text, p_email text, p_phone text, p_timezone text, p_work_days smallint[],
  p_shift_start time, p_shift_end time, p_status text, p_client_ids uuid[]
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.vps (full_name, email, phone, timezone, work_days, shift_start, shift_end, status)
  values (p_full_name, p_email, p_phone, p_timezone, p_work_days, p_shift_start, p_shift_end, coalesce(p_status, 'active'))
  returning id into v_id;
  insert into public.client_vp_assignments (client_id, vp_id)
  select c.cid, v_id from (select distinct unnest(coalesce(p_client_ids, '{}'::uuid[])) as cid) c;
  return v_id;
end $$;

create function public.update_vp_with_clients(
  p_vp_id uuid, p_full_name text, p_email text, p_phone text, p_timezone text, p_work_days smallint[],
  p_shift_start time, p_shift_end time, p_status text, p_client_ids uuid[]
) returns void language plpgsql security invoker set search_path = '' as $$
declare v_ids uuid[] := coalesce(p_client_ids, '{}'::uuid[]);
begin
  update public.vps set full_name = p_full_name, email = p_email, phone = p_phone, timezone = p_timezone,
         work_days = p_work_days, shift_start = p_shift_start, shift_end = p_shift_end, status = coalesce(p_status, status)
   where id = p_vp_id;
  if not found then raise exception 'VP not found' using errcode = 'PT404'; end if;
  update public.client_vp_assignments set ended_at = current_date
   where vp_id = p_vp_id and ended_at is null and not (client_id = any (v_ids));
  insert into public.client_vp_assignments (client_id, vp_id)
  select x.cid, p_vp_id from (select distinct unnest(v_ids) as cid) x
   where not exists (select 1 from public.client_vp_assignments a where a.vp_id = p_vp_id and a.client_id = x.cid and a.ended_at is null);
end $$;

-- a new link replaces the old one (the old one stops working immediately)
create function public.admin_issue_vp_token(p_vp_id uuid, p_token_hash text, p_token_enc text) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  update public.access_tokens set revoked_at = now() where vp_id = p_vp_id and revoked_at is null;
  insert into public.access_tokens (token_hash, token_enc, vp_id, created_by)
  values (p_token_hash, p_token_enc, p_vp_id, auth.uid()) returning id into v_id;
  return v_id;
end $$;

create function public.admin_revoke_vp_token(p_vp_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  update public.access_tokens set revoked_at = now() where vp_id = p_vp_id and revoked_at is null;
end $$;

/* ================================ admin: time off ================================ */

create function public.admin_leave_overview(p_vp_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return private.leave_overview(p_vp_id, true);
end $$;

create function public.admin_decide_leave(p_request_id uuid, p_approve boolean, p_note text) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare r public.leave_requests; v_type text;
begin
  update public.leave_requests
     set status = case when p_approve then 'approved' else 'denied' end, decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(btrim(p_note), '')
   where id = p_request_id and status = 'pending' returning * into r;
  if not found then raise exception 'request not found or already decided' using errcode = 'PT404'; end if;
  select name into v_type from public.leave_types where id = r.type_id;
  insert into public.vp_notifications (vp_id, title, body) values (
    r.vp_id, case when p_approve then 'Time off approved' else 'Time off denied' end,
    v_type || ' · ' || to_char(r.start_date, 'Mon DD, YYYY') ||
      case when r.end_date <> r.start_date then ' - ' || to_char(r.end_date, 'Mon DD, YYYY') else '' end ||
      coalesce(' · ' || r.decision_note, ''));
  return jsonb_build_object('id', r.id, 'vp_id', r.vp_id, 'status', r.status, 'type_name', v_type,
                            'start_date', r.start_date, 'end_date', r.end_date, 'days', r.days);
end $$;

create function public.admin_set_leave_allowance(p_vp_id uuid, p_year int, p_total int) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.vp_leave_allowances (vp_id, year, total_days) values (p_vp_id, p_year, p_total)
  on conflict (vp_id, year) do update set total_days = excluded.total_days;
end $$;

/* ================================ admin: other admins ================================ */

create function private.is_super_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_profiles where id = (select auth.uid()) and role = 'super_admin')
$$;

-- the person must already exist in Supabase Auth (Authentication > Users > Invite user)
create function public.admin_add_admin(p_email text, p_full_name text, p_role text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.is_super_admin() then raise exception 'only a super admin can add admins' using errcode = '42501'; end if;
  if p_role not in ('admin', 'super_admin') then raise exception 'invalid role' using errcode = '22023'; end if;
  select id into v_id from auth.users where lower(email) = lower(btrim(p_email));
  if v_id is null then raise exception 'no account with that email yet: invite them in Supabase Authentication first' using errcode = 'PT404'; end if;
  insert into public.admin_profiles (id, full_name, email, role) values (v_id, btrim(p_full_name), lower(btrim(p_email)), p_role)
  on conflict (id) do update set full_name = excluded.full_name, role = excluded.role;
  return v_id;
end $$;

create function public.admin_set_admin_role(p_id uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then raise exception 'only a super admin can change roles' using errcode = '42501'; end if;
  if p_role not in ('admin', 'super_admin') then raise exception 'invalid role' using errcode = '22023'; end if;
  if p_role = 'admin' and (select count(*) from public.admin_profiles where role = 'super_admin' and id <> p_id) = 0 then
    raise exception 'there must always be at least one super admin' using errcode = '23514';
  end if;
  update public.admin_profiles set role = p_role where id = p_id;
end $$;

create function public.admin_remove_admin(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then raise exception 'only a super admin can remove admins' using errcode = '42501'; end if;
  if p_id = (select auth.uid()) then raise exception 'you cannot remove yourself' using errcode = '23514'; end if;
  if (select role from public.admin_profiles where id = p_id) = 'super_admin'
     and (select count(*) from public.admin_profiles where role = 'super_admin' and id <> p_id) = 0 then
    raise exception 'there must always be at least one super admin' using errcode = '23514';
  end if;
  delete from public.admin_profiles where id = p_id;
end $$;

/* ============================== who may call what ============================== */

do $$
declare f text;
begin
  -- VP functions: callable with the public key, protected by the secret link they require
  foreach f in array array[
    'vp_overview(text)', 'vp_sessions(text,timestamptz,timestamptz)', 'vp_clock_in(text,uuid,text)', 'vp_clock_out(text,text)',
    'vp_break_start(text)', 'vp_break_end(text)', 'vp_notifications(text)', 'vp_mark_notifications_read(text)',
    'vp_leave_overview(text)', 'vp_request_leave(text,uuid,date,date,text)', 'vp_cancel_leave(text,uuid)',
    'vp_add_leave_attachment(text,uuid,text,text,text,int)'
  ] loop
    execute format('revoke execute on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
  -- admin functions: logged-in users only (and each one checks is_admin / RLS itself)
  foreach f in array array[
    'create_vp_with_clients(text,text,text,text,smallint[],time,time,text,uuid[])',
    'update_vp_with_clients(uuid,text,text,text,text,smallint[],time,time,text,uuid[])',
    'admin_issue_vp_token(uuid,text,text)', 'admin_revoke_vp_token(uuid)', 'admin_leave_overview(uuid)',
    'admin_decide_leave(uuid,boolean,text)', 'admin_set_leave_allowance(uuid,int,int)',
    'admin_add_admin(text,text,text)', 'admin_set_admin_role(uuid,text)', 'admin_remove_admin(uuid)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
