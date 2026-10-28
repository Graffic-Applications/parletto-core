import React from "react";
import { CustomStatus } from "../../types";

interface StatusEmojiProps {
  status: CustomStatus | null;
  className?: string;
}

// A member's custom status emoji next to their name (PCORE-213). The text is
// the tooltip, and screen readers hear it rather than the emoji's name.
export const StatusEmoji: React.FC<StatusEmojiProps> = ({
  status,
  className = "",
}) => {
  if (!status) return null;

  const label = status.text || "Status set";
  return (
    <span className={`inline-flex shrink-0 ${className}`} title={label}>
      <span aria-hidden="true">{status.emoji || "💬"}</span>
      <span className="sr-only">Status: {label}</span>
    </span>
  );
};
