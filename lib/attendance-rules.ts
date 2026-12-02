// ONE place for the attendance rules and the display time zone.
// Change a value here and every screen follows.

// The time zone the admin screens use for clock labels ("since 9:00 PM", "Shift starts 9PM").
// A VP's own schedule stays in the VP's time zone; this only controls how labels are shown.
export const ADMIN_TIMEZONE = "Asia/Manila";
export const ADMIN_TIMEZONE_LABEL = "Manila time";

// Clocked in more than this many minutes after the shift start = late
export const LATE_GRACE_MINUTES = 0;

// A time entry longer than this counts as "no clock-out recorded". The database closes such an entry at exactly
// this many hours (and marks it) - keep it equal to the 24 hours in migration 6 (private.close_stale_sessions).
export const STALE_SESSION_HOURS = 24;

// A clock-in that belongs to no shift (an unscheduled day, an odd hour) counts for the day before when it happens between
// midnight and this hour: a 2 AM clock-in is the end of yesterday's work, not the start of today's.
export const DAY_STARTS_AT_HOUR = 4;

// Clocking in up to this long BEFORE the shift start still counts for that shift
export const EARLY_CLOCK_IN_MINUTES = 180;

// "Shift completed" (or a missed shift) stays on screen this long after the shift ends,
// then the VP shows their next shift instead
export const DONE_WINDOW_MINUTES = 180;

// A finished day with fewer minutes than the VP's scheduled shift is "undertime".
// A VP with no schedule is measured against this.
export const DEFAULT_SHIFT_MINUTES = 8 * 60;
