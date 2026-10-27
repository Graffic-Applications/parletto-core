import { useEffect } from "react";
import { toast } from "sonner";

// Shows the Rails flash that the react layout puts on <body> (for example
// "Your account has been deleted." on the login page). The ids keep a
// double-run effect from showing it twice.
export const FlashToasts = () => {
  useEffect(() => {
    const { toastNoticeValue, toastAlertValue } = document.body.dataset;
    if (toastNoticeValue) toast.success(toastNoticeValue, { id: "flash-notice" });
    if (toastAlertValue) toast.error(toastAlertValue, { id: "flash-alert" });
  }, []);

  return null;
};
