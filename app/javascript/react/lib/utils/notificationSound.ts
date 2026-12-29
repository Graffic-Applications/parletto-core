/**
 * The sound a desktop/web tab plays for a message that notifies the user
 * (PCORE-846). The clip is public/sounds/notification.mp3 (CC0, see
 * public/sounds/README.md). The phone apps get the system sound with their
 * native push instead.
 */
export const NOTIFICATION_SOUND_URL = "/sounds/notification.mp3";

// One element, reused: a burst of messages restarts the chime rather than
// stacking copies of it
let audio: HTMLAudioElement | null = null;

/**
 * Plays the chime. Browsers refuse audio until the page has had a click or
 * a key press, and play() then rejects: that is swallowed, so a tab opened
 * and left alone stays quiet without console noise.
 */
export const playNotificationSound = (): void => {
  if (typeof Audio === "undefined") return;
  try {
    audio ??= new Audio(NOTIFICATION_SOUND_URL);
    audio.currentTime = 0;
    const playing = audio.play();
    // Older browsers return nothing
    playing?.catch?.(() => {});
  } catch {
    // No audio output, or the element can't be made: no sound
  }
};

// For tests: the next play makes a new element
export const resetNotificationSound = (): void => {
  audio = null;
};
