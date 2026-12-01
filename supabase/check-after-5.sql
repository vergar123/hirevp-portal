-- READ-ONLY. Run it AFTER migration 5 and compare each line with the "want".
select 'new table client_notifications present (want 1)' as what, count(*)::text as value, '1' as want
  from information_schema.tables where table_schema = 'public' and table_name = 'client_notifications'
union all select 'row-level security on it (want 1)', count(*)::text, '1' from pg_class where relnamespace = 'public'::regnamespace and relname = 'client_notifications' and relrowsecurity
union all select 'new columns on leave_requests (want 2)', count(*)::text, '2' from information_schema.columns
 where table_schema = 'public' and table_name = 'leave_requests' and column_name in ('decided_by_client', 'decided_by_name')
union all select 'client functions present (want 8)', count(*)::text, '8' from pg_proc
 where pronamespace = 'public'::regnamespace and proname in ('client_overview','client_sessions','client_leave_overview','client_decide_leave','client_notifications','client_mark_notifications_read','admin_issue_client_token','admin_revoke_client_token')
union all select 'one live link per client enforced (want 1)', count(*)::text, '1' from pg_indexes where indexname = 'one_active_client_token'
union all select 'the public key can NOT read client notifications (want false)', has_table_privilege('anon', 'public.client_notifications', 'select')::text, 'false';
