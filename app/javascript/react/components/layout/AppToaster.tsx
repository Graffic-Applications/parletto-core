import React from "react";
import { Toaster } from "sonner";
import { useResolvedTheme } from "../../lib/hooks/useResolvedTheme";
import { useMediaQuery } from "../../lib/hooks/useMediaQuery";

// Below Tailwind's sm breakpoint
export const PHONE_QUERY = "(max-width: 639px)";

// The app's toasts: bottom right on wider screens, and at the top on a phone,
// where at the bottom they would cover the composer
export const AppToaster: React.FC = () => {
  const theme = useResolvedTheme();
  const phone = useMediaQuery(PHONE_QUERY);
  return (
    <Toaster position={phone ? "top-center" : "bottom-right"} theme={theme} />
  );
};
