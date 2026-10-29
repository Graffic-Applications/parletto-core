import React from "react";

// Marks a guest (PCORE-252), who sees only the channels they were added to
export const GuestBadge: React.FC = () => (
  <span
    className="shrink-0 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide rounded bg-amber-100 text-amber-800"
    data-testid="guest-badge"
  >
    Guest
  </span>
);
