-- Migration 5: the CLIENT dashboard (private link), clients deciding time off, and client notifications.
-- Additive only. Run AFTER migration 4. Replaces three functions from migration 4 with the same signatures
-- (vp_request_leave, admin_decide_leave, private.leave_overview) so they also feed the client side.

/* ================================== columns and tables ================================== */

-- Stop clearly if this was already run
do $$
begin
  if to_regclass('public.client_notifications') is not null then
    raise exception 'Migration 5 is already applied (the table client_notifications exists). Nothing to do.';
  end if;
end $$;

-- who decided a request: an admin (decided_by) or someone at a client (the name they typed)
alter table public.leave_requests
  add column decided_by_client uuid references public.clients(id) on delete set null,
  add column decided_by_name text check (decided_by_name is null or char_length(decided_by_name) <= 100);

-- at most ONE live link per client
create unique index one_active_client_token on public.access_tokens (client_id) where client_id is not null and revoked_at is null;

create table public.client_notifications (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  title text not null check (char_length(title) <= 200),
  body text check (body is null or char_length(body) <= 1000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index idx_client_notifications on public.client_notifications (client_id, created_at desc);
alter table public.client_notifications enable row level security;
revoke all on public.client_notifications from anon;
create policy "admins full access" on public.client_notifications for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

/* ================================ private helpers ================================ */

-- client link -> client id (same rules as a VP link; a paused client's link stops working)
create function private.client_from_token(p_token text) returns uuid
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
     and (t.expires_at is null or t.expires_at > now()) and c.status = 'active';
  if v_client is null then raise exception 'invalid link' using errcode = 'PT401'; end if;
  update public.access_tokens set last_used_at = now()
   where token_hash = v_hash and (last_used_at is null or last_used_at < now() - interval '1 minute');
  return v_client;
end $$;

-- the same overview as before, plus WHO decided
create or replace function private.leave_overview(p_vp uuid, p_admin boolean) returns jsonb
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
               r.decision_note, r.decided_by_name, r.decided_at, r.created_at,
               (select coalesce(jsonb_agg(
                  case when p_admin then jsonb_build_object('id', a.id, 'file_name', a.file_name, 'mime_type', a.mime_type, 'size_bytes', a.size_bytes, 'path', a.storage_path)
                       else jsonb_build_object('id', a.id, 'file_name', a.file_name, 'mime_type', a.mime_type, 'size_bytes', a.size_bytes) end
                  order by a.created_at), '[]'::jsonb) from public.leave_attachments a where a.request_id = r.id) as attachments
          from public.leave_requests r join public.leave_types t on t.id = r.type_id
         where r.vp_id = p_vp order by r.start_date desc, r.created_at desc limit 50) x)
  );
end $$;

-- what a CLIENT may see of a VP's time off: no file names, only how many files were attached
create function private.leave_overview_public(p_vp uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select o || jsonb_build_object('requests', coalesce((
           select jsonb_agg((e - 'attachments') || jsonb_build_object('attachment_count', jsonb_array_length(e -> 'attachments')) order by ord)
             from jsonb_array_elements(o -> 'requests') with ordinality as t(e, ord)), '[]'::jsonb))
    from (select private.leave_overview(p_vp, false) as o) x
$$;

/* ============================ what a client can do with their link ============================ */

create function public.client_overview(p_token text) returns jsonb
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
              'hired_on', a.started_at,
              'open_session', (select jsonb_build_object('id', r.id, 'clock_in_at', r.clock_in_at)
                                 from public.attendance_records r
                                where r.vp_id = v.id and r.clock_out_at is null and (r.client_id = c or r.client_id is null)),
              'on_break', exists (select 1 from public.attendance_breaks b join public.attendance_records r on r.id = b.attendance_id
                                   where r.vp_id = v.id and b.ended_at is null and r.clock_out_at is null and (r.client_id = c or r.client_id is null))
            ) order by v.full_name), '[]'::jsonb)
            from public.client_vp_assignments a join public.vps v on v.id = a.vp_id
           where a.client_id = c and a.ended_at is null and v.status = 'active'),
    'unread', (select count(*) from public.client_notifications where client_id = c and read_at is null),
    'now', now()
  );
end $$;

-- the clock records of this client's VPs, but ONLY the ones worked for this client (or saved without a client)
create function public.client_sessions(p_token text, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c uuid := private.client_from_token(p_token);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('vp_id', s.vp_id, 'id', s.id, 'clock_in_at', s.clock_in_at, 'clock_out_at', s.clock_out_at) order by s.clock_in_at), '[]'::jsonb)
            from (select r.* from public.attendance_records r
                   where (r.client_id = c or r.client_id is null)
                     and exists (select 1 from public.client_vp_assignments a
                                  where a.client_id = c and a.vp_id = r.vp_id and a.started_at <= r.clock_in_at::date
                                    and (a.ended_at is null or a.ended_at >= r.clock_in_at::date))
                     and (r.clock_out_at is null or (r.clock_in_at >= p_from and r.clock_in_at < p_to))
                   order by r.clock_in_at limit 5000) s);
end $$;

create function public.client_leave_overview(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c uuid := private.client_from_token(p_token);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('vp_id', v.id) || private.leave_overview_public(v.id) order by v.full_name), '[]'::jsonb)
            from public.client_vp_assignments a join public.vps v on v.id = a.vp_id
           where a.client_id = c and a.ended_at is null and v.status = 'active');
end $$;

-- approve / deny: the link is the credential; the name is just who clicked (it is shown on the request)
create function public.client_decide_leave(p_token text, p_request_id uuid, p_approve boolean, p_name text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c uuid := private.client_from_token(p_token); r public.leave_requests; v_name text := btrim(coalesce(p_name, '')); v_type text;
begin
  if char_length(v_name) < 1 or char_length(v_name) > 100 then raise exception 'enter your name (up to 100 characters)' using errcode = '22023'; end if;
  update public.leave_requests q
     set status = case when p_approve then 'approved' else 'denied' end, decided_at = now(),
         decided_by_client = c, decided_by_name = v_name, decision_note = nullif(btrim(p_note), '')
   where q.id = p_request_id and q.status = 'pending'
     and exists (select 1 from public.client_vp_assignments a join public.vps v on v.id = a.vp_id
                  where a.client_id = c and a.vp_id = q.vp_id and a.ended_at is null and v.status = 'active')
  returning q.* into r;
  if not found then raise exception 'request not found or already decided' using errcode = 'PT404'; end if;
  select name into v_type from public.leave_types where id = r.type_id;
  insert into public.vp_notifications (vp_id, title, body) values (
    r.vp_id, case when p_approve then 'Time off approved' else 'Time off denied' end,
    v_type || ' · ' || to_char(r.start_date, 'Mon DD, YYYY') ||
      case when r.end_date <> r.start_date then ' - ' || to_char(r.end_date, 'Mon DD, YYYY') else '' end ||
      ' · by ' || v_name || coalesce(' · ' || r.decision_note, ''));
  return jsonb_build_object('id', r.id, 'vp_id', r.vp_id, 'status', r.status, 'type_name', v_type,
                            'start_date', r.start_date, 'end_date', r.end_date, 'days', r.days, 'decided_by_name', v_name);
end $$;

create function public.client_notifications(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c uuid := private.client_from_token(p_token);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'title', n.title, 'body', n.body, 'created_at', n.created_at, 'read', n.read_at is not null) order by n.created_at desc), '[]'::jsonb)
            from (select * from public.client_notifications where client_id = c order by created_at desc limit 20) n);
end $$;

create function public.client_mark_notifications_read(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare c uuid := private.client_from_token(p_token);
begin
  update public.client_notifications set read_at = now() where client_id = c and read_at is null;
end $$;

/* ================================== admin: client links ================================== */

create function public.admin_issue_client_token(p_client_id uuid, p_token_hash text, p_token_enc text) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  update public.access_tokens set revoked_at = now() where client_id = p_client_id and revoked_at is null;
  insert into public.access_tokens (token_hash, token_enc, client_id, created_by)
  values (p_token_hash, p_token_enc, p_client_id, auth.uid()) returning id into v_id;
  return v_id;
end $$;

create function public.admin_revoke_client_token(p_client_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  update public.access_tokens set revoked_at = now() where client_id = p_client_id and revoked_at is null;
end $$;

/* ===================== the VP request and the admin decision now also tell the clients ===================== */

create or replace function public.vp_request_leave(p_token text, p_type_id uuid, p_start date, p_end date, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token); v_days int; v_id uuid; v_name text; v_type text;
begin
  if p_start is null or p_end is null or p_end < p_start then raise exception 'the end date must not be before the start date' using errcode = '22023'; end if;
  if p_start < current_date - 31 or p_end > current_date + 366 or p_end - p_start > 60 then raise exception 'those dates are out of range' using errcode = '22023'; end if;
  if not exists (select 1 from public.leave_types where id = p_type_id and is_active) then raise exception 'unknown type of time off' using errcode = '22023'; end if;
  v_days := private.count_leave_days(v, p_start, p_end);
  if v_days < 1 then raise exception 'there are no working days in that range' using errcode = '22023'; end if;
  insert into public.leave_requests (vp_id, type_id, start_date, end_date, days, note)
  values (v, p_type_id, p_start, p_end, v_days, nullif(btrim(p_note), '')) returning id into v_id;

  select full_name into v_name from public.vps where id = v;
  select name into v_type from public.leave_types where id = p_type_id;
  insert into public.client_notifications (client_id, title, body)
  select a.client_id, 'Time off request',
         v_name || ' · ' || v_type || ' · ' || to_char(p_start, 'Mon DD, YYYY') ||
           case when p_end <> p_start then ' - ' || to_char(p_end, 'Mon DD, YYYY') else '' end
    from public.client_vp_assignments a join public.clients c on c.id = a.client_id
   where a.vp_id = v and a.ended_at is null and c.status = 'active';
  return jsonb_build_object('id', v_id, 'days', v_days);
end $$;

create or replace function public.admin_decide_leave(p_request_id uuid, p_approve boolean, p_note text) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare r public.leave_requests; v_type text; v_vp text;
begin
  update public.leave_requests
     set status = case when p_approve then 'approved' else 'denied' end, decided_by = auth.uid(), decided_at = now(),
         decided_by_name = (select full_name from public.admin_profiles where id = auth.uid()),
         decision_note = nullif(btrim(p_note), '')
   where id = p_request_id and status = 'pending' returning * into r;
  if not found then raise exception 'request not found or already decided' using errcode = 'PT404'; end if;
  select name into v_type from public.leave_types where id = r.type_id;
  select full_name into v_vp from public.vps where id = r.vp_id;
  insert into public.vp_notifications (vp_id, title, body) values (
    r.vp_id, case when p_approve then 'Time off approved' else 'Time off denied' end,
    v_type || ' · ' || to_char(r.start_date, 'Mon DD, YYYY') ||
      case when r.end_date <> r.start_date then ' - ' || to_char(r.end_date, 'Mon DD, YYYY') else '' end ||
      coalesce(' · ' || r.decision_note, ''));
  insert into public.client_notifications (client_id, title, body)
  select a.client_id, case when p_approve then 'Time off approved' else 'Time off denied' end,
         v_vp || ' · ' || v_type || ' · ' || to_char(r.start_date, 'Mon DD, YYYY') ||
           case when r.end_date <> r.start_date then ' - ' || to_char(r.end_date, 'Mon DD, YYYY') else '' end || ' · by VP Care'
    from public.client_vp_assignments a where a.vp_id = r.vp_id and a.ended_at is null;
  return jsonb_build_object('id', r.id, 'vp_id', r.vp_id, 'status', r.status, 'type_name', v_type,
                            'start_date', r.start_date, 'end_date', r.end_date, 'days', r.days);
end $$;

/* ================================== who may call what ================================== */

do $$
declare f text;
begin
  foreach f in array array[
    'client_overview(text)', 'client_sessions(text,timestamptz,timestamptz)', 'client_leave_overview(text)',
    'client_decide_leave(text,uuid,boolean,text,text)', 'client_notifications(text)', 'client_mark_notifications_read(text)'
  ] loop
    execute format('revoke execute on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
  foreach f in array array['admin_issue_client_token(uuid,text,text)', 'admin_revoke_client_token(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
