import { useCallback, useEffect, useSyncExternalStore } from "react";
import {
  TEXT_SIZE_CHANGE_EVENT,
  TEXT_SIZE_STORAGE_KEY,
  applyTextSize,
  readTextSizePreference,
  writeTextSizePreference,
  type TextSizePreference,
} from "../utils/textSize";

// The setting changes from this tab (our event) or another one (storage)
const subscribe = (onChange: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === TEXT_SIZE_STORAGE_KEY) {
      onChange();
    }
  };
  window.addEventListener(TEXT_SIZE_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(TEXT_SIZE_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
};

/** The Text size setting; keeps data-text-size on <html> in step */
export function useTextSize(): {
  preference: TextSizePreference;
  setPreference: (preference: TextSizePreference) => void;
} {
  const preference = useSyncExternalStore(subscribe, readTextSizePreference);

  useEffect(() => {
    applyTextSize(preference);
  }, [preference]);

  const setPreference = useCallback(
    (next: TextSizePreference) => writeTextSizePreference(next),
    []
  );

  return { preference, setPreference };
}
