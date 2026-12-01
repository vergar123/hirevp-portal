// ONE place for the attendance rules and the display time zone.
// Change a value here and every screen follows.

// The time zone the admin screens use for clock labels ("since 9:00 PM", "Shift starts 9PM").
// A VP's own schedule stays in the VP's time zone; this only controls how labels are shown.
export const ADMIN_TIMEZONE = "Asia/Manila";
export const ADMIN_TIMEZONE_LABEL = "Manila time";

// Clocked in more than this many minutes after the shift start = late
export const LATE_GRACE_MINUTES = 0;

// A time entry longer than this counts as "no clock-out recorded"
export const STALE_SESSION_HOURS = 12;

// Clocking in up to this long BEFORE the shift start still counts for that shift
export const EARLY_CLOCK_IN_MINUTES = 180;

// "Shift completed" (or a missed shift) stays on screen this long after the shift ends,
// then the VP shows their next shift instead
export const DONE_WINDOW_MINUTES = 180;

// A finished day with fewer minutes than the VP's scheduled shift is "undertime".
// A VP with no schedule is measured against this.
export const DEFAULT_SHIFT_MINUTES = 8 * 60;
