import React from "react";

interface OnlineDotProps {
  className?: string;
}

// The green "connected right now" dot (PCORE-201). Screen readers get the
// word, not the colour.
export const OnlineDot: React.FC<OnlineDotProps> = ({ className = "" }) => (
  <span
    className={`inline-block w-2.5 h-2.5 rounded-full bg-green-500 ring-2 ring-white ${className}`}
    title="Online"
  >
    <span className="sr-only">Online</span>
  </span>
);
