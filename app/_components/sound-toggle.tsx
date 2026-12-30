"use client";

import { useSyncExternalStore } from "react";
import { setSoundOn, soundOn, SOUND_EVENT } from "./sound";

const subscribe = (cb: () => void) => {
  window.addEventListener(SOUND_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(SOUND_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
};

// Small bell button: sound on / muted for new messages and notifications (this browser only).
export function SoundToggle() {
  const on = useSyncExternalStore(subscribe, soundOn, () => true);
  const label = on ? "Sound on: click to mute" : "Sound muted: click to turn on";
  return (
    <button type="button" onClick={() => setSoundOn(!on)} aria-label={label} aria-pressed={on} title={label} className="cursor-pointer rounded-full p-1.5 text-gray-500 transition hover:bg-slate-100">
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 9a6 6 0 1 1 12 0c0 6 2 7.5 2 7.5H4S6 15 6 9Z" />
        <path d="M10 20a2 2 0 0 0 4 0" />
        {!on && <path d="M4 4l16 16" />}
      </svg>
    </button>
  );
}
