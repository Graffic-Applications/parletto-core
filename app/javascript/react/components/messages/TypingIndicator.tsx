import React from "react";
import { formatTypingText, TypingUser } from "../../lib/hooks/useTypingIndicator";

interface TypingIndicatorProps {
  users: TypingUser[];
}

/**
 * "X is typing…" line floated just above a composer. It overlays the bottom
 * of the message list instead of taking space, so it never shifts the layout.
 * The parent must be `relative`.
 */
export const TypingIndicator: React.FC<TypingIndicatorProps> = ({ users }) => {
  const text = formatTypingText(users);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none absolute bottom-full left-0 right-0 px-4"
    >
      {text && (
        <span className="inline-block rounded-t bg-white/90 px-1 text-xs italic text-gray-500">
          {text}
        </span>
      )}
    </div>
  );
};
