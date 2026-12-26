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

interface PinnedMessagesListProps {
  // Called before going to a pinned message
  onOpen: () => void;
  // Places "3 pinned messages" (the dialog puts it under its title)
  renderSummary: (summary: string) => React.ReactNode;
  // A tab panel scrolls itself; the dialog scrolls the list
  embedded?: boolean;
}

/**
 * The channel's pinned messages, newest pin first: in the Pinned messages
 * dialog and the channel details' Pinned tab. An entry opens its message
 * with its message link, in its thread for a reply.
 */
export const PinnedMessagesList: React.FC<PinnedMessagesListProps> = ({
  onOpen,
  renderSummary,
  embedded = false,
}) => {
  const channelPins = useChannelPins();
  const navigate = useNavigate();
  const { organizationId } = useParams<{ organizationId?: string }>();
  const pins = channelPins?.pins ?? [];
  const count = pins.length;

  const open = (pin: (typeof pins)[number]) => {
    if (!organizationId) return;
    onOpen();
    navigate(
      messagePath(organizationId, pin.channel_id, pin.message_id, pin.thread_root_id)
    );
  };

  return (
    <>
      {renderSummary(
        channelPins?.isLoading
          ? "Loading pinned messages…"
          : count === 0
            ? "Nothing is pinned yet. Pin a message from its menu to keep it here."
            : `${count} pinned ${count === 1 ? "message" : "messages"}`
      )}

      {count > 0 && (
        <ul
          aria-label="Pinned messages"
          className={`divide-y divide-gray-100 ${embedded ? "" : "max-h-96 overflow-y-auto"}`}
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
    </>
  );
};

interface PinnedMessagesDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PinnedMessagesDialog: React.FC<PinnedMessagesDialogProps> = ({
  isOpen,
  onClose,
}) => (
  <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
    <DialogContent className="sm:max-w-md">
      <PinnedMessagesList
        onOpen={onClose}
        renderSummary={(summary) => (
          <DialogHeader>
            <DialogTitle>Pinned messages</DialogTitle>
            <DialogDescription>{summary}</DialogDescription>
          </DialogHeader>
        )}
      />
    </DialogContent>
  </Dialog>
);
