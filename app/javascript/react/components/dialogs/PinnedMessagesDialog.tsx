import React from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { useChannelPins } from "../../contexts/ChannelPinsContext";
import { messagePath } from "../../lib/utils/messageLinks";
import { formatRelativeTime } from "../../lib/utils/dateFormatting";

interface PinnedMessagesDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * The channel's pinned messages, newest pin first (PCORE-128). An entry opens
 * its message with the PCORE-127 message link, in its thread for a reply.
 */
export const PinnedMessagesDialog: React.FC<PinnedMessagesDialogProps> = ({
  isOpen,
  onClose,
}) => {
  const channelPins = useChannelPins();
  const navigate = useNavigate();
  const { organizationId } = useParams<{ organizationId?: string }>();
  const pins = channelPins?.pins ?? [];
  const count = pins.length;

  const open = (pin: (typeof pins)[number]) => {
    if (!organizationId) return;
    onClose();
    navigate(
      messagePath(organizationId, pin.channel_id, pin.message_id, pin.thread_root_id)
    );
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Pinned messages</DialogTitle>
          <DialogDescription>
            {channelPins?.isLoading
              ? "Loading pinned messages…"
              : count === 0
                ? "Nothing is pinned yet. Pin a message from its menu to keep it here."
                : `${count} pinned ${count === 1 ? "message" : "messages"}`}
          </DialogDescription>
        </DialogHeader>

        {count > 0 && (
          <ul
            aria-label="Pinned messages"
            className="max-h-96 overflow-y-auto divide-y divide-gray-100"
          >
            {pins.map((pin) => (
              <li key={pin.id}>
                <button
                  type="button"
                  onClick={() => open(pin)}
                  className="w-full text-left py-2 px-1 rounded hover:bg-gray-50 cursor-pointer"
                >
                  <div className="text-sm font-medium text-gray-900 truncate">
                    {pin.message.user.name}
                    {pin.thread_root_id && (
                      <span className="ml-2 text-xs font-normal text-gray-500">
                        in a thread
                      </span>
                    )}
                  </div>
                  <div className="text-sm text-gray-700 line-clamp-2 break-words">
                    {pin.message.excerpt || "(attachment)"}
                  </div>
                  <div className="text-xs text-gray-500 mt-0.5">
                    Pinned by {pin.pinned_by.name} ·{" "}
                    {formatRelativeTime(pin.pinned_at)}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
};
