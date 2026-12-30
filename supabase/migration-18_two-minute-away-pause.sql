-- Migration 18: a closed portal tab pauses the clock after 2 MINUTES (was 3).
--   * Only the cutoff changes: no heartbeat for 2 minutes = the session ends at the last heartbeat ("Paused automatically").
--   * The page now sends the heartbeat every 30 seconds (was 60) so a single slow beat never pauses the clock by mistake.
-- Run in the Supabase SQL Editor BEFORE deploying Change 35. Needs migration 14. Safe to run more than once.

create or replace function private.pause_away_sessions(p_vp uuid default null) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.attendance_records r
     set clock_out_at = greatest(r.last_seen_at, r.clock_in_at + interval '1 millisecond'),
         auto_paused = true,
         notes = trim(both ' ' from coalesce(r.notes || ' ', '') || 'Paused automatically: the portal tab was closed.')
   where r.clock_out_at is null and r.last_seen_at is not null and r.last_seen_at < now() - interval '2 minutes'
     and (p_vp is null or r.vp_id = p_vp);
  get diagnostics n = row_count;
  update public.attendance_breaks b set ended_at = greatest(r.clock_out_at, b.started_at + interval '1 millisecond')
    from public.attendance_records r
   where b.attendance_id = r.id and b.ended_at is null and r.clock_out_at is not null and r.auto_paused;
  return n;
end $$;

create or replace function public.vp_heartbeat(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.vp_from_token(p_token); r public.attendance_records; p public.attendance_records; v_resumed boolean := false;
begin
  perform private.pause_away_sessions(null); -- every heartbeat also ends anybody else's abandoned session (no cron needed)
  select * into r from public.attendance_records where vp_id = v and clock_out_at is null for update;
  if found then
    if r.last_seen_at is not null and r.last_seen_at < now() - interval '2 minutes' then
      -- the tab was closed for a while: that session ends at the last heartbeat, and a new one starts now
      perform private.pause_away_sessions(v);
      insert into public.attendance_records (vp_id, clock_in_at, client_id, last_seen_at) values (v, now(), r.client_id, now());
      v_resumed := true;
    else
      update public.attendance_records set last_seen_at = now() where id = r.id;
    end if;
    return jsonb_build_object('state', 'working', 'resumed', v_resumed);
  end if;
  -- not clocked in: carry on if the latest session was paused automatically (and nobody clocked out since) in the last 8 hours
  select * into p from public.attendance_records where vp_id = v order by clock_in_at desc limit 1;
  if p.id is not null and p.auto_paused and p.clock_out_at > now() - interval '8 hours' then
    insert into public.attendance_records (vp_id, clock_in_at, client_id, last_seen_at) values (v, now(), p.client_id, now());
    return jsonb_build_object('state', 'working', 'resumed', true);
  end if;
  return jsonb_build_object('state', 'idle', 'resumed', false);
end $$;

revoke execute on function public.vp_heartbeat(text) from public;
grant execute on function public.vp_heartbeat(text) to anon, authenticated;
