import React from "react";

// Marks a bot's user, wherever it is listed like a person
export const BotBadge: React.FC = () => (
  <span
    className="shrink-0 px-1 py-px rounded bg-gray-200 text-gray-600 text-[0.625rem] font-semibold tracking-wide"
    data-testid="bot-badge"
  >
    BOT
  </span>
);
