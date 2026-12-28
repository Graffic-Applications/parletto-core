import React from "react";
import { LogOut } from "lucide-react";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import type { Channel } from "../../types";

/** Only a private channel asks: its members alone can let the user back in */
export const leaveNeedsConfirmation = (channel: Pick<Channel, "kind">) =>
  channel.kind === "private_channel";

interface LeaveChannelDialogProps {
  /** The private channel to leave; null when closed */
  channel: Pick<Channel, "name"> | null;
  onClose: () => void;
  onConfirm: () => void;
  isLeaving?: boolean;
}

/**
 * "Leave #name?" before leaving a private channel, as in Slack: without an
 * invite there is no way back in (PCORE-834). Public channels and DMs
 * leave without asking.
 */
export const LeaveChannelDialog: React.FC<LeaveChannelDialogProps> = ({
  channel,
  onClose,
  onConfirm,
  isLeaving = false,
}) => (
  <ConfirmDialog
    isOpen={channel !== null}
    onClose={onClose}
    icon={<LogOut className="w-5 h-5" />}
    variant="danger"
    title={channel ? `Leave #${channel.name}?` : ""}
    description="You won't be able to rejoin unless a member invites you. Your messages will stay in the channel."
    confirmText="Leave channel"
    onConfirm={onConfirm}
    isLoading={isLeaving}
    fullScreenOnPhone
  />
);
