/**
 * The playback speed of voice clips and audio attachments (PCORE-883), as
 * Slack's: 1×, 1.5× or 2×, cycled from a button on the player. Kept per
 * device in localStorage and applied to every player, so the next clip plays
 * at the speed chosen for the last one.
 */
export type AudioSpeed = 1 | 1.5 | 2;

export const AUDIO_SPEEDS: AudioSpeed[] = [1, 1.5, 2];

export const AUDIO_SPEED_STORAGE_KEY = "parletto:audio-speed";

// Fired on window when a player in this tab changes the speed
export const AUDIO_SPEED_CHANGE_EVENT = "parletto:audio-speed-change";

export function isAudioSpeed(value: unknown): value is AudioSpeed {
  return AUDIO_SPEEDS.includes(value as AudioSpeed);
}

export function readAudioSpeed(): AudioSpeed {
  try {
    const stored = Number(
      window.localStorage.getItem(AUDIO_SPEED_STORAGE_KEY)
    );
    return isAudioSpeed(stored) ? stored : 1;
  } catch {
    return 1;
  }
}

export function writeAudioSpeed(speed: AudioSpeed): void {
  try {
    if (speed === 1) {
      window.localStorage.removeItem(AUDIO_SPEED_STORAGE_KEY);
    } else {
      window.localStorage.setItem(AUDIO_SPEED_STORAGE_KEY, String(speed));
    }
  } catch {
    // Storage blocked: the speed still applies until the page reloads
  }
  window.dispatchEvent(new Event(AUDIO_SPEED_CHANGE_EVENT));
}

/** 1 → 1.5 → 2 → 1 */
export function nextAudioSpeed(speed: AudioSpeed): AudioSpeed {
  return AUDIO_SPEEDS[(AUDIO_SPEEDS.indexOf(speed) + 1) % AUDIO_SPEEDS.length];
}

/** "1×", "1.5×", "2×" */
export function formatAudioSpeed(speed: AudioSpeed): string {
  return `${speed}×`;
}
