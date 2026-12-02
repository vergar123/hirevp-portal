# Change 10f (no database change)
A clock-in between 12:00 AM and 3:59 AM that does not belong to any shift now counts for the DAY BEFORE (DAY_STARTS_AT_HOUR = 4 in lib/attendance-rules.ts). It is not marked Late for that day.
