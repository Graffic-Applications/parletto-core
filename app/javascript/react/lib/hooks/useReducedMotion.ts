import { useCallback, useEffect, useSyncExternalStore } from "react";
import {
  REDUCED_MOTION_CHANGE_EVENT,
  REDUCED_MOTION_QUERY,
  REDUCED_MOTION_STORAGE_KEY,
  applyReducedMotion,
  readReducedMotionPreference,
  resolveReducedMotion,
  systemReducesMotion,
  writeReducedMotionPreference,
  type ReducedMotionPreference,
} from "../utils/reducedMotion";

// The setting changes from this tab (our event) or another one (storage)
const subscribePreference = (onChange: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === REDUCED_MOTION_STORAGE_KEY) {
      onChange();
    }
  };
  window.addEventListener(REDUCED_MOTION_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(REDUCED_MOTION_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
};

const subscribeSystem = (onChange: () => void) => {
  if (typeof window.matchMedia !== "function") return () => {};
  const list = window.matchMedia(REDUCED_MOTION_QUERY);
  list.addEventListener("change", onChange);
  return () => list.removeEventListener("change", onChange);
};

/**
 * The Reduce motion setting, the device's prefers-reduced-motion, and
 * whether motion is reduced as a result (either one). Keeps
 * data-reduced-motion on <html> in step.
 */
export function useReducedMotion(): {
  preference: ReducedMotionPreference;
  setPreference: (preference: ReducedMotionPreference) => void;
  systemReduces: boolean;
  reduced: boolean;
} {
  const preference = useSyncExternalStore(
    subscribePreference,
    readReducedMotionPreference
  );
  const systemReduces = useSyncExternalStore(
    subscribeSystem,
    systemReducesMotion
  );
  const reduced = resolveReducedMotion(preference, systemReduces);

  useEffect(() => {
    applyReducedMotion(reduced);
  }, [reduced]);

  const setPreference = useCallback(
    (next: ReducedMotionPreference) => writeReducedMotionPreference(next),
    []
  );

  return { preference, setPreference, systemReduces, reduced };
}
