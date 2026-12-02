# Change 6: 18-item list (leave credits, archive, alerts, break, fonts)

1. Run `supabase/migration-6_leave_credits_archive_alerts.sql` in the Supabase SQL Editor (after migration 5). It stops by itself if it was already applied.
2. Copy the files in this zip over your project (same folder tree). No new packages, no new env variables.
3. `npm run build`, then test with a VP, a client and an admin before pushing.

Rules chosen (change in SQL if you want different):
- Credits are deducted only by Vacation, Sick, Emergency (`leave_types.counts_against_balance`).
- A session open for 24 hours is closed at 24h and marked "No clock-out"; those hours count as 0.
- Reset closes the period (kept forever in "Credits history") and opens a new one from the 1-year anniversary if it already passed, else from today.
- Alerts (Notifications menu + badge): 1 year since the period started -> reset; 3 months with 0 credits -> add credits (also right after a reset).
- Hire date (`hired_on`) on the VP form drives the alerts. Full-time/Part-time is set on the same form.
- "Request to delete" is for approved leaves; admin Delete keeps the row as a record (soft delete) and gives credits back.
- Archive hides a VP/client everywhere and disables their link until restored (Archives menu).
- Font: Aptos with fallbacks (Aptos is a Microsoft font; it is not bundled, so devices without it show the fallback).

Known leftovers: 24h closing runs whenever any VP/client/admin page or clock-in is loaded (no cron yet);
2 pre-existing lint errors in app/c/[token]/widgets.tsx (setState in effect) were not touched.
