import React from "react";
import { Archive } from "lucide-react";
import { ConfirmDialog } from "../ui/ConfirmDialog";

interface ArchiveChannelDialogProps {
  /** The channel to archive; null when closed */
  channelName: string | null;
  onClose: () => void;
  onConfirm: () => void;
  isArchiving?: boolean;
}

/**
 * "Archive #name?" before /archive archives the channel, with the words
 * of the Delete channel dialog's Archive choice.
 */
export const ArchiveChannelDialog: React.FC<ArchiveChannelDialogProps> = ({
  channelName,
  onClose,
  onConfirm,
  isArchiving = false,
}) => (
  <ConfirmDialog
    isOpen={channelName !== null}
    onClose={onClose}
    icon={<Archive className="w-5 h-5" />}
    title={channelName ? `Archive #${channelName}?` : ""}
    description="Keeps the channel searchable, but it won't appear in the channel sidebar anymore. This can be undone."
    confirmText="Archive channel"
    onConfirm={onConfirm}
    isLoading={isArchiving}
    fullScreenOnPhone
  />
);
