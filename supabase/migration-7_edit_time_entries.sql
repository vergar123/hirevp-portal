-- Migration 7: admins can correct time entries (edit clock in/out, add a missed entry, delete a wrong one), with an audit trail.
-- Run in the Supabase SQL Editor after migration 6. Safe to read first: it only adds columns, one table and one function.

do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'attendance_records' and column_name = 'edited_at') then
    raise exception 'Migration 7 was already applied.';
  end if;
end $$;

alter table public.attendance_records
  add column edited_at timestamptz,
  add column edited_by uuid references auth.users(id) on delete set null,
  add column edited_by_name text,
  add column original_clock_in_at timestamptz,   -- what the VP's own clock recorded, kept the first time an admin changes it
  add column original_clock_out_at timestamptz,
  add column added_by_admin boolean not null default false;

-- Every change, forever. No foreign key to attendance_records on purpose: the record of a deleted entry must survive it.
create table public.attendance_edit_log (
  id uuid primary key default gen_random_uuid(),
  vp_id uuid not null references public.vps(id) on delete cascade,
  attendance_id uuid not null,
  action text not null check (action in ('edit', 'add', 'delete')),
  before_data jsonb,
  after_data jsonb,
  reason text check (reason is null or char_length(reason) <= 300),
  admin_id uuid references auth.users(id) on delete set null,
  admin_name text,
  created_at timestamptz not null default now()
);
create index idx_attendance_edit_log_vp on public.attendance_edit_log (vp_id, created_at desc);
alter table public.attendance_edit_log enable row level security;
revoke all on public.attendance_edit_log from anon;
create policy "admins read the edit log" on public.attendance_edit_log for select to authenticated using ((select public.is_admin()));
-- no insert/update/delete policy: only admin_save_time_entries (below) can write to it

-- p_entries: [{ "id": uuid|null, "clock_in": iso, "clock_out": iso|null, "client_id": uuid|null, "delete": bool }]
--   id null            -> a new entry (needs both times)
--   id set             -> change that entry (or delete it with "delete": true)
-- All or nothing: if any entry is invalid, nothing is saved.
create function public.admin_save_time_entries(p_vp uuid, p_entries jsonb, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  e jsonb; r public.attendance_records; v_id uuid; v_in timestamptz; v_out timestamptz; v_client uuid;
  v_name text; v_reason text := nullif(btrim(p_reason), ''); touched uuid[] := '{}';
  n_edit int := 0; n_add int := 0; n_del int := 0; v_now timestamptz := now();
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries) = 0 or jsonb_array_length(p_entries) > 20 then
    raise exception 'send between 1 and 20 entries' using errcode = 'PT422';
  end if;
  if v_reason is not null and char_length(v_reason) > 300 then raise exception 'the note is too long' using errcode = 'PT422'; end if;
  perform 1 from public.vps where id = p_vp for update; -- one editor per VP at a time
  if not found then raise exception 'VP not found' using errcode = 'PT404'; end if;
  select full_name into v_name from public.admin_profiles where id = auth.uid();

  for e in select * from jsonb_array_elements(p_entries) loop
    v_id := nullif(e->>'id', '')::uuid;
    v_client := nullif(e->>'client_id', '')::uuid;
    if v_client is not null and not exists (select 1 from public.clients where id = v_client) then
      raise exception 'client not found' using errcode = 'PT404';
    end if;

    if v_id is not null and coalesce((e->>'delete')::boolean, false) then
      select * into r from public.attendance_records where id = v_id and vp_id = p_vp for update;
      if not found then raise exception 'entry not found' using errcode = 'PT404'; end if;
      insert into public.attendance_edit_log (vp_id, attendance_id, action, before_data, reason, admin_id, admin_name)
        values (p_vp, v_id, 'delete', to_jsonb(r), v_reason, auth.uid(), v_name);
      delete from public.attendance_records where id = v_id; -- its breaks go with it
      n_del := n_del + 1;
      continue;
    end if;

    v_in := (e->>'clock_in')::timestamptz;
    v_out := nullif(e->>'clock_out', '')::timestamptz;
    if v_in is null then raise exception 'clock-in time is required' using errcode = 'PT422'; end if;
    if v_in > v_now + interval '5 minutes' or (v_out is not null and v_out > v_now + interval '5 minutes') then
      raise exception 'a time cannot be in the future' using errcode = 'PT422';
    end if;
    if v_out is not null and v_out <= v_in then raise exception 'clock-out must be after clock-in' using errcode = 'PT422'; end if;
    if v_out is not null and v_out - v_in > interval '24 hours' then
      raise exception 'an entry cannot be longer than 24 hours' using errcode = 'PT422';
    end if;

    if v_id is null then
      if v_out is null then raise exception 'a new entry needs a clock-out time' using errcode = 'PT422'; end if;
      insert into public.attendance_records (vp_id, clock_in_at, clock_out_at, client_id, edited_at, edited_by, edited_by_name, added_by_admin)
        values (p_vp, v_in, v_out, v_client, v_now, auth.uid(), v_name, true) returning * into r;
      insert into public.attendance_edit_log (vp_id, attendance_id, action, after_data, reason, admin_id, admin_name)
        values (p_vp, r.id, 'add', to_jsonb(r), v_reason, auth.uid(), v_name);
      touched := touched || r.id; n_add := n_add + 1;
    else
      select * into r from public.attendance_records where id = v_id and vp_id = p_vp for update;
      if not found then raise exception 'entry not found' using errcode = 'PT404'; end if;
      if v_out is null and r.clock_out_at is not null then
        raise exception 'a finished entry needs a clock-out time' using errcode = 'PT422';
      end if;
      -- closing a session that is still open: the break that is still running ends with it
      if v_out is not null and r.clock_out_at is null then
        update public.attendance_breaks set ended_at = greatest(v_out, started_at + interval '1 millisecond')
         where attendance_id = r.id and ended_at is null;
      end if;
      if exists (select 1 from public.attendance_breaks b where b.attendance_id = r.id
                  and (b.started_at < v_in or b.started_at >= coalesce(v_out, 'infinity') or coalesce(b.ended_at, b.started_at) > coalesce(v_out, 'infinity'))) then
        raise exception 'a break falls outside the new times: change the times so the break stays inside' using errcode = 'PT422';
      end if;
      if (r.clock_in_at, r.clock_out_at) is not distinct from (v_in, v_out) and v_client is not distinct from r.client_id then
        continue; -- nothing changed
      end if;
      insert into public.attendance_edit_log (vp_id, attendance_id, action, before_data, after_data, reason, admin_id, admin_name)
        select p_vp, r.id, 'edit', to_jsonb(r), null, v_reason, auth.uid(), v_name returning id into v_id;
      update public.attendance_records
         set clock_in_at = v_in, clock_out_at = v_out, client_id = v_client,
             no_clock_out = false, -- an admin vouched for the times: the "no clock-out" mark goes away
             original_clock_in_at = coalesce(original_clock_in_at, r.clock_in_at),
             original_clock_out_at = coalesce(original_clock_out_at, r.clock_out_at),
             edited_at = v_now, edited_by = auth.uid(), edited_by_name = v_name
       where id = r.id returning * into r;
      update public.attendance_edit_log set after_data = to_jsonb(r) where id = v_id;
      touched := touched || r.id; n_edit := n_edit + 1;
    end if;
  end loop;

  -- entries of one VP never overlap (checked after everything is applied, so two entries can swap times)
  if exists (
    select 1 from public.attendance_records a join public.attendance_records b
      on a.vp_id = b.vp_id and a.id <> b.id and a.id = any(touched)
     and tstzrange(a.clock_in_at, coalesce(a.clock_out_at, 'infinity'), '[)') && tstzrange(b.clock_in_at, coalesce(b.clock_out_at, 'infinity'), '[)')
    where a.vp_id = p_vp
  ) then
    raise exception 'these times overlap another entry of this VP' using errcode = 'PT409';
  end if;

  return jsonb_build_object('edited', n_edit, 'added', n_add, 'deleted', n_del);
end $$;

revoke all on function public.admin_save_time_entries(uuid, jsonb, text) from public, anon;
grant execute on function public.admin_save_time_entries(uuid, jsonb, text) to authenticated;
