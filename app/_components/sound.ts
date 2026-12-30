// Sounds. Browsers only allow sound after the person has clicked or typed on the page once; until then play() is refused and
// we stay silent. People can mute the new message / notification sound (kept in this browser only). The break / shift alarms
// (see vp-alarms.tsx) are NOT affected by the mute: they are reminders to act.

const KEY = "hirevp-sound";
export const SOUND_EVENT = "hirevp-sound-change";
export const SOUND_NEW_MESSAGE = "/sounds/new-message.mp3";
export const SOUND_ALARM = "/sounds/alarm-watch.mp3"; // loops without a pause until the VP confirms

let message: HTMLAudioElement | null = null;
let lastPlayed = 0;

export function soundOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundOn(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* private mode: the choice just is not remembered */
  }
  window.dispatchEvent(new Event(SOUND_EVENT));
}

// The "ding" for a new message or notification
export function playChime() {
  if (typeof window === "undefined" || !soundOn()) return;
  const now = Date.now();
  if (now - lastPlayed < 2000) return; // a burst of messages = one ding
  lastPlayed = now;
  try {
    message ??= new Audio(SOUND_NEW_MESSAGE);
    message.currentTime = 0;
    void message.play().catch(() => {}); // refused until the person has clicked on the page once
  } catch {
    /* no audio support: stay silent */
  }
}
