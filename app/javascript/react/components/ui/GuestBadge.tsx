import React from "react";

// Marks a guest, who sees only the channels they were added to
export const GuestBadge: React.FC = () => (
  <span
    className="shrink-0 px-1.5 py-0.5 text-[0.625rem] font-medium uppercase tracking-wide rounded bg-amber-100 text-amber-800"
    data-testid="guest-badge"
  >
    Guest
  </span>
);
