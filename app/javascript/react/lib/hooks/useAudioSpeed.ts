import { useCallback, useSyncExternalStore } from "react";
import {
  AUDIO_SPEED_CHANGE_EVENT,
  AUDIO_SPEED_STORAGE_KEY,
  readAudioSpeed,
  writeAudioSpeed,
  type AudioSpeed,
} from "../utils/audioSpeed";

// The speed changes from a player in this tab (our event) or another tab
const subscribe = (onChange: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === AUDIO_SPEED_STORAGE_KEY) {
      onChange();
    }
  };
  window.addEventListener(AUDIO_SPEED_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(AUDIO_SPEED_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
};

/** This device's audio playback speed, shared by every player on the page */
export function useAudioSpeed(): [AudioSpeed, (speed: AudioSpeed) => void] {
  const speed = useSyncExternalStore(subscribe, readAudioSpeed);
  const setSpeed = useCallback(
    (next: AudioSpeed) => writeAudioSpeed(next),
    []
  );
  return [speed, setSpeed];
}
