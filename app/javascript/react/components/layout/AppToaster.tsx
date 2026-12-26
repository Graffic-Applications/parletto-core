import React from "react";
import { Toaster } from "sonner";
import { useResolvedTheme } from "../../lib/hooks/useResolvedTheme";
import { useMediaQuery } from "../../lib/hooks/useMediaQuery";

// Below Tailwind's sm breakpoint
export const PHONE_QUERY = "(max-width: 639px)";

// On a phone the page reaches under the status bar and notch
// (viewport-fit=cover), where taps don't land, so the toasts start below the
// safe area. Both offsets: sonner switches to mobileOffset under 600px.
export const PHONE_TOAST_OFFSET = { top: "calc(env(safe-area-inset-top, 0px) + 16px)" };

// The app's toasts: bottom right on wider screens, and at the top on a phone,
// where at the bottom they would cover the composer
export const AppToaster: React.FC = () => {
  const theme = useResolvedTheme();
  const phone = useMediaQuery(PHONE_QUERY);
  if (phone) {
    return (
      <Toaster
        position="top-center"
        offset={PHONE_TOAST_OFFSET}
        mobileOffset={PHONE_TOAST_OFFSET}
        theme={theme}
      />
    );
  }
  return <Toaster position="bottom-right" theme={theme} />;
};
