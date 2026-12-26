import React, { ReactNode } from "react";
import { MotionConfig } from "framer-motion";
import { useReducedMotion } from "../../lib/hooks/useReducedMotion";

// Reduce motion for the whole app: data-reduced-motion on <html> for the CSS,
// and framer-motion's slide-ins jump straight to where they end (transform:
// none) instead of sliding. "never" rather than "user": the device setting
// is already part of `reduced`.
export const ReducedMotion: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  const { reduced } = useReducedMotion();
  return (
    <MotionConfig reducedMotion={reduced ? "always" : "never"}>
      {children}
    </MotionConfig>
  );
};
