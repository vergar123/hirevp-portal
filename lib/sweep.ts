import { vpRpc } from "./vp-api";

// Ends the sessions whose portal tab has been closed for 2+ minutes (the rule lives in the database, migrations 14 and 18).
// Called from the admin and client pages so a closed tab never keeps showing "Working". Never blocks or breaks a page.
export async function sweepAwaySessions(): Promise<void> {
  try {
    await vpRpc("sweep_away_sessions", {});
  } catch (e) {
    console.error("sweep_away_sessions failed:", e);
  }
}
