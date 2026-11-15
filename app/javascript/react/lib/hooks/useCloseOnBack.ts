import { useEffect, useRef } from "react";
import { onShellBack } from "../utils/shellBack";

/** The app's back button closes this while open is set (lib/utils/shellBack). */
export function useCloseOnBack(open: boolean, close: () => void): void {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!open) return;
    return onShellBack(() => closeRef.current());
  }, [open]);
}
