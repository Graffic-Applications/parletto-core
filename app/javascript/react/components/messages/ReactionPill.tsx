import React, { useRef } from "react";
import { useLongPress } from "../../lib/hooks/useLongPress";
import { ReactionEmoji } from "../ui/ReactionEmoji";

interface ReactionPillProps {
  emoji: string;
  users: Array<{ id: number; name: string }>;
  reacted: boolean;
  disabled?: boolean;
  // A tap or click: add or remove the viewer's reaction
  onToggle: () => void;
  // A long press or a right-click: who reacted
  onShowUsers: () => void;
}

/**
 * A reaction under a message. A tap toggles it; a long press (a phone has
 * no hover for the names) or a right-click lists who reacted. The hover
 * title stays for the mouse.
 */
export const ReactionPill: React.FC<ReactionPillProps> = ({
  emoji,
  users,
  reacted,
  disabled,
  onToggle,
  onShowUsers,
}) => {
  // A mouse held down ends in a click, which mustn't toggle the reaction
  // (useLongPress swallows the one after a touch)
  const longPressedRef = useRef(false);
  const longPressHandlers = useLongPress({
    onLongPress: (e) => {
      e.preventDefault();
      longPressedRef.current = true;
      onShowUsers();
    },
  });

  return (
    // The button is the 44x44 hit area on phones; the inner span is the
    // pill, so it looks the same at every width.
    <button
      {...longPressHandlers}
      data-reaction-pill={emoji}
      className="group inline-flex items-center justify-center min-h-11 min-w-11 md:min-h-0 md:min-w-0 cursor-pointer select-none [-webkit-touch-callout:none]"
      onMouseDown={(e) => {
        longPressedRef.current = false;
        longPressHandlers.onMouseDown(e);
      }}
      onTouchStart={(e) => {
        longPressedRef.current = false;
        longPressHandlers.onTouchStart(e);
      }}
      onClick={() => {
        if (longPressedRef.current) {
          longPressedRef.current = false;
          return;
        }
        onToggle();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onShowUsers();
      }}
      disabled={disabled}
      title={users.map((u) => u.name).join(", ")}
    >
      <span
        className={`inline-flex items-center gap-1 px-2 py-1 rounded-full border transition-colors ${
          reacted
            ? "bg-parletto-plum/10 border-parletto-plum"
            : "border-gray-300 group-hover:border-parletto-plum group-hover:bg-parletto-plum/10"
        }`}
      >
        <span className="text-xs">
          <ReactionEmoji emoji={emoji} />
        </span>
        <span
          className={`text-xs ${
            reacted ? "text-parletto-plum font-medium" : "text-gray-600"
          }`}
        >
          {users.length}
        </span>
      </span>
    </button>
  );
};
