import { useEffect, useState } from "react";
import { toast } from "sonner";

// Long enough to read (Sonner's default is 4s). Sonner also pauses the timer
// while the toasts are hovered or focused.
const FLASH_DURATION_MS = 8000;

// The live regions are rendered empty first and filled a moment later, so
// screen readers have registered them before the message arrives.
const ANNOUNCE_DELAY_MS = 100;

// Shows the Rails flash that the react layout puts on <body> (for example
// "Your account has been deleted." on the login page). The ids keep a
// double-run effect from showing it twice.
//
// Screen readers get the flash from the hidden role="status" (notice) and
// role="alert" (alert) regions below. The toast text is aria-hidden so
// Sonner's own live region doesn't read it a second time.
export const FlashToasts = () => {
  const [notice, setNotice] = useState("");
  const [alert, setAlert] = useState("");

  useEffect(() => {
    const { toastNoticeValue, toastAlertValue } = document.body.dataset;
    if (toastNoticeValue) {
      toast.success(<span aria-hidden="true">{toastNoticeValue}</span>, {
        id: "flash-notice",
        duration: FLASH_DURATION_MS,
      });
    }
    if (toastAlertValue) {
      toast.error(<span aria-hidden="true">{toastAlertValue}</span>, {
        id: "flash-alert",
        duration: FLASH_DURATION_MS,
      });
    }
    if (!toastNoticeValue && !toastAlertValue) return;

    const timer = setTimeout(() => {
      setNotice(toastNoticeValue ?? "");
      setAlert(toastAlertValue ?? "");
    }, ANNOUNCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <>
      <div role="status" className="sr-only">
        {notice}
      </div>
      <div role="alert" className="sr-only">
        {alert}
      </div>
    </>
  );
};
